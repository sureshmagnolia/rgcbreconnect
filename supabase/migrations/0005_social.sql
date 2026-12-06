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
