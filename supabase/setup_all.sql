-- RGCB ReConnect — complete database setup (migrations 0001–0017) in one transaction.
-- New project: paste this whole file into Supabase → SQL Editor → Run.
-- Upgrading? Run only the numbered migrations in supabase/migrations/ you have not run yet, in order.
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

-- ════════ 0009_community.sql ════════
-- RGCB ReConnect — community features from the engagement plan.
--   Lab families (by supervisor) · badges · "I'm in town" · coffee roulette · weekly quiz
--   · reports · alumnus of the month · events & RSVPs · ORCID paper alerts · bio-art posts
-- Everything is members-only (is_verified()) and every write that members make is rate-limited.

-- ═════════ shared: new notification kinds, new post tag ═════════
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in
  ('reaction','comment','wish','mention','endorsed','welcome','birthday',
   'in_town','coffee','event','paper','spotlight','lab_family'));

alter table posts drop constraint posts_tag_check;
alter table posts add constraint posts_tag_check check (tag in
  ('new_job','paper','grant','defense','award','lab_fail','throwback','bioart','other'));

-- ═════════ 1. Lab families: everyone grouped under their supervisor ═════════
alter table profiles add column scientist_id uuid references scientists on delete set null;
create index profiles_scientist_idx on profiles (scientist_id);

-- The supervisor link and the PI name stay in step: picking a scientist sets the name;
-- typing a name that matches a listed scientist links them.
create function profiles_link_scientist() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Only the name was edited: work the link out again from the new name.
  if tg_op = 'UPDATE' and new.scientist_id is not distinct from old.scientist_id
     and new.pi_name is distinct from old.pi_name then
    new.scientist_id := null;
  end if;
  if new.scientist_id is not null then
    select full_name into new.pi_name from scientists where id = new.scientist_id;
    if not found then new.scientist_id := null; end if;
  end if;
  if new.scientist_id is null and nullif(btrim(new.pi_name), '') is not null then
    new.scientist_id := (select s.id from scientists s where name_key(s.full_name) = name_key(new.pi_name)
                         order by s.is_current desc limit 1);
    if new.scientist_id is not null then
      select full_name into new.pi_name from scientists where id = new.scientist_id;
    end if;
  end if;
  return new;
end $$;
create trigger profiles_scientist before insert or update of pi_name, scientist_id on profiles
  for each row execute function profiles_link_scientist();

-- Approved applications carry their scientist over to the new profile, and welcome the lab.
create function join_requests_lab_family() returns trigger
language plpgsql security definer set search_path = public as $$
declare sid uuid; head uuid; nm text;
begin
  if new.status = 'approved' and old.status is distinct from 'approved' and new.profile_id is not null then
    if new.scientist_id is not null then
      update profiles set scientist_id = new.scientist_id where id = new.profile_id;
    end if;
    select scientist_id, full_name into sid, nm from profiles where id = new.profile_id;
    if sid is not null and new.program <> 'faculty' then
      -- Tell up to 50 labmates (and the PI, if on ReConnect) that a new member of the family joined.
      insert into notifications (user_id, kind, actor_id, detail)
      select p.user_id, 'lab_family', new.user_id, left(nm, 120)
      from profiles p
      where p.status = 'verified' and p.user_id is not null and p.user_id <> new.user_id
        and (p.scientist_id = sid or p.id = (select profile_id from scientists where id = sid))
      limit 50;
    end if;
  end if;
  return null;
end $$;
create trigger join_requests_lab_family after update on join_requests
  for each row execute function join_requests_lab_family();

-- Backfill existing members from their typed PI names.
update profiles p set scientist_id = s.id
from scientists s
where p.scientist_id is null and p.pi_name is not null and name_key(p.pi_name) = name_key(s.full_name);

-- Every lab family with its size, for the Labs page.
create function lab_families()
returns table (id uuid, full_name text, designation text, division text, is_current boolean,
               head_profile uuid, members int, first_batch int, last_batch int)
language sql stable security definer set search_path = public as $$
  select s.id, s.full_name, s.designation, s.division, s.is_current, s.profile_id,
         count(p.id)::int, min(p.batch_year), max(p.batch_year)
  from scientists s
  left join profiles p on p.scientist_id = s.id and p.status = 'verified' and p.id is distinct from s.profile_id
  where is_verified()
  group by s.id
  order by count(p.id) desc, s.is_current desc, s.full_name;
$$;

-- ═════════ 3. "I'm in town": alumni in that city get a heads-up ═════════
create table trips (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null default auth.uid() references auth.users on delete cascade,
  city       text not null check (length(btrim(city)) between 2 and 80),
  country    text check (length(country) <= 80),
  starts_on  date not null,
  ends_on    date not null,
  note       text check (length(note) <= 500),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on and ends_on - starts_on <= 90)
);
create index trips_dates_idx on trips (ends_on);
alter table trips enable row level security;
grant select, insert, delete on trips to authenticated;
create policy trips_read   on trips for select using (is_verified());
create policy trips_insert on trips for insert with check (is_verified() and author_id = auth.uid()
  and ends_on >= (now() at time zone 'Asia/Kolkata')::date);
create policy trips_delete on trips for delete using (author_id = auth.uid() or is_admin());
create trigger rl_trips before insert on trips for each row execute function enforce_rate_limit('author_id', '5');

create function trips_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, kind, actor_id, detail)
  select p.user_id, 'in_town', new.author_id,
         left(new.city || ', ' || to_char(new.starts_on, 'DD Mon') || '–' || to_char(new.ends_on, 'DD Mon'), 200)
  from profiles p
  where p.status = 'verified' and p.user_id is not null and p.user_id <> new.author_id
    and lower(btrim(p.city)) = lower(btrim(new.city))
  limit 300;
  return null;
