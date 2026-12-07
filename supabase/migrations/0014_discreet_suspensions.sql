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
