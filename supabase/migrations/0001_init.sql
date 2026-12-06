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
