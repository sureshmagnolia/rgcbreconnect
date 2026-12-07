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
