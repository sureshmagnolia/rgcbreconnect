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
