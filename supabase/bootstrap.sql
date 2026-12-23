-- Run once in the project's SQL editor after inviting the first administrator in Auth.
-- Replace both placeholder values. This is deliberately separate from migrations and demo data.
do $bootstrap$
declare
  admin_email text := 'REPLACE_WITH_STAFF_EMAIL';
  admin_name text := 'REPLACE_WITH_STAFF_NAME';
  admin_id uuid;
  workspace uuid;
begin
  lock table byteloop.workspaces in exclusive mode;
  if exists (select from byteloop.workspaces) then
    raise exception 'A workspace already exists. Use Team to add staff.';
  end if;
  if admin_name is null or admin_name like 'REPLACE_WITH_%' then
    raise exception 'Enter the administrator name first.';
  end if;
  select id into strict admin_id from auth.users where lower(email) = lower(btrim(admin_email));
  insert into byteloop.workspaces (name) values ('ByteLoop') returning id into workspace;
  insert into byteloop.staff (workspace_id, id, name, role) values (workspace, admin_id, btrim(admin_name), 'Admin');
exception when no_data_found then
  raise exception 'Invite the administrator in Supabase Auth first and check the email address.';
end
$bootstrap$;
