-- RGCB ReConnect — a place for everyone at RGCB.
--
-- 1. More roles: trainees/interns, visiting researchers, technical staff, administration, support services.
-- 2. Units (departments, facilities, sections) whose names change over time. Each unit keeps its name
--    history, so people see the name from their own years ("Technical Department, now …").
--    Anyone can type a name that isn't listed; moderators link it to a unit or add it as a new one.
-- 3. "At RGCB" journeys: extra roles over the years (MSc → PhD, technician → PhD, …) on top of the main one.
-- 4. Approvals that fit each group: MSc/trainees by 2 classmates or any confirmed faculty member;
--    staff by 2 colleagues from the same department/lab; everyone else as before.
-- 5. A one-time "help us show your role properly" prompt for members in the old mixed categories.
--
-- New role values are compared as text in this file: Postgres can't use a new enum value in the same
-- transaction that adds it.

-- ═════════ 1. Roles ═════════
alter type program_type add value if not exists 'trainee';
alter type program_type add value if not exists 'visiting';
alter type program_type add value if not exists 'technical';
alter type program_type add value if not exists 'admin_staff';
alter type program_type add value if not exists 'support';

-- Neutral groups for filters: students / research / scientists / staff.
create function role_group(p text) returns text language sql immutable as $$
  select case when p in ('msc', 'phd', 'trainee') then 'students'
              when p in ('postdoc', 'project_fellow', 'visiting') then 'research'
              when p = 'faculty' then 'scientists'
              when p in ('technical', 'admin_staff', 'support', 'staff') then 'staff'
              else 'other' end;
$$;

-- ═════════ 2. Units with name history ═════════
create table units (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null default 'department' check (kind in ('department', 'facility', 'section')),
  name        text not null check (length(btrim(name)) between 2 and 120),   -- the current name
  description text check (length(description) <= 1000),
  closed_year int check (closed_year between 1980 and 2100),
  created_by  uuid references auth.users on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create table unit_names (
  id        uuid primary key default gen_random_uuid(),
  unit_id   uuid not null references units on delete cascade,
  name      text not null check (length(btrim(name)) between 2 and 120),
  from_year int check (from_year between 1980 and 2100),
  to_year   int check (to_year between 1980 and 2100),   -- null: still in use
  check (to_year is null or from_year is null or to_year >= from_year)
);
create unique index unit_names_unique on unit_names (unit_id, name_key(name));
create index unit_names_key on unit_names (name_key(name));

alter table units enable row level security;
alter table unit_names enable row level security;
grant select on units, unit_names to authenticated;
-- Applicants pick from the list too, so any signed-in person can read it. Changes go through the admin functions.
create policy units_read on units for select using (auth.uid() is not null);
create policy unit_names_read on unit_names for select using (auth.uid() is not null);

-- Find a unit by any of its names (current or earlier).
create function unit_by_name(n text) returns uuid language sql stable security definer set search_path = public as $$
  select u.id from unit_names un join units u on u.id = un.unit_id
   where name_key(un.name) = name_key(n) order by u.closed_year nulls first, u.created_at limit 1;
$$;

-- The name a unit had in a given year (falls back to the current name).
create function unit_name_at(u uuid, yr int) returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select un.name from unit_names un where un.unit_id = u and yr is not null
        and (un.from_year is null or un.from_year <= yr) and (un.to_year is null or un.to_year >= yr)
      order by un.to_year nulls last, un.from_year desc nulls last limit 1),
    (select name from units where id = u));
$$;

insert into units (kind, name, created_by) values
  ('department', 'Technical Department', null),
  ('department', 'Administration', null),
  ('department', 'Accounts & Finance', null),
  ('department', 'Purchase & Stores', null),
  ('section',    'Library', null),
  ('department', 'Engineering & Maintenance', null),
  ('section',    'IT', null),
  ('facility',   'Animal House', null),
  ('department', 'Support Services', null);
insert into unit_names (unit_id, name) select id, name from units;

-- ═════════ 3. Profiles and applications: unit, own title, role prompt ═════════
alter table profiles
  add column unit_id     uuid references units on delete set null,
  add column unit_text   text check (length(unit_text) <= 120),          -- typed, not yet linked to a unit
  add column title       text check (title ~ '^[[:alpha:] .()/-]{1,30}$'),  -- how they like to be introduced: Dr., Prof., …
  add column role_review boolean not null default false,
  -- Mentoring is for everyone: what they're happy to help with.
  add column help_with   text[] not null default '{}'
    check (help_with <@ array['careers', 'techniques', 'instruments', 'admin_grants', 'teaching']);
