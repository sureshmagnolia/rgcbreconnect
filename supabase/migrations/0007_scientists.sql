-- RGCB ReConnect — directory of RGCB scientists (current and former) for the PI / Lab picker.
--
-- * Admins maintain the list in the app (Admin → Scientists), including bulk paste.
-- * Anyone signed in can read it (names are public on RGCB's website) so applicants can pick their PI.
-- * A scientist can be linked to their ReConnect account. Then applicants who pick them are linked
--   as supervisor, and that faculty member can approve their own students (see 0003).
-- * Faculty applying to join pick themselves from the list; on approval their account is linked.

create table scientists (
  id          uuid primary key default gen_random_uuid(),
  full_name   text not null check (length(btrim(full_name)) between 3 and 120),
  designation text check (length(designation) <= 80),
  division    text check (length(division) <= 120),
  is_current  boolean not null default true,
  profile_id  uuid unique references profiles on delete set null,
  created_at  timestamptz not null default now()
);
create unique index scientists_name_uq on scientists (lower(btrim(full_name)));
alter table scientists enable row level security;
grant select, insert, update, delete on scientists to authenticated;  -- RLS below decides what each user may do
create policy scientists_read  on scientists for select using (auth.uid() is not null);
create policy scientists_admin on scientists for all using (is_admin()) with check (is_admin());

-- Name without titles or punctuation, for matching "Dr. K. Santhosh Kumar" to "Santhosh Kumar K".
create function name_key(n text) returns text language sql immutable as $$
  select array_to_string(array(
    select w from unnest(string_to_array(
      btrim(regexp_replace(regexp_replace(lower(coalesce(n, '')), '^\s*((professor|prof|dr)\.?\s+)+', ''), '[^a-z]+', ' ', 'g')), ' ')) w
    where w <> '' order by w), ' ');
$$;

-- Admin edits: a linked account must be a verified faculty member; every change is audited.
create function scientists_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'DELETE' then
    new.full_name := btrim(regexp_replace(new.full_name, '\s+', ' ', 'g'));
    if new.profile_id is not null and not exists (
         select 1 from profiles where id = new.profile_id and program = 'faculty' and status = 'verified') then
      raise exception 'Only a verified faculty member can be linked to a scientist';
    end if;
  end if;
  if auth.uid() is not null and coalesce(current_setting('rc.bulk', true), '') <> '1' then
    perform audit('scientist_' || lower(tg_op) || 'd', null,
                  case when tg_op = 'DELETE' then old.full_name else new.full_name end);
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger scientists_guard before insert or update or delete on scientists
  for each row execute function scientists_guard();

alter table join_requests add column scientist_id uuid references scientists on delete set null;

-- Picking a PI from the list fills the PI name and, if that scientist has a verified faculty
-- account, links them as supervisor. Faculty applicants are picking *themselves* (their own lab).
create function join_requests_link_scientist() returns trigger
language plpgsql security definer set search_path = public as $$
declare s scientists;
begin
  if new.scientist_id is null then return new; end if;
  select * into s from scientists where id = new.scientist_id;
  if not found then new.scientist_id := null; return new; end if;
  if new.program = 'faculty' then
    new.pi_name := s.full_name;   -- their own lab; moderators see which scientist they claim to be
    new.supervisor_id := null;
  else
    new.pi_name := s.full_name;
    new.supervisor_id := (select p.id from profiles p
                          where p.id = s.profile_id and p.status = 'verified' and p.program = 'faculty');
  end if;
  return new;
end $$;
create trigger join_requests_scientist before insert on join_requests
  for each row execute function join_requests_link_scientist();

-- When a faculty application is approved, link the scientist entry to the new account.
create function join_requests_link_faculty() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved'
     and new.program = 'faculty' and new.scientist_id is not null and new.profile_id is not null then
    update scientists set profile_id = new.profile_id
     where id = new.scientist_id and profile_id is null
       and not exists (select 1 from scientists where profile_id = new.profile_id);
  end if;
  return null;
end $$;
create trigger join_requests_faculty_link after update on join_requests
  for each row execute function join_requests_link_faculty();

-- Admin bulk import: one scientist per line, "Name | Designation | Division | current/former".
-- Existing names (case-insensitive) are updated, new ones added. Returns how many lines were applied.
create function admin_import_scientists(lines text) returns int
language plpgsql security definer set search_path = public as $$
declare l text; parts text[]; n int := 0; nm text;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if length(lines) > 200000 then raise exception 'Too much text at once (max ~2000 lines)'; end if;
  perform set_config('rc.bulk', '1', true);
  foreach l in array string_to_array(replace(lines, E'\r', ''), E'\n') loop
    l := btrim(l);
    continue when l = '' or l like '#%';
    parts := string_to_array(l, '|');
    nm := btrim(regexp_replace(parts[1], '\s+', ' ', 'g'));
    continue when length(nm) < 3 or length(nm) > 120;
    insert into scientists (full_name, designation, division, is_current)
    values (nm, nullif(btrim(left(parts[2], 80)), ''), nullif(btrim(left(parts[3], 120)), ''),
            coalesce(lower(btrim(parts[4])) not in ('former', 'retired', 'past', 'emeritus', 'no', 'false'), true))
    on conflict (lower(btrim(full_name))) do update
      set designation = coalesce(excluded.designation, scientists.designation),
          division    = coalesce(excluded.division, scientists.division),
          is_current  = excluded.is_current;
    n := n + 1;
  end loop;
  perform set_config('rc.bulk', '', true);
  perform audit('scientists_imported', null, n || ' entries');
  return n;
end $$;

revoke all on function join_requests_link_scientist(), join_requests_link_faculty(), scientists_guard() from public, anon, authenticated;
revoke all on function admin_import_scientists(text) from public, anon;
grant execute on function admin_import_scientists(text) to authenticated;
