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