create index profiles_unit_idx on profiles (unit_id);

alter table join_requests
  add column unit_id   uuid references units on delete set null,
  add column unit_text text check (length(unit_text) <= 120);

-- Typed names that match a known unit (under any of its names) are linked straight away.
create function link_unit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.unit_text := nullif(btrim(new.unit_text), '');
  if new.unit_id is not null then
    if not exists (select 1 from units where id = new.unit_id) then new.unit_id := null; else new.unit_text := null; end if;
  end if;
  if new.unit_id is null and new.unit_text is not null then
    new.unit_id := unit_by_name(new.unit_text);
    if new.unit_id is not null then new.unit_text := null; end if;
  end if;
  return new;
end $$;
create trigger profiles_link_unit before insert or update of unit_id, unit_text on profiles
  for each row execute function link_unit();
create trigger join_requests_link_unit before insert on join_requests
  for each row execute function link_unit();

-- On approval the unit goes onto the new profile.
create function join_requests_apply_unit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' and new.profile_id is not null
     and (new.unit_id is not null or new.unit_text is not null) then
    update profiles set unit_id = new.unit_id, unit_text = new.unit_text where id = new.profile_id;
  end if;
  return null;
end $$;
create trigger join_requests_apply_unit after update on join_requests
  for each row execute function join_requests_apply_unit();

-- Owners still can't change their own role, or the flag that lets them choose it once.
create or replace function profiles_guard() returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') and not is_admin() then
    if new.id is distinct from old.id
       or new.status is distinct from old.status
       or new.user_id is distinct from old.user_id
       or new.is_seeded is distinct from old.is_seeded
       or new.program is distinct from old.program
       or new.role_review is distinct from old.role_review
       or new.created_at is distinct from old.created_at then
      raise exception 'Only moderators can change membership status or role';
    end if;
  end if;
  return new;
end $$;

-- Members in the old mixed categories get a one-time prompt to choose the role that fits.
update profiles set role_review = true
 where status = 'verified' and program::text in ('staff', 'project_fellow', 'other');

create function confirm_my_role(new_role text, unit uuid default null, unit_txt text default null) returns void
language plpgsql security definer set search_path = public as $$
declare me profiles;
begin
  select * into me from profiles where user_id = auth.uid() and status = 'verified';
  if not found then raise exception 'Only verified members can do this'; end if;
  if not me.role_review then raise exception 'Your role is already set. Ask a moderator to change it.'; end if;
  -- Scientist accounts can approve students, so that one always goes through a moderator.
  if new_role not in ('msc', 'phd', 'trainee', 'postdoc', 'project_fellow', 'visiting',
                      'technical', 'admin_staff', 'support', 'other') then
    raise exception 'Choose one of the listed roles. Scientists: use "Became a scientist at RGCB?" on your profile.';
  end if;
  update profiles set program = new_role::program_type, role_review = false,
         unit_id = coalesce(unit, unit_id), unit_text = case when unit is null then coalesce(nullif(btrim(unit_txt), ''), unit_text) end
   where id = me.id;
end $$;

-- ═════════ 4. "At RGCB" journeys: extra roles over the years ═════════
create table profile_stints (
  id           uuid primary key default gen_random_uuid(),
  profile_id   uuid not null references profiles on delete cascade,
  role         program_type not null,
  unit_id      uuid references units on delete set null,
  unit_text    text check (length(unit_text) <= 120),
  scientist_id uuid references scientists on delete set null,
  pi_name      text check (length(pi_name) <= 120),
  start_year   int not null check (start_year between 1980 and 2100),
  end_year     int check (end_year between 1980 and 2100),
  created_at   timestamptz not null default now(),
  check (end_year is null or end_year >= start_year)
);
create index profile_stints_profile on profile_stints (profile_id);
create index profile_stints_unit on profile_stints (unit_id);
create index profile_stints_lab on profile_stints (scientist_id);
alter table profile_stints enable row level security;
grant select, insert, update, delete on profile_stints to authenticated;

-- Readable wherever the profile itself is readable (suspended members stay hidden).
create policy stints_read on profile_stints for select
  using (exists (select 1 from profiles p where p.id = profile_id) and (is_verified() or profile_id = my_profile_id()));