end $$;
create trigger trips_notify after insert on trips for each row execute function trips_notify();

-- ═════════ 4. Coffee roulette: opt-in, monthly random pairs ═════════
alter table profile_contacts add column coffee_opt_in boolean not null default false;

create table coffee_pairs (
  id         uuid primary key default gen_random_uuid(),
  round      date not null,              -- first day of the month (IST)
  a          uuid not null references profiles on delete cascade,
  b          uuid not null references profiles on delete cascade,
  created_at timestamptz not null default now(),
  check (a <> b)
);
create index coffee_pairs_round_idx on coffee_pairs (round);
alter table coffee_pairs enable row level security;
grant select on coffee_pairs to authenticated;
-- Written only by the monthly job (service role); each person sees their own pairs.
create policy coffee_read on coffee_pairs for select using (a = my_profile_id() or b = my_profile_id() or is_admin());

create function my_coffee_match()
returns table (round date, profile_id uuid, full_name text, avatar text, program program_type,
               batch_year int, current_position text, current_org text, city text, country text)
language sql stable security definer set search_path = public as $$
  select c.round, p.id, p.full_name, p.avatar, p.program, p.batch_year, p.current_position, p.current_org, p.city, p.country
  from coffee_pairs c
  join profiles p on p.id = case when c.a = my_profile_id() then c.b else c.a end
  where (c.a = my_profile_id() or c.b = my_profile_id()) and p.status = 'verified'
  order by c.round desc limit 1;
$$;

create function coffee_count() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from profile_contacts c join profiles p on p.id = c.profile_id
  where c.coffee_opt_in and p.status = 'verified' and is_verified();
$$;

-- ═════════ 5. Weekly quiz (trivia and "guess the image") ═════════
create table quizzes (
  id          uuid primary key default gen_random_uuid(),
  question    text not null check (length(btrim(question)) between 5 and 500),
  image       text check (image is null or (length(image) <= 200000 and image like 'data:image/%;base64,%')),
  options     text[] not null check (cardinality(options) between 2 and 6),
  answer      int not null,
  explanation text check (length(explanation) <= 1000),
  opens_at    timestamptz not null default now(),
  closes_at   timestamptz not null,
  created_by  uuid default auth.uid() references auth.users on delete set null,
  created_at  timestamptz not null default now(),
  check (answer between 1 and cardinality(options)),
  check (closes_at > opens_at)
);
alter table quizzes enable row level security;
grant select, insert, update, delete on quizzes to authenticated;
-- Members never read the table directly (it holds the answer); they use list_quizzes().
create policy quizzes_admin on quizzes for all using (is_admin()) with check (is_admin());

create table quiz_answers (
  quiz_id    uuid not null references quizzes on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  choice     int not null,
  created_at timestamptz not null default now(),
  primary key (quiz_id, user_id)
);
alter table quiz_answers enable row level security;
grant select on quiz_answers to authenticated;
create policy quiz_answers_own on quiz_answers for select using (user_id = auth.uid());

create function answer_quiz(q uuid, pick int) returns void
language plpgsql security definer set search_path = public as $$
declare z quizzes;
begin
  if not is_verified() then raise exception 'Members only'; end if;
  select * into z from quizzes where id = q;
  if not found or now() < z.opens_at then raise exception 'Quiz not found'; end if;
  if now() >= z.closes_at then raise exception 'This quiz has closed'; end if;
  if pick < 1 or pick > cardinality(z.options) then raise exception 'Pick one of the options'; end if;
  insert into quiz_answers (quiz_id, user_id, choice) values (q, auth.uid(), pick)
    on conflict do nothing;   -- one answer each; no changing it after seeing others talk
end $$;

-- Answers and explanations are only revealed once a quiz closes.
create function list_quizzes(max int default 10)
returns table (id uuid, question text, image text, options text[], opens_at timestamptz, closes_at timestamptz,
               closed boolean, answer int, explanation text, my_choice int, answers int, correct int)
language sql stable security definer set search_path = public as $$
  select z.id, z.question, z.image, z.options, z.opens_at, z.closes_at, now() >= z.closes_at,
         case when now() >= z.closes_at then z.answer end,
         case when now() >= z.closes_at then z.explanation end,
         (select a.choice from quiz_answers a where a.quiz_id = z.id and a.user_id = auth.uid()),
         (select count(*)::int from quiz_answers a where a.quiz_id = z.id),
         case when now() >= z.closes_at then (select count(*)::int from quiz_answers a where a.quiz_id = z.id and a.choice = z.answer) end
  from quizzes z
  where is_verified() and z.opens_at <= now()
  order by z.closes_at desc limit least(max, 50);
$$;

create function quiz_leaderboard()
returns table (profile_id uuid, full_name text, avatar text, batch_year int, correct int)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.avatar, p.batch_year, count(*)::int
  from quiz_answers a join quizzes z on z.id = a.quiz_id and now() >= z.closes_at and a.choice = z.answer
  join profiles p on p.user_id = a.user_id and p.status = 'verified'
  where is_verified()
  group by p.id order by count(*) desc, min(a.created_at) limit 10;
$$;

