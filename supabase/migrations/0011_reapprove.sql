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