-- Own journey only. Scientist roles go through the moderator-checked guide claim instead.
create policy stints_write on profile_stints for all
  using (profile_id = my_profile_id() and is_verified())
  with check (profile_id = my_profile_id() and is_verified() and role::text <> 'faculty');
create policy stints_admin on profile_stints for all using (is_admin()) with check (is_admin());

create function stints_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and (select count(*) from profile_stints where profile_id = new.profile_id) >= 10 then
    raise exception 'Up to 10 extra roles per profile';
  end if;
  new.pi_name := nullif(btrim(new.pi_name), '');
  if new.scientist_id is not null then
    select full_name into new.pi_name from scientists where id = new.scientist_id;
    if not found then new.scientist_id := null; end if;
  elsif new.pi_name is not null then
    new.scientist_id := (select s.id from scientists s where name_key(s.full_name) = name_key(new.pi_name)
                         order by s.is_current desc limit 1);
  end if;
  return new;
end $$;
create trigger stints_before_write before insert or update on profile_stints
  for each row execute function stints_before_write();
create trigger stints_link_unit before insert or update of unit_id, unit_text on profile_stints
  for each row execute function link_unit();

-- ═════════ 5. Approvals that fit each group ═════════
-- Is this verified member a colleague of the applicant? MSc/trainees: same class year.
-- Staff: same unit, or same lab for technical staff.
create function is_colleague(pid uuid, r join_requests) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when r.program::text in ('msc', 'trainee') then exists (
      select 1 from profiles p where p.id = pid and p.status = 'verified' and (
        (p.program::text in ('msc', 'trainee') and p.batch_year = r.batch_year)
        or exists (select 1 from profile_stints s where s.profile_id = p.id
                    and s.role::text in ('msc', 'trainee') and s.start_year = r.batch_year)))
    when r.program::text in ('technical', 'admin_staff', 'support', 'staff') then exists (
      select 1 from profiles p where p.id = pid and p.status = 'verified' and (
        (r.unit_id is not null and (p.unit_id = r.unit_id
           or exists (select 1 from profile_stints s where s.profile_id = p.id and s.unit_id = r.unit_id)))
        or (r.scientist_id is not null and (p.scientist_id = r.scientist_id
           or exists (select 1 from profile_stints s where s.profile_id = p.id and s.scientist_id = r.scientist_id)))))
    else false end;
$$;

create function colleague_threshold() returns int language sql immutable as 'select 2';

create or replace function endorsements_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare r join_requests; e profiles; sup text; n int;
begin
  select * into r from join_requests where id = new.request_id and status = 'pending';
  if not found or r.program = 'faculty' then return null; end if;  -- scientists: moderators only
  select * into e from profiles where user_id = new.endorser_id and status = 'verified';

  -- Their own supervisor / lab head (current or former scientist).
  select p.full_name into sup from profiles p
   where p.id = r.supervisor_id and p.user_id = new.endorser_id and is_guide_profile(p.id);
  if sup is not null then
    perform approve_request_internal(r.id, 'Approved by supervisor ' || sup);
    return null;
  end if;
  -- MSc and trainees: any confirmed faculty member (they taught the class).
  if r.program::text in ('msc', 'trainee') and e.id is not null and is_guide_profile(e.id) then
    perform approve_request_internal(r.id, 'Approved by faculty member ' || e.full_name);
    return null;
  end if;
  -- Classmates / colleagues from the same department or lab.
  select count(*) into n from endorsements en join profiles p on p.user_id = en.endorser_id
   where en.request_id = r.id and is_colleague(p.id, r);
  if n >= colleague_threshold() then
    perform approve_request_internal(r.id, 'Approved by ' || n || case when r.program::text in ('msc', 'trainee')
      then ' classmates' else ' colleagues' end);
  elsif (select count(*) from endorsements where request_id = r.id) >= endorsement_threshold() then
    perform approve_request_internal(r.id, 'Approved by ' || endorsement_threshold() || ' member endorsements');
  end if;
  return null;
end $$;

