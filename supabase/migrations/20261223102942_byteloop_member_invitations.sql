-- The invite-member function calls the staff RPC with the caller's bearer token.
-- Only a current workspace Admin can receive BL404 and start an Auth invitation.
create or replace function byteloop.save_person(actor byteloop.staff, change jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  target uuid;
  existing byteloop.staff;
  new_role text := change->>'role';
  enabled boolean := (change->>'active')::boolean;
  address text := lower(btrim(change->>'email'));
begin
  if actor.role is distinct from 'Admin' or actor.active is not true then
    raise insufficient_privilege;
  end if;
  if (change->>'version')::integer = 0 then
    if coalesce(address,'') = '' then
      raise exception 'Enter a work email.' using errcode = 'BL001';
    end if;
    begin
      select u.id into strict target from auth.users u where lower(u.email) = address;
    exception
      when no_data_found then
        raise exception 'Invite this email from Team before adding the member.' using errcode = 'BL404';
      when too_many_rows then
        raise exception 'More than one sign-in account uses this address. Check Supabase Auth.' using errcode = 'BL001';
    end;
    if change ? 'invitedId' and target::text is distinct from change->>'invitedId' then
      raise exception 'The invited account changed. Check Supabase Auth before trying again.' using errcode = 'BL001';
    end if;
    select * into existing from byteloop.staff where id = target;
    if found then
      if existing.workspace_id <> actor.workspace_id then
        raise exception 'This email cannot be added to this workspace. Use another work email.' using errcode = 'BL001';
      elsif existing.active then
        raise exception 'This person is already on your team. Open their member details to make changes.' using errcode = 'BL001';
      else
        raise exception 'This member is inactive. Open their member details in Team and select Active member.' using errcode = 'BL001';
      end if;
    end if;
    insert into byteloop.staff (workspace_id,id,name,role)
    values (actor.workspace_id,target,btrim(change->>'name'),new_role)
    on conflict (id) do nothing;
    if not found then raise exception 'Member changed' using errcode = 'BL409'; end if;
  else
    target := (change->>'id')::uuid;
    if target = actor.id and (new_role is distinct from 'Admin' or enabled is not true) then
      raise insufficient_privilege;
    end if;
    update byteloop.staff set name = btrim(change->>'name'), role = new_role, active = enabled
      where workspace_id = actor.workspace_id and id = target and version = (change->>'version')::integer;
    if not found then raise exception 'Member changed' using errcode = 'BL409'; end if;
  end if;
end
$$;

revoke all on function byteloop.save_person(byteloop.staff,jsonb) from public, anon, authenticated, service_role;
