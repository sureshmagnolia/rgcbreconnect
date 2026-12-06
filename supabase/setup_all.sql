-- RGCB ReConnect — complete database setup (migrations 0001–0008) in one transaction.
-- New project: paste this whole file into Supabase → SQL Editor → Run.
-- Already ran an earlier setup_all.sql? Run only 0007_scientists.sql and then 0008_seed_scientists.sql.
begin;

-- ════════ 0001_init.sql ════════
-- RGCB ReConnect — initial schema
-- Independent alumni initiative; not an official BRIC-RGCB system.
--
-- Privacy model
--   * profiles:          readable only by VERIFIED members, admins, and the owner.
--   * profile_contacts:  email/phone in a separate table; readable only by the owner
--                        or admins. Other members never read email directly: they use
--                        the contact relay (contact_requests + server-side email).
--   * search_roster():   the only path unverified users have into the data — it
--                        returns just name / program / batch / PI of UNCLAIMED
--                        seeded records, so a newcomer can find and claim theirs.

create extension if not exists pg_trgm;

create type program_type as enum
  ('phd','msc','postdoc','project_fellow','faculty','staff','other');
create type member_status as enum ('unclaimed','pending','verified','suspended');
create type request_status as enum ('pending','approved','rejected');
create type opportunity_type as enum
  ('phd','postdoc','industry','grant','collaboration','internship','other');

-- ───────────────────────── admins ─────────────────────────
create table admins (
  user_id uuid primary key references auth.users on delete cascade,
  created_at timestamptz not null default now()
);

-- ───────────────────────── profiles ─────────────────────────
create table profiles (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid unique references auth.users on delete set null, -- null = unclaimed
  status           member_status not null default 'unclaimed',
  is_seeded        boolean not null default false,

  full_name        text not null check (length(full_name) between 2 and 120),
  program          program_type not null,
  batch_year       int check (batch_year between 1990 and 2100),
  end_year         int check (end_year between 1990 and 2100),
  pi_name          text,
  division         text,
  thesis_title     text,

  current_position text,
  current_org      text,
  city             text,
  country          text,
  latitude         double precision,
  longitude        double precision,

  bio              text check (length(bio) <= 2000),
  keywords         text[] not null default '{}',   -- techniques, organisms, topics
  orcid            text check (orcid ~ '^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$'),
  linkedin_url     text,
  website_url      text,

  -- Mentorship & relocation desk badges
  mentor_applications boolean not null default false, -- reviews SOPs / fellowship apps
  mentor_relocation   text[] not null default '{}',   -- places they can advise on
  can_refer           boolean not null default false,

  search           tsvector,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index profiles_search_idx  on profiles using gin (search);
create index profiles_name_trgm   on profiles using gin (full_name gin_trgm_ops);
create index profiles_pi_idx      on profiles (pi_name);
create index profiles_batch_idx   on profiles (batch_year);
create index profiles_country_idx on profiles (country);

create function profiles_before_write() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.search :=
      setweight(to_tsvector('simple', coalesce(new.full_name,'')), 'A')
   || setweight(to_tsvector('simple', coalesce(new.pi_name,'')), 'A')
   || setweight(to_tsvector('english', coalesce(array_to_string(new.keywords,' '),'')), 'B')
   || setweight(to_tsvector('english', coalesce(new.thesis_title,'') || ' ' || coalesce(new.division,'')), 'B')
   || setweight(to_tsvector('simple',
        coalesce(new.current_org,'') || ' ' || coalesce(new.city,'') || ' ' || coalesce(new.country,'')), 'C')
   || setweight(to_tsvector('english', coalesce(new.bio,'') || ' ' || coalesce(new.current_position,'')), 'D');
  return new;
end $$;
create trigger profiles_bw before insert or update on profiles
  for each row execute function profiles_before_write();

-- Contact details live apart from the profile so RLS can lock them down.
create table profile_contacts (
  profile_id uuid primary key references profiles on delete cascade,
  email      text,
  phone      text,
  show_email boolean not null default false  -- if true, verified members may see it
);

-- ───────────────────────── helper functions ─────────────────────────
create function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid());
$$;

create function is_verified() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where user_id = auth.uid() and status = 'verified')
      or is_admin();
$$;

create function my_profile_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from profiles where user_id = auth.uid();
$$;

-- ───────────────────────── claim / join requests ─────────────────────────
create table join_requests (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users on delete cascade,
  profile_id   uuid references profiles on delete set null, -- seeded record being claimed
  full_name    text not null,
  program      program_type not null,
  batch_year   int,
  end_year     int,
  pi_name      text,
  division     text,
  evidence     text check (length(evidence) <= 1000), -- thesis title, ID no., a referee…
  email        text,
  status       request_status not null default 'pending',
  reviewer_note text,
  reviewed_by  uuid references auth.users,
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now()
);
create unique index join_requests_one_pending
  on join_requests (user_id) where status = 'pending';

-- ───────────────────────── opportunities ─────────────────────────
create table opportunities (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null references auth.users on delete cascade default auth.uid(),
  type        opportunity_type not null,
  title       text not null check (length(title) between 4 and 200),
  organization text not null,
  location    text,
  country     text,
  description text not null check (length(description) <= 5000),
  apply_url   text,
  deadline    date,
  can_refer   boolean not null default false,
  is_open     boolean not null default true,
  created_at  timestamptz not null default now()
);
create index opportunities_created_idx on opportunities (created_at desc);

