-- RGCB ReConnect — optional mobile / WhatsApp numbers on the join form.
-- Only the applicant and moderators can read join requests (RLS from 0001); endorsers never see them.
-- On approval the numbers move to the private profile_contacts row (hidden from members unless shared).

alter table join_requests
  add column phone text check (phone is null or phone ~ '^\+?[0-9][0-9 ()-]{6,19}$'),
  add column whatsapp text check (whatsapp is null or whatsapp ~ '^\+?[0-9][0-9 ()-]{6,19}$');

create function join_requests_copy_phone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' and new.profile_id is not null
     and (new.phone is not null or new.whatsapp is not null) then
    insert into profile_contacts (profile_id, phone, whatsapp) values (new.profile_id, new.phone, new.whatsapp)
    on conflict (profile_id) do update
      set phone = coalesce(profile_contacts.phone, excluded.phone),
          whatsapp = coalesce(profile_contacts.whatsapp, excluded.whatsapp);
  end if;
  return null;
end $$;
create trigger join_requests_copy_phone after update on join_requests
  for each row execute function join_requests_copy_phone();
revoke all on function join_requests_copy_phone() from public, anon, authenticated;
