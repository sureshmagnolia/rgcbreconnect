-- RGCB ReConnect — contact list for super admins (e.g. to build a mailing / WhatsApp list).
-- One function both checks the caller is a super admin and records the export in the audit log,
-- so the list can't be pulled without leaving a trace. Suspended members are never included.
create function contact_list(fmt text default 'csv')
returns table (full_name text, program program_type, batch_year int, end_year int, pi_name text,
               current_position text, current_org text, city text, country text,
               email text, phone text, whatsapp text, email_public boolean, joined timestamptz)
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_super_admin() then raise exception 'Only super admins can download the contact list'; end if;
  select count(*) into n from profiles where status = 'verified' and user_id is not null;
  perform audit('contacts_exported', null, n || ' members (' || left(coalesce(fmt, 'csv'), 20) || ')');
  return query
    select p.full_name, p.program, p.batch_year, p.end_year, p.pi_name, p.current_position, p.current_org,
           p.city, p.country, c.email, c.phone, c.whatsapp, coalesce(c.show_email, false), p.created_at
    from profiles p left join profile_contacts c on c.profile_id = p.id
    where p.status = 'verified' and p.user_id is not null
    order by p.batch_year nulls last, p.full_name;
end $$;
revoke all on function contact_list(text) from public, anon;
grant execute on function contact_list(text) to authenticated;