-- ═════════ 6. Reports: any member can flag a post or comment for moderators ═════════
create table reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references auth.users on delete cascade,
  post_id     uuid references posts on delete cascade,
  comment_id  uuid references comments on delete cascade,
  reason      text not null check (length(btrim(reason)) between 3 and 500),
  status      text not null default 'open' check (status in ('open', 'resolved')),
  resolved_by uuid references auth.users on delete set null,
  created_at  timestamptz not null default now(),
  check ((post_id is null) <> (comment_id is null))
);
alter table reports enable row level security;
grant select, insert, update on reports to authenticated;
create policy reports_insert on reports for insert with check (is_verified() and reporter_id = auth.uid() and status = 'open');
create policy reports_admin_read on reports for select using (is_admin());
create policy reports_admin_update on reports for update using (is_admin()) with check (is_admin());
create trigger rl_reports before insert on reports for each row execute function enforce_rate_limit('reporter_id', '20');

create function open_report_count() returns int
language sql stable security definer set search_path = public as $$
  select case when is_admin() then (select count(*)::int from reports where status = 'open') else 0 end;
$$;

-- ═════════ 7. Alumnus of the month ═════════
create table spotlights (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles on delete cascade,
  title      text not null check (length(btrim(title)) between 3 and 150),
  body       text not null check (length(btrim(body)) between 10 and 6000),
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now()
);
alter table spotlights enable row level security;
grant select, insert, update, delete on spotlights to authenticated;
create policy spotlights_read  on spotlights for select using (is_verified());
create policy spotlights_admin on spotlights for all using (is_admin()) with check (is_admin());

create function spotlights_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, kind, actor_id, detail)
  select user_id, 'spotlight', new.created_by, left(new.title, 200) from profiles
  where id = new.profile_id and user_id is not null;
  return null;
end $$;
create trigger spotlights_notify after insert on spotlights for each row execute function spotlights_notify();

-- ═════════ 8. Events: Science Chai, AMAs, reunions, meetups ═════════
create table events (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null default auth.uid() references auth.users on delete cascade,
  kind        text not null default 'meetup' check (kind in ('science_chai','ama','reunion','meetup','other')),
  title       text not null check (length(btrim(title)) between 3 and 150),
  description text check (length(description) <= 3000),
  starts_at   timestamptz not null,
  ends_at     timestamptz,
  location    text check (length(location) <= 200),
  link        text check (link is null or is_web_url(link)),
  created_at  timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);
create index events_starts_idx on events (starts_at);
alter table events enable row level security;
grant select, insert, update, delete on events to authenticated;
create policy events_read   on events for select using (is_verified());
create policy events_insert on events for insert with check (is_verified() and author_id = auth.uid() and starts_at > now() - interval '1 day');
create policy events_update on events for update using (author_id = auth.uid() or is_admin()) with check (author_id = auth.uid() or is_admin());
create policy events_delete on events for delete using (author_id = auth.uid() or is_admin());
create trigger rl_events before insert on events for each row execute function enforce_rate_limit('author_id', '5');

