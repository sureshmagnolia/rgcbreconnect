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