-- ───────────────────────── contact relay ─────────────────────────
create table contact_requests (
  id            uuid primary key default gen_random_uuid(),
  from_user     uuid not null references auth.users on delete cascade default auth.uid(),
  to_profile    uuid not null references profiles on delete cascade,
  subject       text not null check (length(subject) between 2 and 150),
  message       text not null check (length(message) between 10 and 3000),
  delivered_at  timestamptz,
  created_at    timestamptz not null default now()
);

-- ───────────────────────── RLS ─────────────────────────
alter table admins           enable row level security;
alter table profiles         enable row level security;
alter table profile_contacts enable row level security;
alter table join_requests    enable row level security;
alter table opportunities    enable row level security;
alter table contact_requests enable row level security;

create policy admins_read on admins for select using (is_admin());

-- profiles: verified members see claimed+verified members (and unclaimed roster);
-- owner always sees self; admins see everything.
create policy profiles_read on profiles for select using (
  is_admin()
  or user_id = auth.uid()
  or (is_verified() and status in ('verified','unclaimed'))
);
-- Owners edit their own profile but may not change status/ownership (see trigger).
create policy profiles_update_own on profiles for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy profiles_admin_all on profiles for all using (is_admin()) with check (is_admin());

create function profiles_guard() returns trigger language plpgsql as $$
begin
  if not is_admin() and auth.uid() is not null then
    if new.status is distinct from old.status
       or new.user_id is distinct from old.user_id
       or new.is_seeded is distinct from old.is_seeded then
      raise exception 'Only moderators can change membership status';
    end if;
  end if;
  return new;
end $$;
create trigger profiles_guard before update on profiles
  for each row execute function profiles_guard();

create policy contacts_owner on profile_contacts for all
  using (profile_id = my_profile_id() or is_admin())
  with check (profile_id = my_profile_id() or is_admin());

create policy join_insert on join_requests for insert
  with check (user_id = auth.uid() and status = 'pending');
create policy join_read on join_requests for select
  using (user_id = auth.uid() or is_admin());
create policy join_admin on join_requests for update using (is_admin());

create policy opp_read   on opportunities for select using (is_verified());
create policy opp_insert on opportunities for insert
  with check (is_verified() and author_id = auth.uid());
create policy opp_modify on opportunities for update
  using (author_id = auth.uid() or is_admin());
create policy opp_delete on opportunities for delete
  using (author_id = auth.uid() or is_admin());

create policy contact_insert on contact_requests for insert
  with check (is_verified() and from_user = auth.uid());
create policy contact_read on contact_requests for select
  using (from_user = auth.uid() or to_profile = my_profile_id() or is_admin());

-- ───────────────────────── RPCs ─────────────────────────

-- Minimal roster search for people who have signed in but are not yet verified.
create function search_roster(q text)
returns table (id uuid, full_name text, program program_type, batch_year int, pi_name text)
language sql stable security definer set search_path = public, extensions as $$
  select p.id, p.full_name, p.program, p.batch_year, p.pi_name
  from profiles p
  where auth.uid() is not null
    and p.status = 'unclaimed' and p.user_id is null
    and length(trim(q)) >= 3
    and (p.full_name ilike '%' || q || '%' or similarity(p.full_name, q) > 0.35)
  order by similarity(p.full_name, q) desc
  limit 15;
$$;

-- Verified members may see emails that owners chose to show.
create function visible_email(pid uuid) returns text
language sql stable security definer set search_path = public as $$
  select c.email from profile_contacts c
  where c.profile_id = pid
    and (is_admin()
         or c.profile_id = my_profile_id()
         or (c.show_email and is_verified()));
$$;

