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
