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