-- Moderator decision on a join request.
create function review_join_request(req uuid, approve boolean, note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare r join_requests; pid uuid;
begin
  if not is_admin() then raise exception 'Moderators only'; end if;
  select * into r from join_requests where id = req and status = 'pending' for update;
  if not found then raise exception 'Request not found or already reviewed'; end if;

  if approve then
    if r.profile_id is not null then
      update profiles set user_id = r.user_id, status = 'verified',
             program = r.program,
             batch_year = coalesce(r.batch_year, batch_year),
             end_year   = coalesce(r.end_year, end_year),
             pi_name    = coalesce(r.pi_name, pi_name),
             division   = coalesce(r.division, division)
       where id = r.profile_id and user_id is null
       returning id into pid;
      if pid is null then raise exception 'That roster record has already been claimed'; end if;
    else
      insert into profiles (user_id, status, full_name, program, batch_year, end_year, pi_name, division)
      values (r.user_id, 'verified', r.full_name, r.program, r.batch_year, r.end_year, r.pi_name, r.division)
      returning id into pid;
    end if;
    insert into profile_contacts (profile_id, email) values (pid, r.email)
      on conflict (profile_id) do update set email = excluded.email;
  end if;

  update join_requests
     set status = case when approve then 'approved'::request_status else 'rejected'::request_status end,
         reviewer_note = note, reviewed_by = auth.uid(), reviewed_at = now(),
         profile_id = coalesce(pid, profile_id)
   where id = req;
  return pid;
end $$;

-- Public, non-identifying stats for the landing page.
create function community_stats()
returns table (members bigint, countries bigint, open_opportunities bigint)
language sql stable security definer set search_path = public as $$
  select (select count(*) from profiles where status = 'verified'),
         (select count(distinct country) from profiles where status = 'verified' and country is not null),
         (select count(*) from opportunities where is_open);
$$;

revoke all on function search_roster(text), visible_email(uuid),
  review_join_request(uuid, boolean, text) from public, anon;
grant execute on function search_roster(text), visible_email(uuid),
  review_join_request(uuid, boolean, text) to authenticated;
grant execute on function community_stats() to anon, authenticated;

-- ════════ 0002_endorsements_avatars.sql ════════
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

-- ════════ 0003_faculty_supervisors.sql ════════
-- RGCB ReConnect — faculty can approve their own students
--
-- * Applicants pick their PI from the list of verified faculty (or type a name if not listed).
-- * A verified faculty member's endorsement approves their own student immediately.
--   Faculty can also approve an applicant who hasn't named a listed supervisor, by
--   confirming "this is my student"; that links them as supervisor for the record.
-- * Applications for the FACULTY role are never auto-approved: moderators decide,
--   because faculty accounts carry this extra power.
-- * Members can't change their own program (that would let anyone become "faculty").

alter table join_requests add column supervisor_id uuid references profiles on delete set null;

create or replace function profiles_guard() returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') and not is_admin() then
    if new.status is distinct from old.status
       or new.user_id is distinct from old.user_id
       or new.is_seeded is distinct from old.is_seeded
       or new.program is distinct from old.program then
      raise exception 'Only moderators can change membership status or role';
    end if;
  end if;
  return new;
end $$;

create function is_faculty() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles
                 where user_id = auth.uid() and status = 'verified' and program = 'faculty');
$$;

-- Faculty names are shown to applicants so they can pick their supervisor.
create function faculty_directory()
returns table (id uuid, full_name text, division text)
language sql stable security definer set search_path = public as $$
  select id, full_name, division from profiles
  where program = 'faculty' and status = 'verified' and auth.uid() is not null
  order by full_name;
$$;

-- Auto-approval rules, evaluated after every endorsement.
create or replace function endorsements_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare r join_requests; sup text;
begin
  select * into r from join_requests where id = new.request_id and status = 'pending';
  if not found or r.program = 'faculty' then return null; end if;  -- faculty: moderators only

  select p.full_name into sup from profiles p
   where p.id = r.supervisor_id and p.user_id = new.endorser_id
     and p.program = 'faculty' and p.status = 'verified';
  if sup is not null then
    perform approve_request_internal(r.id, 'Approved by supervisor ' || sup);
  elsif (select count(*) from endorsements where request_id = r.id) >= endorsement_threshold() then
    perform approve_request_internal(r.id,
      'Approved by ' || endorsement_threshold() || ' member endorsements');
  end if;
  return null;
end $$;

