-- RGCB ReConnect — security hardening
--
-- The anon key is public, so anyone can call the database API directly and skip the
-- app's own checks. Everything below is enforced in Postgres, not just in the app.
-- Constraints are NOT VALID so this applies cleanly to a database that already has rows;
-- they are still enforced on every new insert/update.

-- 1. Applications: the email is ALWAYS the signed-in account's verified email (no spoofing
--    someone else's address), and applicants can't attach themselves to an existing
--    roster/profile record (no takeover of someone else's listing).
create function join_requests_before_insert() returns trigger
language plpgsql security definer set search_path = public, auth as $$
begin
  -- auth.uid() is null only for the service role / SQL editor (trusted). NB: inside a
  -- SECURITY DEFINER function current_user is the owner, so it can't be used here.
  if auth.uid() is not null then
    new.user_id := auth.uid();
    new.email := (select u.email from auth.users u where u.id = auth.uid());
    new.profile_id := null;
    new.status := 'pending';
    new.reviewer_note := null; new.reviewed_by := null; new.reviewed_at := null;
    new.created_at := now();
  end if;
  return new;
end $$;
create trigger join_requests_bi before insert on join_requests
  for each row execute function join_requests_before_insert();

drop function if exists search_roster(text);  -- roster claiming is no longer part of the flow

-- 2. Profiles: owners can't change identity/bookkeeping columns either.
create or replace function profiles_guard() returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') and not is_admin() then
    if new.id is distinct from old.id
       or new.status is distinct from old.status
       or new.user_id is distinct from old.user_id
       or new.is_seeded is distinct from old.is_seeded
       or new.program is distinct from old.program
       or new.created_at is distinct from old.created_at then
      raise exception 'Only moderators can change membership status or role';
    end if;
  end if;
  return new;
end $$;

-- 3. Links must be plain http(s) URLs (blocks javascript:, data: etc.).
create function is_web_url(s text) returns boolean language sql immutable as $$
  select s is null or (length(s) <= 300 and s ~* '^https?://[^\s<>"]+$');
$$;
alter table profiles      add constraint profiles_linkedin_url check (is_web_url(linkedin_url)) not valid;
alter table profiles      add constraint profiles_website_url  check (is_web_url(website_url)) not valid;
alter table opportunities add constraint opportunities_apply_url check (is_web_url(apply_url)) not valid;

-- 4. Size limits on every free-text field (stops storage abuse and giant payloads).
alter table profiles add constraint profiles_lengths check (
      length(pi_name) <= 120 and length(division) <= 120 and length(thesis_title) <= 300
  and length(current_position) <= 150 and length(current_org) <= 150
  and length(city) <= 80 and length(country) <= 80
  and cardinality(keywords) <= 20 and length(array_to_string(keywords, ',')) <= 1000
  and cardinality(mentor_relocation) <= 20 and length(array_to_string(mentor_relocation, ',')) <= 500
) not valid;
alter table join_requests add constraint join_requests_lengths check (
      length(full_name) between 2 and 120 and length(pi_name) <= 120 and length(division) <= 120
) not valid;
alter table opportunities add constraint opportunities_lengths check (
      length(organization) <= 150 and length(location) <= 120 and length(country) <= 80
) not valid;
alter table profile_contacts add constraint profile_contacts_lengths check (
      length(email) <= 254 and length(phone) <= 30
) not valid;
-- No line breaks in email subjects (header-injection hygiene for the relay).
alter table contact_requests add constraint contact_subject_one_line check (subject !~ '[\r\n]') not valid;
alter table join_requests add constraint join_requests_year_order
  check (end_year is null or batch_year is null or end_year >= batch_year) not valid;

-- 5. Rate limits, enforced in the database so the API can't be used to flood.
create function enforce_rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int := tg_argv[1]::int; col text := tg_argv[0]; n int;
begin
  if auth.uid() is null then return new; end if;  -- service role / SQL editor
  execute format('select count(*) from %I where %I = $1 and created_at > now() - interval ''24 hours''',
                 tg_table_name, col)
    into n using auth.uid();
  if n >= lim then
    raise exception 'Daily limit reached. Please try again tomorrow.' using errcode = 'P0429';
  end if;
  return new;
end $$;
create trigger rl_contact     before insert on contact_requests for each row execute function enforce_rate_limit('from_user', '10');
create trigger rl_opportunity before insert on opportunities    for each row execute function enforce_rate_limit('author_id', '10');
create trigger rl_join        before insert on join_requests    for each row execute function enforce_rate_limit('user_id', '5');
create trigger rl_endorse     before insert on endorsements     for each row execute function enforce_rate_limit('endorser_id', '50');

-- 6. Lock down helper functions that nobody needs to call directly.
revoke all on function enforce_rate_limit(), join_requests_before_insert(),
  endorsements_after_insert(), profiles_before_write(), profiles_guard() from public, anon, authenticated;