create table event_rsvps (
  event_id   uuid not null references events on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  status     text not null check (status in ('going', 'maybe')),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
alter table event_rsvps enable row level security;
grant select, insert, update, delete on event_rsvps to authenticated;
create policy rsvps_read   on event_rsvps for select using (is_verified());
create policy rsvps_write  on event_rsvps for insert with check (is_verified() and user_id = auth.uid());
create policy rsvps_update on event_rsvps for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy rsvps_delete on event_rsvps for delete using (user_id = auth.uid());

-- The organiser hears about each new "going".
create function rsvps_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'going' and (tg_op = 'INSERT' or old.status <> 'going') then
    insert into notifications (user_id, kind, actor_id, detail)
    select e.author_id, 'event', new.user_id, left(e.title, 200) from events e
    where e.id = new.event_id and e.author_id <> new.user_id;
  end if;
  return null;
end $$;
create trigger rsvps_notify after insert or update on event_rsvps for each row execute function rsvps_notify();

-- ═════════ 9. ORCID paper alerts (weekly job, service role only) ═════════
create table orcid_seen (
  profile_id uuid not null references profiles on delete cascade,
  put_code   text not null,
  seen_at    timestamptz not null default now(),
  primary key (profile_id, put_code)
);
alter table orcid_seen enable row level security;   -- no policies: only the service role touches it

-- ═════════ 10. Bio-art of the month: the most-loved bio-art post ═════════
create function top_bioart(since timestamptz)
returns table (post_id uuid, reactions int)
language sql stable security definer set search_path = public as $$
  select p.id, count(r.*)::int from posts p left join reactions r on r.post_id = p.id
  where is_verified() and p.tag = 'bioart' and p.created_at >= since
  group by p.id order by count(r.*) desc, p.created_at limit 1;
$$;

-- ═════════ 11. Badges: for helping others, never for posting a lot ═════════
create function member_badges(pid uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select case when not is_verified() then '{}'::text[] else array_remove(array[
    case when (select count(*) from profiles x where x.status = 'verified'
               and (x.created_at, x.id) <= (p.created_at, p.id)) <= 100 then 'founding' end,
    case when (select count(*) from endorsements e join join_requests r on r.id = e.request_id
               where e.endorser_id = p.user_id and r.status = 'approved') >= 5 then 'connector' end,
    case when p.can_refer then 'referrer' end,
    case when p.mentor_applications or cardinality(p.mentor_relocation) > 0 then 'mentor' end,
    case when p.program = 'faculty' then 'lab_head' end,
    case when (select count(*) from trips t where t.author_id = p.user_id) >= 3 then 'globetrotter' end,
    case when (select count(*) from event_rsvps v join events e on e.id = v.event_id
               where v.user_id = p.user_id and v.status = 'going' and e.starts_at < now()) >= 3 then 'regular' end,
    case when (select count(*) from quiz_answers a join quizzes q on q.id = a.quiz_id
               where a.user_id = p.user_id and q.closes_at < now() and a.choice = q.answer) >= 10 then 'quiz_whiz' end,
    case when exists (select 1 from spotlights s where s.profile_id = p.id) then 'spotlight' end
  ], null) end
  from profiles p where p.id = pid and p.status = 'verified';
$$;

-- ═════════ 12. Mobile and WhatsApp numbers (optional, private unless shared) ═════════
alter table profile_contacts add column whatsapp text,
  add column show_phone boolean not null default false;   -- if true, verified members may see both numbers
alter table profile_contacts add constraint profile_contacts_phone_format
  check (phone is null or phone ~ '^\+?[0-9][0-9 ()-]{6,19}$') not valid;
alter table profile_contacts add constraint profile_contacts_whatsapp_format
  check (whatsapp is null or whatsapp ~ '^\+?[0-9][0-9 ()-]{6,19}$');

create function visible_phones(pid uuid) returns table (phone text, whatsapp text)
language sql stable security definer set search_path = public as $$
  select c.phone, c.whatsapp from profile_contacts c
  where c.profile_id = pid
    and (is_admin() or c.profile_id = my_profile_id() or (c.show_phone and is_verified()));
$$;
revoke all on function visible_phones(uuid) from public, anon;
grant execute on function visible_phones(uuid) to authenticated;

-- ═════════ permissions ═════════
revoke all on function profiles_link_scientist(), join_requests_lab_family(), trips_notify(),
  spotlights_notify(), rsvps_notify() from public, anon, authenticated;
revoke all on function lab_families(), member_badges(uuid), my_coffee_match(), coffee_count(),
  answer_quiz(uuid, int), list_quizzes(int), quiz_leaderboard(), open_report_count(), top_bioart(timestamptz)
  from public, anon;
grant execute on function lab_families(), member_badges(uuid), my_coffee_match(), coffee_count(),
  answer_quiz(uuid, int), list_quizzes(int), quiz_leaderboard(), open_report_count(), top_bioart(timestamptz)
  to authenticated;

-- ════════ 0010_join_phone.sql ════════
-- RGCB ReConnect — optional mobile / WhatsApp numbers on the join form.
-- Only the applicant and moderators can read join requests (RLS from 0001); endorsers never see them.
-- On approval the numbers move to the private profile_contacts row (hidden from members unless shared).

alter table join_requests
  add column phone text check (phone is null or phone ~ '^\+?[0-9][0-9 ()-]{6,19}$'),
  add column whatsapp text check (whatsapp is null or whatsapp ~ '^\+?[0-9][0-9 ()-]{6,19}$');

create function join_requests_copy_phone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' and new.profile_id is not null
     and (new.phone is not null or new.whatsapp is not null) then
    insert into profile_contacts (profile_id, phone, whatsapp) values (new.profile_id, new.phone, new.whatsapp)
    on conflict (profile_id) do update
      set phone = coalesce(profile_contacts.phone, excluded.phone),
          whatsapp = coalesce(profile_contacts.whatsapp, excluded.whatsapp);
  end if;
  return null;
end $$;
create trigger join_requests_copy_phone after update on join_requests
  for each row execute function join_requests_copy_phone();
revoke all on function join_requests_copy_phone() from public, anon, authenticated;

-- ════════ 0011_reapprove.sql ════════
-- Undo a mistaken rejection. Moderators can approve an application that was rejected,
-- as long as that person is not already a member and has no newer application waiting.
create or replace function reapprove_join_request(req uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare r join_requests; pid uuid;
begin
  if not is_admin() then raise exception 'Moderators only'; end if;
  select * into r from join_requests where id = req and status = 'rejected' for update;
  if not found then raise exception 'Application not found or not rejected'; end if;
  if exists (select 1 from profiles where user_id = r.user_id and status = 'verified') then
    raise exception 'They are already a member';
  end if;
  if exists (select 1 from join_requests where user_id = r.user_id and status = 'pending') then
    raise exception 'They have a newer application waiting: approve that one instead';
  end if;
  update join_requests set status = 'pending' where id = req;
  pid := approve_request_internal(req, 'Approved by moderator (earlier rejection undone)');
  if pid is null then raise exception 'Could not approve'; end if;
  return pid;
end $$;
revoke all on function reapprove_join_request(uuid) from public, anon;
grant execute on function reapprove_join_request(uuid) to authenticated;

-- ════════ 0012_polls.sql ════════
-- RGCB ReConnect — member polls.
--   * Moderators create polls; every verified member can vote: agree / disagree / neutral / something else.
--   * Each voter chooses OPEN (name, choice and comment visible to members) or SECRET (only they see
--     their own choice; everyone else, moderators included, sees only the counts).
--   * Self-contained: nothing else references these tables, so all poll data can be cleared at any time
--     (super admins: Admin → Setup → "Clear all poll data", or run clear_poll_data()).

alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in
  ('reaction','comment','wish','mention','endorsed','welcome','birthday',
   'in_town','coffee','event','paper','spotlight','lab_family','poll'));

create table polls (
  id          uuid primary key default gen_random_uuid(),
  question    text not null check (length(btrim(question)) between 5 and 300),
  details     text check (length(details) <= 3000),
  closes_at   timestamptz not null,
  created_by  uuid default auth.uid() references auth.users on delete set null,
  created_at  timestamptz not null default now(),
  check (closes_at > created_at)
);
create index polls_closes_idx on polls (closes_at desc);
alter table polls enable row level security;
grant select, insert, update, delete on polls to authenticated;
create policy polls_read  on polls for select using (is_verified());
create policy polls_admin on polls for all using (is_admin()) with check (is_admin());

create table poll_votes (
  poll_id    uuid not null references polls on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  choice     text not null check (choice in ('agree','disagree','neutral','other')),
  comment    text check (length(comment) <= 500),
  is_public  boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (poll_id, user_id),
  check (choice <> 'other' or length(btrim(coalesce(comment, ''))) >= 2)
);
alter table poll_votes enable row level security;
grant select on poll_votes to authenticated;
-- Only your own vote is readable directly. Nobody (moderators included) can read others' secret votes;
-- counts and OPEN votes come through the functions below.
create policy poll_votes_own on poll_votes for select using (user_id = auth.uid());

-- Vote, or change your vote / its visibility, while the poll is open.
create function cast_poll_vote(p uuid, pick text, note text, open_vote boolean) returns void
language plpgsql security definer set search_path = public as $$
declare z polls;
begin
  if not is_verified() then raise exception 'Members only'; end if;
  select * into z from polls where id = p;
  if not found then raise exception 'Poll not found'; end if;
  if now() >= z.closes_at then raise exception 'This poll has closed'; end if;
  if pick not in ('agree','disagree','neutral','other') then raise exception 'Choose an option'; end if;
  note := nullif(btrim(left(note, 500)), '');
  if pick = 'other' and note is null then raise exception 'Tell us what you would like to say'; end if;
  insert into poll_votes (poll_id, user_id, choice, comment, is_public)
  values (p, auth.uid(), pick, note, coalesce(open_vote, false))
  on conflict (poll_id, user_id) do update
    set choice = excluded.choice, comment = excluded.comment, is_public = excluded.is_public, updated_at = now();
end $$;

create function withdraw_poll_vote(p uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_verified() then raise exception 'Members only'; end if;
  if exists (select 1 from polls where id = p and now() >= closes_at) then raise exception 'This poll has closed'; end if;
  delete from poll_votes where poll_id = p and user_id = auth.uid();
end $$;

-- Polls with counts (open + secret together) and the caller's own vote.
create function list_polls(max int default 20)
returns table (id uuid, question text, details text, closes_at timestamptz, created_at timestamptz, closed boolean,
               agree int, disagree int, neutral int, other int, total int, open_votes int,
               my_choice text, my_comment text, my_public boolean)
language sql stable security definer set search_path = public as $$
  select z.id, z.question, z.details, z.closes_at, z.created_at, now() >= z.closes_at,
         count(*) filter (where v.choice = 'agree')::int,
         count(*) filter (where v.choice = 'disagree')::int,
         count(*) filter (where v.choice = 'neutral')::int,
         count(*) filter (where v.choice = 'other')::int,
         count(v.user_id)::int,
         count(*) filter (where v.is_public)::int,
         max(v.choice)  filter (where v.user_id = auth.uid()),
         max(v.comment) filter (where v.user_id = auth.uid()),
         bool_or(v.is_public) filter (where v.user_id = auth.uid())
  from polls z left join poll_votes v on v.poll_id = z.id
  where is_verified()
  group by z.id
  order by (now() >= z.closes_at), z.created_at desc
  limit least(max, 100);
$$;

-- OPEN votes only, with the voter's name. Secret votes never appear here.
create function poll_open_votes(p uuid)
returns table (profile_id uuid, full_name text, avatar text, choice text, comment text, voted_at timestamptz)
language sql stable security definer set search_path = public as $$
  select pr.id, pr.full_name, pr.avatar, v.choice, v.comment, v.updated_at
  from poll_votes v join profiles pr on pr.user_id = v.user_id and pr.status = 'verified'
  where v.poll_id = p and v.is_public and is_verified()
  order by v.updated_at desc limit 500;
$$;

-- Tell members about a new poll.
create function polls_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, kind, actor_id, detail)
  select p.user_id, 'poll', new.created_by, left(new.question, 200)
  from profiles p
  where p.status = 'verified' and p.user_id is not null and p.user_id is distinct from new.created_by;
  return null;
end $$;
create trigger polls_notify after insert on polls for each row execute function polls_notify();

-- Super admins: wipe every poll, vote and poll notification. Logged in the audit trail.
create function clear_poll_data() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_super_admin() then raise exception 'Only super admins can clear poll data'; end if;
  select count(*) into n from polls;
  delete from poll_votes where true;
  delete from polls where true;
  delete from notifications where kind = 'poll';
  perform audit('polls_cleared', null, n || ' polls deleted');
  return n;
end $$;

revoke all on function polls_notify() from public, anon, authenticated;
revoke all on function cast_poll_vote(uuid, text, text, boolean), withdraw_poll_vote(uuid), list_polls(int),
  poll_open_votes(uuid), clear_poll_data() from public, anon;
grant execute on function cast_poll_vote(uuid, text, text, boolean), withdraw_poll_vote(uuid), list_polls(int),
  poll_open_votes(uuid), clear_poll_data() to authenticated;

-- ════════ 0013_suspended_no_reapply.sql ════════
-- A suspended member must not be able to get back in by applying again (and being endorsed).
-- Only a moderator can lift a suspension (Admin → Members → Reinstate).
create function join_requests_block_suspended() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from profiles where user_id = new.user_id and status = 'suspended') then
    raise exception 'This account is suspended. Please contact the moderators.';
  end if;
  return new;
end $$;
create trigger join_requests_block_suspended before insert on join_requests
  for each row execute function join_requests_block_suspended();
revoke all on function join_requests_block_suspended() from public, anon, authenticated;

-- Belt and braces: approving an old application never lifts a suspension either.
create or replace function approve_request_internal(req uuid, note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare r join_requests; pid uuid;
begin
  select * into r from join_requests where id = req and status = 'pending' for update;
  if not found then return null; end if;
  if exists (select 1 from profiles where user_id = r.user_id and status = 'suspended') then
    raise exception 'This account is suspended. Reinstate it from Admin → Members instead.';
  end if;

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

-- ════════ 0014_discreet_suspensions.sql ════════
-- RGCB ReConnect — discreet suspensions.
--   * A moderator suspends a member for a period (with a reason) or removes them permanently.
--   * Discreet: the reason and dates live in their own table, readable only by that member and moderators.
--     Other members see nothing: no badge and no notice. The profile and everything the member posted simply
--     stop showing (hidden, never deleted) until they are reinstated.
--   * Timed suspensions lift automatically when they end. Moderators can reinstate anyone at any time,
--     including after a permanent removal.

create table member_suspensions (
  user_id     uuid primary key references auth.users on delete cascade,
  profile_id  uuid not null references profiles on delete cascade,
  reason      text not null check (length(btrim(reason)) between 3 and 500),
  until       timestamptz,                       -- null = permanent removal
  suspended_by uuid references auth.users on delete set null,
  created_at  timestamptz not null default now()
);
alter table member_suspensions enable row level security;
grant select on member_suspensions to authenticated;
create policy suspensions_read on member_suspensions for select using (user_id = auth.uid() or is_admin());
-- No write policies: only the functions below change it.

-- Suspend (days = null → permanent removal).
create function admin_suspend_member(pid uuid, reason text, days int default null) returns void
language plpgsql security definer set search_path = public as $$
declare p profiles; ends timestamptz;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  reason := btrim(coalesce(reason, ''));
  if length(reason) < 3 then raise exception 'Give a reason (the member will see it)'; end if;
  if days is not null and (days < 1 or days > 3650) then raise exception 'Choose a valid period'; end if;
  select * into p from profiles where id = pid for update;
  if not found or p.user_id is null then raise exception 'Member not found'; end if;
  if p.user_id = auth.uid() then raise exception 'You cannot suspend yourself'; end if;
  if exists (select 1 from admins where user_id = p.user_id) then
    raise exception 'Remove their admin role first (super admins only)';
  end if;
  ends := case when days is null then null else now() + make_interval(days => days) end;
  update profiles set status = 'suspended' where id = pid;
  insert into member_suspensions (user_id, profile_id, reason, until, suspended_by)
  values (p.user_id, pid, left(reason, 500), ends, auth.uid())
  on conflict (user_id) do update set reason = excluded.reason, until = excluded.until,
    suspended_by = excluded.suspended_by, created_at = now();
  perform audit(case when days is null then 'member_removed' else 'member_suspended' end, p.user_id,
                coalesce(days || ' days: ', 'permanent: ') || reason);
end $$;

-- Reinstating (by a moderator) also clears the suspension record.
create or replace function admin_set_member_status(pid uuid, new_status member_status, reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare p profiles;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if new_status = 'suspended' then
    perform admin_suspend_member(pid, coalesce(reason, 'Suspended by a moderator'), null);
    return;
  end if;
  if new_status <> 'verified' then raise exception 'Status must be verified or suspended'; end if;
  select * into p from profiles where id = pid for update;
  if not found or p.user_id is null then raise exception 'Member not found'; end if;
  update profiles set status = 'verified' where id = pid;
  delete from member_suspensions where user_id = p.user_id;
  perform audit('member_reinstated', p.user_id, reason);
end $$;

-- Lift suspensions whose time is up. Called by the daily job, and by the member themself on their next visit.
create function lift_expired_suspensions() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  -- service role (daily job): auth.uid() is null. A member may only lift their own, and only once it has ended.
  with gone as (
    delete from member_suspensions s
     where s.until is not null and s.until <= now()
       and (auth.uid() is null or is_admin() or s.user_id = auth.uid())
    returning s.profile_id
  )
  update profiles set status = 'verified' where id in (select profile_id from gone) and status = 'suspended';
  get diagnostics n = row_count;
  return n;
end $$;

-- ───────── discretion: hide a suspended member's content from everyone else ─────────
create function author_visible(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select uid = auth.uid() or is_admin()
      or not exists (select 1 from profiles where user_id = uid and status = 'suspended');
$$;

drop policy posts_read on posts;
create policy posts_read on posts for select using (is_verified() and author_visible(author_id));
drop policy comments_read on comments;
create policy comments_read on comments for select using (is_verified() and author_visible(author_id));
drop policy opp_read on opportunities;
create policy opp_read on opportunities for select using (is_verified() and author_visible(author_id));
drop policy events_read on events;
create policy events_read on events for select using (is_verified() and author_visible(author_id));
drop policy trips_read on trips;
create policy trips_read on trips for select using (is_verified() and author_visible(author_id));

revoke all on function admin_suspend_member(uuid, text, int), lift_expired_suspensions(), author_visible(uuid) from public, anon;
grant execute on function admin_suspend_member(uuid, text, int), lift_expired_suspensions(), author_visible(uuid) to authenticated;

-- ════════ 0015_student_and_guide.sql ════════
-- RGCB ReConnect — one person can be both a former student AND a guide/PI.
--   e.g. did a PhD at RGCB under Dr X (profile.scientist_id = X: they belong to X's lab family),
--   and later became an RGCB scientist guiding students (scientists.profile_id = them: their own lab).
--
-- "Guide" no longer depends on the RGCB position (program) alone: a verified member is a guide if they
-- are faculty OR are linked to an entry in the scientist list. Because guides can approve their own
-- students, the link is always verified by a moderator: members ask for it (guide_claims), moderators approve.

create function is_guide_profile(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = pid and p.status = 'verified'
                 and (p.program = 'faculty' or exists (select 1 from scientists s where s.profile_id = p.id)));
$$;

create or replace function is_faculty() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(is_guide_profile(my_profile_id()), false);
$$;

-- Any verified member may be linked to a scientist entry (not only those whose position is "Faculty").
create or replace function scientists_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'DELETE' then
    new.full_name := btrim(regexp_replace(new.full_name, '\s+', ' ', 'g'));
    if new.profile_id is not null and not exists (
         select 1 from profiles where id = new.profile_id and status = 'verified') then
      raise exception 'Only a verified member can be linked to a scientist';
    end if;
  end if;
  if auth.uid() is not null and coalesce(current_setting('rc.bulk', true), '') <> '1' then
    perform audit('scientist_' || lower(tg_op) || 'd', null,
                  case when tg_op = 'DELETE' then old.full_name else new.full_name end);
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- An applicant who picks a scientist gets that scientist's linked account as supervisor, whatever its position.
create or replace function join_requests_link_scientist() returns trigger
language plpgsql security definer set search_path = public as $$
declare s scientists;
begin
  if new.scientist_id is null then return new; end if;
  select * into s from scientists where id = new.scientist_id;
  if not found then new.scientist_id := null; return new; end if;
  new.pi_name := s.full_name;
  if new.program = 'faculty' then
    new.supervisor_id := null;   -- their own lab; moderators see which scientist they claim to be
  else
    new.supervisor_id := (select p.id from profiles p where p.id = s.profile_id and p.status = 'verified');
  end if;
  return new;
end $$;

create or replace function endorsements_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare r join_requests; sup text;
begin
  select * into r from join_requests where id = new.request_id and status = 'pending';
  if not found or r.program = 'faculty' then return null; end if;  -- faculty: moderators only

  select p.full_name into sup from profiles p
   where p.id = r.supervisor_id and p.user_id = new.endorser_id and is_guide_profile(p.id);
  if sup is not null then
    perform approve_request_internal(r.id, 'Approved by supervisor ' || sup);
  elsif (select count(*) from endorsements where request_id = r.id) >= endorsement_threshold() then
    perform approve_request_internal(r.id,
      'Approved by ' || endorsement_threshold() || ' member endorsements');
  end if;
  return null;
end $$;

create or replace function endorse_as_supervisor(req uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me profiles; r join_requests;
begin
  select * into me from profiles where user_id = auth.uid() and status = 'verified';
  if not found or not is_guide_profile(me.id) then raise exception 'Only verified guides can do this'; end if;
  select * into r from join_requests where id = req and status = 'pending' for update;
  if not found then raise exception 'Application not found or already decided'; end if;
  if r.program = 'faculty' then raise exception 'Faculty applications are approved by moderators'; end if;
  if r.supervisor_id is not null and r.supervisor_id <> me.id then
    raise exception 'This applicant named a different supervisor';
  end if;
  update join_requests set supervisor_id = me.id,
         pi_name = coalesce(pi_name, (select full_name from scientists where profile_id = me.id), me.full_name)
   where id = req;
  insert into endorsements (request_id, endorser_id) values (req, auth.uid())
    on conflict do nothing;
  perform approve_request_internal(req, 'Approved by supervisor ' || me.full_name)
    from join_requests where id = req and status = 'pending';
end $$;

create or replace function faculty_directory()
returns table (id uuid, full_name text, division text)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.division from profiles p
  where auth.uid() is not null and is_guide_profile(p.id)
  order by p.full_name;
$$;

-- ───────── asking to be recognised as a guide ─────────
create table guide_claims (
  profile_id   uuid primary key references profiles on delete cascade,
  user_id      uuid not null references auth.users on delete cascade,
  scientist_id uuid references scientists on delete cascade,   -- an existing entry in the list…
  new_name     text check (length(btrim(new_name)) between 3 and 120), -- …or a name to add
  note         text check (length(note) <= 500),
  status       text not null default 'pending' check (status in ('pending', 'declined')),
  reviewer_note text check (length(reviewer_note) <= 300),
  created_at   timestamptz not null default now(),
  check ((scientist_id is null) <> (new_name is null))
);
alter table guide_claims enable row level security;
grant select on guide_claims to authenticated;
create policy guide_claims_read on guide_claims for select using (user_id = auth.uid() or is_admin());

create function claim_guide(sid uuid, name text, note text) returns void
language plpgsql security definer set search_path = public as $$
declare me profiles;
begin
  select * into me from profiles where user_id = auth.uid() and status = 'verified';
  if not found then raise exception 'Members only'; end if;
  if exists (select 1 from scientists where profile_id = me.id) then raise exception 'You are already linked as a guide'; end if;
  name := nullif(btrim(name), '');
  if sid is null and (name is null or length(name) < 3) then raise exception 'Pick your name in the scientist list, or type it'; end if;
  if sid is not null then
    if not exists (select 1 from scientists where id = sid) then raise exception 'Scientist not found'; end if;
    if exists (select 1 from scientists where id = sid and profile_id is not null) then
      raise exception 'That scientist is already linked to another account. Please contact the moderators.';
    end if;
    if sid = me.scientist_id then raise exception 'That is your own supervisor. Pick your own name.'; end if;
    name := null;
  end if;
  insert into guide_claims (profile_id, user_id, scientist_id, new_name, note)
  values (me.id, auth.uid(), sid, name, nullif(btrim(left(note, 500)), ''))
  on conflict (profile_id) do update set scientist_id = excluded.scientist_id, new_name = excluded.new_name,
    note = excluded.note, status = 'pending', reviewer_note = null, created_at = now();
end $$;

create function withdraw_guide_claim() returns void
language sql security definer set search_path = public as $$
  delete from guide_claims where user_id = auth.uid();
$$;

create function review_guide_claim(pid uuid, approve boolean, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare c guide_claims; sid uuid; p profiles;
begin
  if not is_admin() then raise exception 'Moderators only'; end if;
  select * into c from guide_claims where profile_id = pid and status = 'pending' for update;
  if not found then raise exception 'Request not found or already reviewed'; end if;
  select * into p from profiles where id = pid;
  if not approve then
    update guide_claims set status = 'declined', reviewer_note = left(note, 300) where profile_id = pid;
    perform audit('guide_declined', p.user_id, note);
    return;
  end if;
  if p.status <> 'verified' then raise exception 'They are not an active member'; end if;
  sid := c.scientist_id;
  if sid is null then
    select id into sid from scientists where lower(btrim(full_name)) = lower(btrim(c.new_name));
    if sid is null then
      insert into scientists (full_name, is_current) values (c.new_name, true) returning id into sid;
    end if;
  end if;
  if exists (select 1 from scientists where id = sid and profile_id is not null and profile_id <> pid) then
    raise exception 'That scientist is already linked to another account';
  end if;
  update scientists set profile_id = pid where id = sid;
  delete from guide_claims where profile_id = pid;
  perform audit('guide_approved', p.user_id, (select full_name from scientists where id = sid));
end $$;

-- Moderators can also unlink a guide (Admin → Scientists: clear the linked account).

-- ───────── applying to join as student + guide ─────────
alter table join_requests add column also_guide_scientist_id uuid references scientists on delete set null,
                          add column also_guide_name text check (length(btrim(also_guide_name)) between 3 and 120);

-- When such an application is approved, the guide part becomes a claim for moderators to verify.
create function join_requests_guide_claim() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' and new.profile_id is not null
     and (new.also_guide_scientist_id is not null or new.also_guide_name is not null)
     and not exists (select 1 from scientists where profile_id = new.profile_id) then
    insert into guide_claims (profile_id, user_id, scientist_id, new_name, note)
    values (new.profile_id, new.user_id, new.also_guide_scientist_id,
            case when new.also_guide_scientist_id is null then new.also_guide_name end, 'Stated when applying to join')
    on conflict (profile_id) do nothing;
  end if;
  return null;
end $$;
create trigger join_requests_guide_claim after update on join_requests
  for each row execute function join_requests_guide_claim();

-- Badge: lab head for every guide.
create or replace function member_badges(pid uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select case when not is_verified() then '{}'::text[] else array_remove(array[
    case when (select count(*) from profiles x where x.status = 'verified'
               and (x.created_at, x.id) <= (p.created_at, p.id)) <= 100 then 'founding' end,
    case when (select count(*) from endorsements e join join_requests r on r.id = e.request_id
               where e.endorser_id = p.user_id and r.status = 'approved') >= 5 then 'connector' end,
    case when p.can_refer then 'referrer' end,
    case when p.mentor_applications or cardinality(p.mentor_relocation) > 0 then 'mentor' end,
    case when is_guide_profile(p.id) then 'lab_head' end,
    case when (select count(*) from trips t where t.author_id = p.user_id) >= 3 then 'globetrotter' end,
    case when (select count(*) from event_rsvps v join events e on e.id = v.event_id
               where v.user_id = p.user_id and v.status = 'going' and e.starts_at < now()) >= 3 then 'regular' end,
    case when (select count(*) from quiz_answers a join quizzes q on q.id = a.quiz_id
               where a.user_id = p.user_id and q.closes_at < now() and a.choice = q.answer) >= 10 then 'quiz_whiz' end,
    case when exists (select 1 from spotlights s where s.profile_id = p.id) then 'spotlight' end
  ], null) end
  from profiles p where p.id = pid and p.status = 'verified';
$$;

revoke all on function join_requests_guide_claim() from public, anon, authenticated;
revoke all on function is_guide_profile(uuid), claim_guide(uuid, text, text), withdraw_guide_claim(),
  review_guide_claim(uuid, boolean, text) from public, anon;
grant execute on function is_guide_profile(uuid), claim_guide(uuid, text, text), withdraw_guide_claim(),
  review_guide_claim(uuid, boolean, text) to authenticated;

-- ════════ 0016_contact_list.sql ════════
-- RGCB ReConnect — contact list for super admins (e.g. to build a mailing / WhatsApp list).
-- One function both checks the caller is a super admin and records the export in the audit log,
-- so the list can't be pulled without leaving a trace. Suspended members are never included.
create function contact_list(fmt text default 'csv')
returns table (full_name text, program program_type, batch_year int, end_year int, pi_name text,
               current_position text, current_org text, city text, country text,
               email text, phone text, whatsapp text, email_public boolean, joined timestamptz)
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_super_admin() then raise exception 'Only super admins can download the contact list'; end if;
  select count(*) into n from profiles where status = 'verified' and user_id is not null;
  perform audit('contacts_exported', null, n || ' members (' || left(coalesce(fmt, 'csv'), 20) || ')');
  return query
    select p.full_name, p.program, p.batch_year, p.end_year, p.pi_name, p.current_position, p.current_org,
           p.city, p.country, c.email, c.phone, c.whatsapp, coalesce(c.show_email, false), p.created_at
    from profiles p left join profile_contacts c on c.profile_id = p.id
    where p.status = 'verified' and p.user_id is not null
    order by p.batch_year nulls last, p.full_name;
end $$;
revoke all on function contact_list(text) from public, anon;
grant execute on function contact_list(text) to authenticated;

-- ════════ 0017_roles_units_journeys.sql ════════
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

commit;