-- "This is my student": faculty claim supervision of an applicant (who named them,
-- or named no listed supervisor) and endorse in one step, which approves them.
create function endorse_as_supervisor(req uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me profiles; r join_requests;
begin
  select * into me from profiles where user_id = auth.uid() and status = 'verified' and program = 'faculty';
  if not found then raise exception 'Only verified faculty can do this'; end if;
  select * into r from join_requests where id = req and status = 'pending' for update;
  if not found then raise exception 'Application not found or already decided'; end if;
  if r.program = 'faculty' then raise exception 'Faculty applications are approved by moderators'; end if;
  if r.supervisor_id is not null and r.supervisor_id <> me.id then
    raise exception 'This applicant named a different supervisor';
  end if;
  update join_requests set supervisor_id = me.id, pi_name = coalesce(pi_name, me.full_name) where id = req;
  insert into endorsements (request_id, endorser_id) values (req, auth.uid())
    on conflict do nothing;
  -- If they had already endorsed earlier (conflict), approve directly.
  perform approve_request_internal(req, 'Approved by supervisor ' || me.full_name)
    from join_requests where id = req and status = 'pending';
end $$;

drop function pending_applications();
create function pending_applications()
returns table (
  id uuid, full_name text, program program_type, batch_year int, end_year int,
  pi_name text, division text, evidence text, vouchers text, photo text, created_at timestamptz,
  email text, endorsement_count int, endorsed_by_me boolean, endorsers text[],
  supervisor_id uuid, supervisor_name text, names_me_as_supervisor boolean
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
         s.user_id is not distinct from auth.uid() and r.supervisor_id is not null
  from join_requests r
  left join profiles s on s.id = r.supervisor_id
  where r.status = 'pending' and is_verified() and r.user_id <> auth.uid()
  order by r.created_at;
$$;

revoke all on function is_faculty(), faculty_directory(), endorse_as_supervisor(uuid),
  pending_applications() from public, anon;
grant execute on function is_faculty(), faculty_directory(), endorse_as_supervisor(uuid),
  pending_applications() to authenticated;

-- ════════ 0004_security_hardening.sql ════════
-- RGCB ReConnect — security hardening
--
-- The anon key is public, so anyone can call the database API directly and skip the
-- app's own checks. Everything below is enforced in Postgres, not just in the app.
-- Constraints are NOT VALID so this applies cleanly to a database that already has rows;
-- they are still enforced on every new insert/update.

-- 1. Applications: the email is ALWAYS the signed-in account's verified email (no spoofing
--    someone else's address), and applicants can't attach themselves to an existing
--    roster/profile record (no takeover of someone else's listing).
create function join_requests_before_insert() returns trigger
language plpgsql security definer set search_path = public, auth as $$
begin
  -- auth.uid() is null only for the service role / SQL editor (trusted). NB: inside a
  -- SECURITY DEFINER function current_user is the owner, so it can't be used here.
  if auth.uid() is not null then
    new.user_id := auth.uid();
    new.email := (select u.email from auth.users u where u.id = auth.uid());
    new.profile_id := null;
    new.status := 'pending';
    new.reviewer_note := null; new.reviewed_by := null; new.reviewed_at := null;
    new.created_at := now();
  end if;
  return new;
end $$;
create trigger join_requests_bi before insert on join_requests
  for each row execute function join_requests_before_insert();

drop function if exists search_roster(text);  -- roster claiming is no longer part of the flow

-- 2. Profiles: owners can't change identity/bookkeeping columns either.
create or replace function profiles_guard() returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') and not is_admin() then
    if new.id is distinct from old.id
       or new.status is distinct from old.status
       or new.user_id is distinct from old.user_id
       or new.is_seeded is distinct from old.is_seeded
       or new.program is distinct from old.program
       or new.created_at is distinct from old.created_at then
      raise exception 'Only moderators can change membership status or role';
    end if;
  end if;
  return new;
end $$;

-- 3. Links must be plain http(s) URLs (blocks javascript:, data: etc.).
create function is_web_url(s text) returns boolean language sql immutable as $$
  select s is null or (length(s) <= 300 and s ~* '^https?://[^\s<>"]+$');
$$;
alter table profiles      add constraint profiles_linkedin_url check (is_web_url(linkedin_url)) not valid;
alter table profiles      add constraint profiles_website_url  check (is_web_url(website_url)) not valid;
alter table opportunities add constraint opportunities_apply_url check (is_web_url(apply_url)) not valid;

-- 4. Size limits on every free-text field (stops storage abuse and giant payloads).
alter table profiles add constraint profiles_lengths check (
      length(pi_name) <= 120 and length(division) <= 120 and length(thesis_title) <= 300
  and length(current_position) <= 150 and length(current_org) <= 150
  and length(city) <= 80 and length(country) <= 80
  and cardinality(keywords) <= 20 and length(array_to_string(keywords, ',')) <= 1000
  and cardinality(mentor_relocation) <= 20 and length(array_to_string(mentor_relocation, ',')) <= 500
) not valid;
alter table join_requests add constraint join_requests_lengths check (
      length(full_name) between 2 and 120 and length(pi_name) <= 120 and length(division) <= 120
) not valid;
alter table opportunities add constraint opportunities_lengths check (
      length(organization) <= 150 and length(location) <= 120 and length(country) <= 80
) not valid;
alter table profile_contacts add constraint profile_contacts_lengths check (
      length(email) <= 254 and length(phone) <= 30
) not valid;
-- No line breaks in email subjects (header-injection hygiene for the relay).
alter table contact_requests add constraint contact_subject_one_line check (subject !~ '[\r\n]') not valid;
alter table join_requests add constraint join_requests_year_order
  check (end_year is null or batch_year is null or end_year >= batch_year) not valid;

-- 5. Rate limits, enforced in the database so the API can't be used to flood.
create function enforce_rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int := tg_argv[1]::int; col text := tg_argv[0]; n int;
begin
  if auth.uid() is null then return new; end if;  -- service role / SQL editor
  execute format('select count(*) from %I where %I = $1 and created_at > now() - interval ''24 hours''',
                 tg_table_name, col)
    into n using auth.uid();
  if n >= lim then
    raise exception 'Daily limit reached. Please try again tomorrow.' using errcode = 'P0429';
  end if;
  return new;
end $$;
create trigger rl_contact     before insert on contact_requests for each row execute function enforce_rate_limit('from_user', '10');
create trigger rl_opportunity before insert on opportunities    for each row execute function enforce_rate_limit('author_id', '10');
create trigger rl_join        before insert on join_requests    for each row execute function enforce_rate_limit('user_id', '5');
create trigger rl_endorse     before insert on endorsements     for each row execute function enforce_rate_limit('endorser_id', '50');

-- 6. Lock down helper functions that nobody needs to call directly.
revoke all on function enforce_rate_limit(), join_requests_before_insert(),
  endorsements_after_insert(), profiles_before_write(), profiles_guard() from public, anon, authenticated;

-- ════════ 0005_social.sql ════════
-- RGCB ReConnect — private social layer: birthdays, posts, reactions, comments,
-- notifications, Drive-backed media.
-- Everything is members-only (RLS); birthdays live in the owner-only profile_contacts table.

-- ───────── birthdays (day + month only; no year, no age) ─────────
alter table profile_contacts
  add column birth_day smallint,
  add column birth_month smallint,
  add column birthday_visible boolean not null default true,
  add constraint birthday_valid check (
    (birth_day is null) = (birth_month is null)
    and (birth_month is null or (birth_month between 1 and 12 and birth_day between 1 and
         case when birth_month = 2 then 29 when birth_month in (4, 6, 9, 11) then 30 else 31 end)));

create function bday_in_year(y int, m int, d int) returns date language sql immutable as $$
  select case when m = 2 and d = 29 and not ((y % 4 = 0 and y % 100 <> 0) or y % 400 = 0)
              then make_date(y, 2, 28) else make_date(y, m, d) end;
$$;

-- Upcoming birthdays of members who chose to show theirs. `today` is passed by the app
-- (it uses India time, RGCB's home), so every member sees the same "today".
create function upcoming_birthdays(today date, days int default 7)
returns table (profile_id uuid, user_id uuid, full_name text, avatar text, program program_type,
               batch_year int, pi_name text, days_away int)
language sql stable security definer set search_path = public as $$
  with b as (
    select p.*, case when bday_in_year(extract(year from today)::int, c.birth_month, c.birth_day) >= today
                     then bday_in_year(extract(year from today)::int, c.birth_month, c.birth_day)
                     else bday_in_year(extract(year from today)::int + 1, c.birth_month, c.birth_day) end as next_date
    from profiles p join profile_contacts c on c.profile_id = p.id
    where p.status = 'verified' and c.birthday_visible and c.birth_month is not null
  )
  select id, user_id, full_name, avatar, program, batch_year, pi_name, (next_date - today)::int
  from b
  where is_verified() and next_date - today between 0 and least(greatest(days, 0), 31)
  order by next_date, full_name;
$$;

-- ───────── media stored in Google Drive (via the Apps Script backend) ─────────
-- Rows are written only by the server (service role) after a successful upload.
create table media_files (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users on delete cascade,
  drive_id   text not null unique check (drive_id ~ '^[A-Za-z0-9_-]{10,100}$'),
  mime       text not null check (mime in ('image/jpeg','image/png','image/webp','image/gif','application/pdf')),
  size_bytes int  not null check (size_bytes between 1 and 4194304),
  name       text check (length(name) <= 200),
  thumb      text check (is_small_image(thumb)),
  width      int, height int,
  created_at timestamptz not null default now()
);
alter table media_files enable row level security;
create policy media_read   on media_files for select using (is_verified());
create policy media_delete on media_files for delete using (owner_id = auth.uid() or is_admin());

create function owns_all_media(ids uuid[]) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (
    select 1 from unnest(ids) i
    where not exists (select 1 from media_files m where m.id = i and m.owner_id = auth.uid()));
$$;

-- ───────── posts ─────────
create type post_kind as enum ('update', 'memory', 'wish', 'general');

create table posts (
  id            uuid primary key default gen_random_uuid(),
  author_id     uuid not null default auth.uid() references auth.users on delete cascade,
  kind          post_kind not null default 'general',
  tag           text check (tag in ('new_job','paper','grant','defense','award','lab_fail','throwback','other')),
  body          text not null check (length(btrim(body)) between 1 and 3000),
  about_profile uuid references profiles on delete cascade,  -- the person being wished / celebrated
  media         uuid[] not null default '{}' check (cardinality(media) <= 6),
  created_at    timestamptz not null default now()
);
create index posts_created_idx on posts (created_at desc);
create index posts_about_idx on posts (about_profile, created_at desc);
alter table posts enable row level security;
create policy posts_read   on posts for select using (is_verified());
create policy posts_insert on posts for insert
  with check (is_verified() and author_id = auth.uid() and owns_all_media(media));
create policy posts_delete on posts for delete using (author_id = auth.uid() or is_admin());

create table comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references posts on delete cascade,
  author_id  uuid not null default auth.uid() references auth.users on delete cascade,
  body       text not null check (length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index comments_post_idx on comments (post_id, created_at);
alter table comments enable row level security;
create policy comments_read   on comments for select using (is_verified());
create policy comments_insert on comments for insert with check (is_verified() and author_id = auth.uid());
create function is_post_author(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from posts where id = pid and author_id = auth.uid());
$$;
create policy comments_delete on comments for delete
  using (author_id = auth.uid() or is_admin() or is_post_author(post_id));

create table reactions (
  post_id    uuid not null references posts on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  emoji      text not null check (emoji in ('🎉','❤️','👏','🧬','😂','🙏')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id, emoji)
);
alter table reactions enable row level security;
create policy reactions_read   on reactions for select using (is_verified());
create policy reactions_insert on reactions for insert with check (is_verified() and user_id = auth.uid());
create policy reactions_delete on reactions for delete using (user_id = auth.uid());

-- ───────── notifications ─────────
create table notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users on delete cascade,  -- recipient
  kind       text not null check (kind in ('reaction','comment','wish','mention','endorsed','welcome','birthday')),
  actor_id   uuid references auth.users on delete cascade,
  post_id    uuid references posts on delete cascade,
  detail     text check (length(detail) <= 200),
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on notifications (user_id, created_at desc);
alter table notifications enable row level security;
create policy notif_read   on notifications for select using (user_id = auth.uid());
create policy notif_update on notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notif_delete on notifications for delete using (user_id = auth.uid());

create function notify(recipient uuid, k text, actor uuid, pid uuid, d text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if recipient is null or recipient = actor then return; end if;
  insert into notifications (user_id, kind, actor_id, post_id, detail) values (recipient, k, actor, pid, left(d, 200));
end $$;

create function on_reaction() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform notify((select author_id from posts where id = new.post_id), 'reaction', new.user_id, new.post_id, new.emoji);
  return null;
end $$;
create trigger reactions_notify after insert on reactions for each row execute function on_reaction();

create function on_comment() returns trigger language plpgsql security definer set search_path = public as $$
declare p posts; about_user uuid;
begin
  select * into p from posts where id = new.post_id;
  perform notify(p.author_id, 'comment', new.author_id, p.id, left(new.body, 120));
  select user_id into about_user from profiles where id = p.about_profile;
  if about_user is distinct from p.author_id then
    perform notify(about_user, 'comment', new.author_id, p.id, left(new.body, 120));
  end if;
  return null;
end $$;
create trigger comments_notify after insert on comments for each row execute function on_comment();

create function on_post() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.about_profile is not null then
    perform notify((select user_id from profiles where id = new.about_profile),
                   case when new.kind = 'wish' then 'wish' else 'mention' end,
                   new.author_id, new.id, left(new.body, 120));
  end if;
  return null;
end $$;
create trigger posts_notify after insert on posts for each row execute function on_post();

create function on_endorsement_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform notify((select user_id from join_requests where id = new.request_id), 'endorsed', new.endorser_id, null, null);
  return null;
end $$;
create trigger endorsements_notify after insert on endorsements for each row execute function on_endorsement_notify();

create function on_join_approved() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    perform notify(new.user_id, 'welcome', null, null, new.reviewer_note);
  end if;
  return null;
end $$;
create trigger join_requests_welcome after update on join_requests for each row execute function on_join_approved();

-- ───────── community stats for the home page ─────────
create function batch_leaderboard()
returns table (batch_year int, members int)
language sql stable security definer set search_path = public as $$
  select batch_year, count(*)::int from profiles
  where status = 'verified' and batch_year is not null and is_verified()
  group by batch_year order by count(*) desc, batch_year desc limit 50;
$$;

-- ───────── rate limits (reuses enforce_rate_limit from 0004) ─────────
create trigger rl_posts     before insert on posts     for each row execute function enforce_rate_limit('author_id', '20');
create trigger rl_comments  before insert on comments  for each row execute function enforce_rate_limit('author_id', '100');
create trigger rl_reactions before insert on reactions for each row execute function enforce_rate_limit('user_id', '300');

revoke all on function notify(uuid, text, uuid, uuid, text), on_reaction(), on_comment(), on_post(),
  on_endorsement_notify(), on_join_approved() from public, anon, authenticated;
revoke all on function upcoming_birthdays(date, int), batch_leaderboard(), owns_all_media(uuid[]),
  is_post_author(uuid) from public, anon;
grant execute on function upcoming_birthdays(date, int), batch_leaderboard(), owns_all_media(uuid[]),
  is_post_author(uuid) to authenticated;

-- ════════ 0006_admin_roles.sql ════════
-- RGCB ReConnect — two admin levels + audit log
--
--   super_admin: everything an admin can do, plus adding, removing and promoting admins.
--   admin:       approve/reject applications, suspend/reinstate members, change a member's
--                role (e.g. make someone faculty), remove posts and comments.
--
-- Safety rules (enforced here, not just in the UI):
--   * Only super admins change the admin list. There must always be at least one super admin.
--   * Admins can't suspend or change the role of another admin; remove their admin role first.
--   * Every admin action is written to admin_audit, which admins can read and nobody can edit.

alter table admins
  add column role text not null default 'admin' check (role in ('admin', 'super_admin')),
  add column added_by uuid references auth.users on delete set null;

-- Existing setups: if no super admin exists yet, promote the earliest admin.
update admins set role = 'super_admin'
 where user_id = (select user_id from admins order by created_at limit 1)
   and not exists (select 1 from admins where role = 'super_admin');

create function is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid() and role = 'super_admin');
$$;

-- ───────── audit log ─────────
create table admin_audit (
  id          bigint generated always as identity primary key,
  actor_id    uuid references auth.users on delete set null,
  action      text not null,
  target_user uuid,
  target_name text,
  detail      text,
  created_at  timestamptz not null default now()
);
create index admin_audit_created_idx on admin_audit (created_at desc);
alter table admin_audit enable row level security;
create policy audit_read on admin_audit for select using (is_admin());  -- no write policies: append-only via functions

create function audit(act text, target uuid, d text) returns void
language sql security definer set search_path = public as $$
  insert into admin_audit (actor_id, action, target_user, target_name, detail)
  values (auth.uid(), act, target, (select full_name from profiles where user_id = target), left(d, 500));
$$;

-- ───────── super admin: manage the admin list ─────────
-- new_role: 'admin', 'super_admin', or null to remove admin rights.
create function set_admin_role(target uuid, new_role text) returns void
language plpgsql security definer set search_path = public as $$
declare cur text;
begin
  if not is_super_admin() then raise exception 'Only super admins can change admin roles'; end if;
  if new_role is not null and new_role not in ('admin', 'super_admin') then raise exception 'Unknown role'; end if;
  if not exists (select 1 from auth.users where id = target) then raise exception 'No such user'; end if;

  select role into cur from admins where user_id = target;
  if cur = 'super_admin' and new_role is distinct from 'super_admin'
     and (select count(*) from admins where role = 'super_admin') <= 1 then
    raise exception 'There must always be at least one super admin';
  end if;
  -- New admins must be verified members (existing admins may have no alumni profile).
  if cur is null and new_role is not null
     and not exists (select 1 from profiles where user_id = target and status = 'verified') then
    raise exception 'Only verified members can be made admins';
  end if;

  if new_role is null then
    delete from admins where user_id = target;
  else
    insert into admins (user_id, role, added_by) values (target, new_role, auth.uid())
    on conflict (user_id) do update set role = excluded.role;
  end if;
  perform audit(case when new_role is null then 'admin_removed' else 'admin_role_set' end,
                target, coalesce(cur, 'none') || ' → ' || coalesce(new_role, 'none'));
end $$;

-- ───────── admins: member moderation ─────────
create function admin_set_member_status(pid uuid, new_status member_status, reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare p profiles;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if new_status not in ('verified', 'suspended') then raise exception 'Status must be verified or suspended'; end if;
  select * into p from profiles where id = pid for update;
  if not found or p.user_id is null then raise exception 'Member not found'; end if;
  if exists (select 1 from admins where user_id = p.user_id) then
    raise exception 'Remove their admin role first (super admins only)';
  end if;
  update profiles set status = new_status where id = pid;
  perform audit(case when new_status = 'suspended' then 'member_suspended' else 'member_reinstated' end, p.user_id, reason);
end $$;

create function admin_set_member_program(pid uuid, new_program program_type)
returns void language plpgsql security definer set search_path = public as $$
declare p profiles;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into p from profiles where id = pid for update;
  if not found then raise exception 'Member not found'; end if;
  if exists (select 1 from admins where user_id = p.user_id) and not is_super_admin() then
    raise exception 'Only super admins can change another admin''s role';
  end if;
  update profiles set program = new_program where id = pid;
  perform audit('member_role_set', p.user_id, p.program || ' → ' || new_program);
end $$;

-- ───────── automatic audit entries ─────────
create function audit_join_decision() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status <> old.status and new.status in ('approved', 'rejected') then
    insert into admin_audit (actor_id, action, target_user, target_name, detail)
    values (auth.uid(),
            case when new.status = 'rejected' then 'application_rejected'
                 when is_admin() then 'application_approved' else 'application_auto_approved' end,
            new.user_id, new.full_name, new.reviewer_note);
  end if;
  return null;
end $$;
create trigger join_requests_audit after update on join_requests
  for each row execute function audit_join_decision();

create function audit_moderated_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and auth.uid() <> old.author_id and is_admin() then
    perform audit(tg_table_name || '_removed', old.author_id, left(old.body, 200));
  end if;
  return null;
end $$;
create trigger posts_audit    after delete on posts    for each row execute function audit_moderated_delete();
create trigger comments_audit after delete on comments for each row execute function audit_moderated_delete();

-- Admins can see the admin list with roles (policy from 0001 already allows select).
revoke all on function audit(text, uuid, text), audit_join_decision(), audit_moderated_delete() from public, anon, authenticated;
revoke all on function set_admin_role(uuid, text), admin_set_member_status(uuid, member_status, text),
  admin_set_member_program(uuid, program_type), is_super_admin() from public, anon;
grant execute on function set_admin_role(uuid, text), admin_set_member_status(uuid, member_status, text),
  admin_set_member_program(uuid, program_type), is_super_admin() to authenticated;

-- ════════ 0007_scientists.sql ════════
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

-- ════════ 0008_seed_scientists.sql ════════
-- RGCB ReConnect — seed the scientist list (safe to re-run; existing names are left as they are).
-- Current: https://rgcb.res.in/scientist_directory · Former: PhD guides on https://rgcb.res.in/alumni (read 2026-12-06).
-- Admins can correct or extend it in the app (Admin → Scientists).
insert into scientists (full_name, designation, division, is_current) values
  ('Dr. Ananthalakshmy Sundararaman', 'Scientist C & DBT-Ramalingaswami Fellow', 'Cardiovascular Diseases & Diabetes Biology', true),
  ('Dr. Anish Kundu', 'Scientist C', 'Plant Biotechnology & Disease Biology', true),
  ('Dr. Ani V. Das', 'Senior Program Scientist', 'Cancer Research', true),
  ('Dr. Arun Sankaradoss', 'Scientist C', 'Pathogen Biology', true),
  ('Dr. S. Asha Nair', 'Scientist G & Dean (Research Administration & Faculty Affairs)', 'Cancer Research', true),
  ('Dr. Beena Pillai', 'Director', 'Neurobiology', true),
  ('Dr. Debanjan Bhowmik', 'Scientist C', 'Transdisciplinary Biology', true),
  ('Dr. Debasree Dutta', 'Scientist F', 'Regenerative Biology', true),
  ('Dr. Devasena Anantharaman', 'Scientist F & Wellcome Trust-India Alliance Intermediate Fellow', 'Cancer Research', true),
  ('Dr. Dileep Vasudevan', 'Scientist F & Associate Dean (Academic Affairs)', 'Transdisciplinary Biology', true),
  ('Dr. K. B. Harikumar', 'Scientist F', 'Cancer Research', true),
  ('Dr. Jackson James', 'Scientist G', 'Regenerative Biology', true),
  ('Dr. John Bernet Johnson', 'Scientist E-II', 'Pathogen Biology', true),
  ('Dr. Karthik Subramanian', 'Scientist E-I', 'Pathogen Biology', true),
  ('Dr. Karthika Rajeeve', 'Scientist E-I', 'Pathogen Biology', true),
  ('Dr. Kathiresan Natarajan', 'Scientist E-I', 'Transdisciplinary Biology', true),
  ('Dr. Leny Jose', 'Scientist E-I', 'Pathogen Biology', true),
  ('Dr. N. G. Lightson', 'Scientist E-I', 'Transdisciplinary Biology', true),
  ('Dr. K. R. Mahendran', 'Scientist E-II', 'Transdisciplinary Biology', true),
  ('Dr. S. Manjula', 'Scientist G', 'Plant Biotechnology & Disease Biology', true),
  ('Dr. Moumita Srivastava', 'Scientist C', 'Plant Biotechnology & Disease Biology', true),
  ('Dr. Nagarjun Narayanaswamy', 'Scientist C', 'Transdisciplinary Biology', true),
  ('Dr. Pallabi Mitra', 'Scientist C', 'Pathogen Biology', true),
  ('Dr. Parijat Senapati', 'Scientist C & DBT-Ramalingaswami Fellow', 'Cancer Research', true),
  ('Dr. Priya Srinivas', 'Scientist G', 'Cancer Research', true),
  ('Dr. R. Radhakrishnan', 'Scientist G & Head, LMMD', null, true),
  ('Dr. Rajeeve Sivadasan', 'DBT-Ramalingaswami Faculty Fellow', 'Neurobiology', true),
  ('Dr. Rajesh Chandramohanadas', 'Scientist F', 'Pathogen Biology', true),
  ('Dr. Rakesh S. Laishram', 'Scientist F & Dean (Academic Affairs)', 'Cardiovascular Diseases & Diabetes Biology', true),
  ('Dr. Ramesh Pothuraju', 'Scientist C', 'Cancer Research', true),
  ('Dr. Rashmi Mishra', 'Scientist E-II', 'Neurobiology', true),
  ('Dr. T. R. Santhosh Kumar', 'Scientist G', 'Cancer Research', true),
  ('Dr. Shijulal Nelson Sathi', 'Scientist E-I & Co-ordinator, Bioinformatics Facility', 'Transdisciplinary Biology', true),
  ('Dr. E. Sreekumar', 'Scientist G', 'Pathogen Biology', true),
  ('Dr. Sunil Martin', 'Scientist E-II', 'Cancer Research', true),
  ('Dr. Tessy Thomas Maliekal', 'Scientist F', 'Cancer Research', true),
  ('Dr. G. S. Vinod Kumar', 'Scientist F', 'Cancer Research', true),
  ('Dr. Abdul Jaleel K. A.', null, null, false),
  ('Dr. Arumugam Rajavelu', null, null, false),
  ('Dr. C. C. Kartha', null, null, false),
  ('Dr. D. Karunagaran', null, null, false),
  ('Dr. D. V. Singh', null, null, false),
  ('Dr. E. V. Soniya', null, null, false),
  ('Dr. G. Pradeep Kumar', null, null, false),
  ('Dr. G. Purushothama', null, null, false),
  ('Dr. George Thomas', null, null, false),
  ('Dr. K. Harikrishnan', null, null, false),
  ('Dr. K. Santhosh Kumar', null, null, false),
  ('Dr. M. R. Das', null, null, false),
  ('Prof. M. Radhakrishna Pillai', null, null, false),
  ('Dr. Malini Laloraya', null, null, false),
  ('Dr. Moinak Banerjee', null, null, false),
  ('Dr. N. S. Banerjee', null, null, false),
  ('Dr. Paul Murugan', null, null, false),
  ('Dr. R. Ajay Kumar', null, null, false),
  ('Dr. R. V. Omkumar', null, null, false),
  ('Dr. R. V. Thampan', null, null, false),
  ('Dr. Radhika Nair', null, null, false),
  ('Dr. Ruby John Anto', null, null, false),
  ('Dr. Sabu Thomas', null, null, false),
  ('Dr. Sanil George', null, null, false),
  ('Dr. Sathish Mundayoor', null, null, false),
  ('Dr. Sreeja S.', null, null, false),
  ('Dr. Sugunan', null, null, false),
  ('Dr. Sumi S.', null, null, false),
  ('Dr. Suparna Sengupta', null, null, false),
  ('Dr. Surya Ramachandran', null, null, false),
  ('Dr. T. J. Rasool', null, null, false),
  ('Dr. Umasankar P. K.', null, null, false),
  ('Dr. V. V. Asha', null, null, false)
on conflict (lower(btrim(full_name))) do nothing;

-- Link faculty who are already members, where exactly one verified faculty profile has the same name.
update scientists s set profile_id = m.pid
from (select name_key(full_name) k, min(id::text)::uuid pid from profiles
      where program = 'faculty' and status = 'verified' group by 1 having count(*) = 1) m
where s.profile_id is null and name_key(s.full_name) = m.k
  and not exists (select 1 from scientists x where x.profile_id = m.pid);

commit;
