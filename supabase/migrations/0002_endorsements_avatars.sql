-- RGCB ReConnect — endorsement-based approval + tiny profile photos
--
-- Workflow
--   1. Applicant signs in with Google (so the email is proven to be theirs) and submits
--      a join request: role at RGCB, PI, years, evidence, people who can vouch, photo.
--   2. Verified members see pending applications and endorse people they know.
--   3. The request is approved automatically at ENDORSEMENT_THRESHOLD (3) endorsements,
--      or at any time by an admin. Only admins can reject.
--
-- Photos are compressed in the browser to a ~192px WebP/JPEG (typically 5–15 KB) and stored
-- inline as a data URL, so they are covered by the same row-level security as the profile
-- (no public storage bucket, no extra service).

-- ───────── photos ─────────
create function is_small_image(s text) returns boolean language sql immutable as $$
  select s is null
      or (length(s) <= 40000 and s ~ '^data:image/(webp|jpeg);base64,[A-Za-z0-9+/]+=*$');
$$;

alter table profiles      add column avatar text check (is_small_image(avatar));
alter table join_requests add column photo  text check (is_small_image(photo));
alter table join_requests add column vouchers text check (length(vouchers) <= 500);

-- ───────── endorsements ─────────
create function endorsement_threshold() returns int language sql immutable as 'select 3';

create table endorsements (
  request_id  uuid not null references join_requests on delete cascade,
  endorser_id uuid not null references auth.users on delete cascade default auth.uid(),
  created_at  timestamptz not null default now(),
  primary key (request_id, endorser_id)
);
alter table endorsements enable row level security;

create function request_is_open_for_me(req uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from join_requests
                 where id = req and status = 'pending' and user_id <> auth.uid());
$$;
create function owns_request(req uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from join_requests where id = req and user_id = auth.uid());
$$;

create policy endorse_insert on endorsements for insert
  with check (is_verified() and endorser_id = auth.uid() and request_is_open_for_me(request_id));
create policy endorse_read on endorsements for select
  using (is_verified() or owns_request(request_id));
create policy endorse_withdraw on endorsements for delete
  using (endorser_id = auth.uid() and request_is_open_for_me(request_id));

-- ───────── approval logic (shared by admin + auto-approval) ─────────
-- The profiles guard must only stop *direct* edits by end users. Inside SECURITY DEFINER
-- functions current_user is the function owner, so the guard lets those through.
create or replace function profiles_guard() returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') and not is_admin() then
    if new.status is distinct from old.status
       or new.user_id is distinct from old.user_id
       or new.is_seeded is distinct from old.is_seeded then
      raise exception 'Only moderators can change membership status';
    end if;
  end if;
  return new;
end $$;

create function approve_request_internal(req uuid, note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare r join_requests; pid uuid;
begin
  select * into r from join_requests where id = req and status = 'pending' for update;
  if not found then return null; end if;

  if r.profile_id is not null then
    update profiles set user_id = r.user_id, status = 'verified', program = r.program,
           batch_year = coalesce(r.batch_year, batch_year), end_year = coalesce(r.end_year, end_year),
           pi_name = coalesce(r.pi_name, pi_name), division = coalesce(r.division, division),
           avatar = coalesce(r.photo, avatar)
     where id = r.profile_id and user_id is null
     returning id into pid;
  end if;
  if pid is null then
    insert into profiles (user_id, status, full_name, program, batch_year, end_year, pi_name, division, avatar)
    values (r.user_id, 'verified', r.full_name, r.program, r.batch_year, r.end_year, r.pi_name, r.division, r.photo)
    on conflict (user_id) do update set status = 'verified'
    returning id into pid;
  end if;
  insert into profile_contacts (profile_id, email) values (pid, r.email)
    on conflict (profile_id) do update set email = excluded.email;

  update join_requests set status = 'approved', reviewer_note = note,
         reviewed_by = auth.uid(), reviewed_at = now(), profile_id = pid
   where id = req;
  return pid;
end $$;
revoke all on function approve_request_internal(uuid, text) from public, anon, authenticated;

create or replace function review_join_request(req uuid, approve boolean, note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  if not is_admin() then raise exception 'Moderators only'; end if;
  if approve then
    pid := approve_request_internal(req, coalesce(note, 'Approved by moderator'));
    if pid is null then raise exception 'Request not found or already reviewed'; end if;
    return pid;
  end if;
  update join_requests set status = 'rejected', reviewer_note = note,
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = req and status = 'pending';
  if not found then raise exception 'Request not found or already reviewed'; end if;
  return null;
end $$;

create function endorsements_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from endorsements where request_id = new.request_id) >= endorsement_threshold() then
    perform approve_request_internal(new.request_id,
      'Approved by ' || endorsement_threshold() || ' member endorsements');
  end if;
  return null;
end $$;
create trigger endorsements_ai after insert on endorsements
  for each row execute function endorsements_after_insert();

-- ───────── what members see ─────────
-- Members see applications without the applicant's email; admins also get the email.
create function pending_applications()
returns table (
  id uuid, full_name text, program program_type, batch_year int, end_year int,
  pi_name text, division text, evidence text, vouchers text, photo text, created_at timestamptz,
  email text, endorsement_count int, endorsed_by_me boolean, endorsers text[]
)
language sql stable security definer set search_path = public as $$
  select r.id, r.full_name, r.program, r.batch_year, r.end_year, r.pi_name, r.division,
         r.evidence, r.vouchers, r.photo, r.created_at,
         case when is_admin() then r.email end,
         (select count(*)::int from endorsements e where e.request_id = r.id),
         exists (select 1 from endorsements e where e.request_id = r.id and e.endorser_id = auth.uid()),
         coalesce((select array_agg(p.full_name order by e.created_at)
                   from endorsements e join profiles p on p.user_id = e.endorser_id
                   where e.request_id = r.id), '{}')
  from join_requests r
  where r.status = 'pending' and is_verified() and r.user_id <> auth.uid()
  order by r.created_at;
$$;

create function pending_application_count() returns int
language sql stable security definer set search_path = public as $$
  select case when is_verified()
    then (select count(*)::int from join_requests where status = 'pending' and user_id <> auth.uid())
    else 0 end;
$$;

-- Applicant's own progress (names of endorsers included).
create function my_endorsements()
returns table (endorser text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select coalesce(p.full_name, 'A member'), e.created_at
  from endorsements e
  join join_requests r on r.id = e.request_id and r.user_id = auth.uid() and r.status = 'pending'
  left join profiles p on p.user_id = e.endorser_id
  order by e.created_at;
$$;

revoke all on function pending_applications(), pending_application_count(), my_endorsements(),
  request_is_open_for_me(uuid), owns_request(uuid) from public, anon;
grant execute on function pending_applications(), pending_application_count(), my_endorsements(),
  request_is_open_for_me(uuid), owns_request(uuid) to authenticated;