-- Applications list: adds the unit (as named in the applicant's years) and whether the viewer is a colleague.
drop function pending_applications();
create function pending_applications()
returns table (
  id uuid, full_name text, program program_type, batch_year int, end_year int,
  pi_name text, division text, evidence text, vouchers text, photo text, created_at timestamptz,
  email text, endorsement_count int, endorsed_by_me boolean, endorsers text[],
  supervisor_id uuid, supervisor_name text, names_me_as_supervisor boolean,
  unit_name text, i_am_colleague boolean
)
language sql stable security definer set search_path = public as $$
  select r.id, r.full_name, r.program, r.batch_year, r.end_year, r.pi_name, r.division,
         r.evidence, r.vouchers, r.photo, r.created_at,
         case when is_admin() then r.email end,
         (select count(*)::int from endorsements e where e.request_id = r.id),
         exists (select 1 from endorsements e where e.request_id = r.id and e.endorser_id = auth.uid()),
         coalesce((select array_agg(p.full_name order by e.created_at)
                   from endorsements e join profiles p on p.user_id = e.endorser_id
                   where e.request_id = r.id), '{}'),
         r.supervisor_id, s.full_name,
         s.user_id is not distinct from auth.uid() and r.supervisor_id is not null,
         coalesce(unit_name_at(r.unit_id, r.batch_year), r.unit_text),
         is_colleague(my_profile_id(), r)
  from join_requests r
  left join profiles s on s.id = r.supervisor_id
  where r.status = 'pending' and is_verified() and r.user_id <> auth.uid()
  order by r.created_at;
$$;

-- ═════════ 6. Moderators: manage units ═════════
create function admin_add_unit(k text, n text, since int default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if not is_admin() then raise exception 'Moderators only'; end if;
  if unit_by_name(n) is not null then raise exception '"%" is already listed (under this or an earlier name)', n; end if;
  insert into units (kind, name) values (coalesce(k, 'department'), btrim(n)) returning id into u;
  insert into unit_names (unit_id, name, from_year) values (u, btrim(n), since);
  perform audit('unit_added', null, btrim(n));
  return u;
end $$;

-- A new name from a year on. The old name stays in the history (used until the year before).
create function admin_rename_unit(u uuid, n text, since int) returns void
language plpgsql security definer set search_path = public as $$
declare old text;
begin
  if not is_admin() then raise exception 'Moderators only'; end if;
  select name into old from units where id = u;
  if not found then raise exception 'Unit not found'; end if;
  if unit_by_name(n) is not null and unit_by_name(n) <> u then raise exception '"%" is another unit''s name. Merge them instead.', n; end if;
  if since is null or since < 1980 or since > 2100 then raise exception 'Give the year the new name started'; end if;
  update unit_names set to_year = greatest(coalesce(from_year, since - 1), since - 1)
   where unit_id = u and to_year is null and name_key(name) <> name_key(n);
  insert into unit_names (unit_id, name, from_year) values (u, btrim(n), since)
    on conflict (unit_id, name_key(name)) do update set to_year = null, from_year = excluded.from_year;
  update units set name = btrim(n) where id = u;
  perform audit('unit_renamed', null, old || ' → ' || btrim(n) || ' (from ' || since || ')');
end $$;

-- Record an earlier name (e.g. one remembered by members).
create function admin_add_unit_name(u uuid, n text, from_y int, to_y int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Moderators only'; end if;
  if not exists (select 1 from units where id = u) then raise exception 'Unit not found'; end if;
  if unit_by_name(n) is not null and unit_by_name(n) <> u then raise exception '"%" is another unit''s name. Merge them instead.', n; end if;
  insert into unit_names (unit_id, name, from_year, to_year) values (u, btrim(n), from_y, coalesce(to_y, from_y))
    on conflict (unit_id, name_key(name)) do update set from_year = excluded.from_year, to_year = excluded.to_year;
  perform audit('unit_name_added', null, (select name from units where id = u) || ': ' || btrim(n));
end $$;

create function admin_remove_unit_name(nid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare un unit_names;
begin
  if not is_admin() then raise exception 'Moderators only'; end if;
  select * into un from unit_names where id = nid;
  if not found then return; end if;
  if name_key(un.name) = name_key((select name from units where id = un.unit_id)) then
    raise exception 'That is the current name. Rename the unit first.';
  end if;
  delete from unit_names where id = nid;
  perform audit('unit_name_removed', null, un.name);
end $$;

create function admin_update_unit(u uuid, k text, descr text, closed int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Moderators only'; end if;
  update units set kind = k, description = nullif(btrim(descr), ''), closed_year = closed where id = u;
  if not found then raise exception 'Unit not found'; end if;
end $$;

-- Two units that are really one (or became one): everything moves to the target, names included.
create function admin_merge_units(src uuid, dst uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s text;
begin
  if not is_admin() then raise exception 'Moderators only'; end if;
  if src = dst then raise exception 'Choose two different units'; end if;
  select name into s from units where id = src;
  if not found or not exists (select 1 from units where id = dst) then raise exception 'Unit not found'; end if;
  insert into unit_names (unit_id, name, from_year, to_year)
    select dst, name, from_year, coalesce(to_year, (select closed_year from units where id = src)) from unit_names where unit_id = src
    on conflict (unit_id, name_key(name)) do nothing;
  update profiles set unit_id = dst where unit_id = src;
  update profile_stints set unit_id = dst where unit_id = src;
  update join_requests set unit_id = dst where unit_id = src;
  delete from units where id = src;
  perform audit('units_merged', null, s || ' → ' || (select name from units where id = dst));
end $$;

-- Names members typed that aren't linked yet, with how many people and the years they were there.
create function unit_text_queue()
returns table (name text, people int, from_year int, to_year int)
language sql stable security definer set search_path = public as $$
  with t as (
    select unit_text, batch_year as y1, end_year as y2 from profiles where unit_id is null and unit_text is not null
    union all select unit_text, start_year, end_year from profile_stints where unit_id is null and unit_text is not null
    union all select unit_text, batch_year, end_year from join_requests where status = 'pending' and unit_id is null and unit_text is not null)
  select min(unit_text), count(*)::int, min(y1), max(coalesce(y2, y1)) from t
   where is_admin() group by name_key(unit_text) order by count(*) desc, min(unit_text);
$$;

-- Link a typed name: to an existing unit (kept as one of its names) or as a new unit. Returns how many were linked.
create function admin_resolve_unit_text(txt text, target uuid, k text default 'department',
                                        from_y int default null, to_y int default null) returns int
language plpgsql security definer set search_path = public as $$
declare u uuid := target; n int := 0; c int;
begin
  if not is_admin() then raise exception 'Moderators only'; end if;
  if nullif(btrim(txt), '') is null then raise exception 'Nothing to link'; end if;
  if u is null then
    u := admin_add_unit(k, txt, from_y);
  elsif not exists (select 1 from unit_names where unit_id = u and name_key(name) = name_key(txt)) then
    insert into unit_names (unit_id, name, from_year, to_year) values (u, btrim(txt), from_y, to_y);
  end if;
  update profiles set unit_id = u, unit_text = null where unit_id is null and name_key(unit_text) = name_key(txt);
  get diagnostics c = row_count; n := n + c;
  update profile_stints set unit_id = u, unit_text = null where unit_id is null and name_key(unit_text) = name_key(txt);
  get diagnostics c = row_count; n := n + c;
  update join_requests set unit_id = u, unit_text = null
   where status = 'pending' and unit_id is null and name_key(unit_text) = name_key(txt);
  get diagnostics c = row_count; n := n + c;
  perform audit('unit_text_linked', null, btrim(txt) || ' → ' || (select name from units where id = u) || ' (' || n || ')');
  return n;
end $$;

-- ═════════ Permissions ═════════
revoke all on function link_unit(), join_requests_apply_unit(), stints_before_write(),
  is_colleague(uuid, join_requests) from public, anon, authenticated;
revoke all on function unit_by_name(text), unit_name_at(uuid, int), confirm_my_role(text, uuid, text),
  pending_applications(), admin_add_unit(text, text, int), admin_rename_unit(uuid, text, int),
  admin_add_unit_name(uuid, text, int, int), admin_remove_unit_name(uuid), admin_update_unit(uuid, text, text, int),
  admin_merge_units(uuid, uuid), unit_text_queue(), admin_resolve_unit_text(text, uuid, text, int, int)
  from public, anon;
grant execute on function unit_by_name(text), unit_name_at(uuid, int), confirm_my_role(text, uuid, text),
  pending_applications(), admin_add_unit(text, text, int), admin_rename_unit(uuid, text, int),
  admin_add_unit_name(uuid, text, int, int), admin_remove_unit_name(uuid), admin_update_unit(uuid, text, text, int),
  admin_merge_units(uuid, uuid), unit_text_queue(), admin_resolve_unit_text(text, uuid, text, int, int), role_group(text)
  to authenticated;
