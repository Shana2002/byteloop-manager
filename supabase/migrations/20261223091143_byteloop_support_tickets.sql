-- Each ByteLoop-built application holds a separate server key. Store only its digest.
create table byteloop.support_apps (
  id uuid primary key,
  workspace_id uuid not null references byteloop.workspaces,
  name text not null check (length(btrim(name)) between 1 and 80),
  owner uuid not null,
  enabled boolean not null default true,
  key_hash text not null unique check (key_hash ~ '^[a-f0-9]{64}$'),
  version integer not null default 1,
  unique (workspace_id,id),
  foreign key (workspace_id,owner) references byteloop.staff(workspace_id,id)
);
create index support_apps_owner on byteloop.support_apps(workspace_id,owner);

-- Keep the original app identity, authenticated requester and delivery ID with the ticket.
create table byteloop.app_tickets (
  workspace_id uuid not null,
  app_id uuid not null,
  app_name text not null,
  external_id text not null check (external_id ~ '^[a-zA-Z0-9_.:-]{1,100}$'),
  record_id text not null,
  requester_id text not null check (length(requester_id) between 1 and 128),
  email text not null check (length(email) between 3 and 254),
  received_at timestamptz not null,
  payload_hash bytea not null,
  primary key (app_id,external_id),
  unique (workspace_id,record_id),
  foreign key (workspace_id,app_id) references byteloop.support_apps(workspace_id,id),
  foreign key (workspace_id,record_id) references byteloop.records(workspace_id,id)
);
create index app_tickets_rate on byteloop.app_tickets(app_id,received_at desc);
create index app_tickets_app on byteloop.app_tickets(workspace_id,app_id);
alter table byteloop.support_apps enable row level security;
alter table byteloop.app_tickets enable row level security;
revoke all on byteloop.support_apps,byteloop.app_tickets from public,anon,authenticated,service_role;

create function byteloop.save_support_app(change jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor byteloop.staff;
  app uuid := (change->>'id')::uuid;
  assigned uuid := (change->>'owner')::uuid;
  enabled_now boolean := (change->>'enabled')::boolean;
  previous byteloop.support_apps;
  saved byteloop.support_apps;
begin
  perform from byteloop.workspaces where id=(byteloop.me()).workspace_id for update;
  actor := byteloop.me();
  if actor.role is distinct from 'Admin' then raise insufficient_privilege; end if;
  select * into previous from byteloop.support_apps
    where id=app and workspace_id=actor.workspace_id for update;
  if (change->>'version')::integer is distinct from coalesce(previous.version,0) then
    raise exception 'Application changed' using errcode='BL409';
  end if;
  if enabled_now or previous.owner is distinct from assigned then
    perform byteloop.check_owner(actor.workspace_id,'ticket',assigned);
  end if;
  if previous.id is null then
    insert into byteloop.support_apps (workspace_id,id,name,owner,enabled,key_hash)
      values (actor.workspace_id,app,btrim(change->>'name'),assigned,enabled_now,change->>'keyHash')
      returning * into saved;
  else
    update byteloop.support_apps set name=btrim(change->>'name'),owner=assigned,enabled=enabled_now,
      key_hash=coalesce(change->>'keyHash',previous.key_hash),version=previous.version+1
      where workspace_id=actor.workspace_id and id=app returning * into saved;
  end if;
  insert into byteloop.audit (workspace_id,actor,resource,previous,current_row)
    values (actor.workspace_id,actor.id,'support_apps',to_jsonb(previous)-'key_hash',
      (to_jsonb(saved)-'key_hash') || jsonb_build_object('key_changed',previous.key_hash is distinct from saved.key_hash));
end
$$;

-- Only the Edge Function calls this RPC. The app key identifies the integration.
create function byteloop.support_ticket(payload jsonb,key_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  app byteloop.support_apps;
  receipt byteloop.app_tickets;
  operation text := payload->>'operation';
  external_id_in text := payload->>'externalId';
  fingerprint bytea;
  ticket_id text;
  arrival timestamptz;
  outcome text;
  state text;
begin
  -- Match the lock order of staff edits. Recheck the key after waiting for any rotation.
  perform from byteloop.workspaces w join byteloop.support_apps a on a.workspace_id=w.id
    where a.enabled and a.key_hash=$2 for key share of w;
  if not found then return jsonb_build_object('status','unauthorized'); end if;
  if operation='create' then
    select * into app from byteloop.support_apps a where a.enabled and a.key_hash=$2 for update;
  else
    select * into app from byteloop.support_apps a where a.enabled and a.key_hash=$2 for share;
  end if;
  if app.id is null then return jsonb_build_object('status','unauthorized'); end if;

  if operation='read' then
    select * into receipt from byteloop.app_tickets t where t.workspace_id=app.workspace_id
      and t.app_id=app.id and t.record_id=payload->>'id' and t.requester_id=payload->>'requesterId';
    if not found then return jsonb_build_object('status','missing'); end if;
    outcome := 'found';
  elsif operation='create' then
    fingerprint := sha256(convert_to(payload::text,'UTF8'));
    select * into receipt from byteloop.app_tickets t where t.app_id=app.id and t.external_id=external_id_in;
    if found then
      if receipt.payload_hash<>fingerprint then return jsonb_build_object('status','conflict'); end if;
      outcome := 'duplicate';
    else
      arrival := clock_timestamp();
      if (select count(*) from byteloop.app_tickets t
          where t.app_id=app.id and t.received_at>arrival-interval '1 minute')>=30 then
        return jsonb_build_object('status','limited');
      end if;
      perform from byteloop.staff s where s.workspace_id=app.workspace_id and s.id=app.owner
        and s.active and s.role in ('Admin','Manager','Support') for share;
      if not found then return jsonb_build_object('status','unavailable'); end if;
      ticket_id := replace(gen_random_uuid()::text,'-','');
      insert into byteloop.records (workspace_id,id,kind,title,client,owner,status,due_date,detail,description,created_at)
        values (app.workspace_id,ticket_id,'ticket',payload->>'subject',payload#>>'{requester,name}',app.owner,'Open',
          (arrival at time zone 'UTC')::date,payload->>'priority',payload->>'body',arrival);
      insert into byteloop.app_tickets (workspace_id,app_id,app_name,external_id,record_id,requester_id,email,
        received_at,payload_hash)
        values (app.workspace_id,app.id,app.name,external_id_in,ticket_id,payload#>>'{requester,id}',
          payload#>>'{requester,email}',arrival,fingerprint) returning * into receipt;
      outcome := 'created';
    end if;
  else
    return jsonb_build_object('status','missing');
  end if;
  -- Never expose the workspace snapshot, notes, contact data or staff identity to the app.
  select r.status into strict state from byteloop.records r where r.workspace_id=app.workspace_id
    and r.id=receipt.record_id and r.kind='ticket';
  return jsonb_build_object('status',outcome,'id',receipt.record_id,'state',state,'receivedAt',receipt.received_at);
end
$$;
create function public.byteloop_support_ticket(payload jsonb,key_hash text) returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select byteloop.support_ticket(payload,key_hash)
$$;
revoke all on function public.byteloop_support_ticket(jsonb,text),byteloop.support_ticket(jsonb,text)
  from public,anon,authenticated;
grant execute on function public.byteloop_support_ticket(jsonb,text),byteloop.support_ticket(jsonb,text) to service_role;

create function byteloop.preserve_app_ticket() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.kind='ticket' and (old.title,old.client,old.description) is distinct from (new.title,new.client,new.description)
    and exists(select from byteloop.app_tickets where workspace_id=old.workspace_id and record_id=old.id)
  then raise exception 'The original support request cannot be edited.' using errcode='BL001'; end if;
  return new;
end
$$;
create trigger preserve_app_ticket before update on byteloop.records
  for each row execute function byteloop.preserve_app_ticket();

create function byteloop.support_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor byteloop.staff := byteloop.me();
  apps jsonb := '[]';
  tickets jsonb := '{}';
begin
  if actor.role='Admin' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',a.id,'name',a.name,'owner',a.owner,'enabled',a.enabled,'version',a.version
    ) order by a.name,a.id),'[]') into apps
    from byteloop.support_apps a where a.workspace_id=actor.workspace_id;
  end if;
  if actor.role in ('Admin','Manager','Support') then
    select coalesce(jsonb_object_agg(t.record_id,jsonb_build_object(
      'appId',t.app_id,'appName',t.app_name,'externalId',t.external_id,'requesterId',t.requester_id,
      'email',t.email,'receivedAt',t.received_at
    )),'{}') into tickets
    from byteloop.app_tickets t join byteloop.records r on r.workspace_id=t.workspace_id and r.id=t.record_id
    where t.workspace_id=actor.workspace_id and r.kind='ticket' and byteloop.can_read(r.workspace_id,r.kind,r.owner,r.id);
  end if;
  return jsonb_build_object('supportApps',apps,'appTickets',tickets);
end
$$;
revoke all on function byteloop.save_support_app(jsonb),byteloop.support_snapshot(),byteloop.preserve_app_ticket()
  from public,anon,authenticated;
grant execute on function byteloop.save_support_app(jsonb),byteloop.support_snapshot() to authenticated;

create or replace function public.byteloop_workspace() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select byteloop.byteloop_workspace() || byteloop.website_snapshot() || byteloop.support_snapshot() || jsonb_build_object('unread', coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',a.id, 'recipient',a.recipient, 'recordId',a.record_id, 'milestoneId',a.milestone_id
    )) order by a.created_at desc,a.id)
    from byteloop.assignment_alerts a
  ),'[]'::jsonb))
$$;

create or replace function public.byteloop_save(change jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
begin
  case change->>'type'
    when 'supportApp' then perform byteloop.save_support_app(change);
    when 'websiteSource' then perform byteloop.save_website_source(change);
    when 'readAssignments' then perform byteloop.read_assignments(change->'ids');
    else perform byteloop.apply_change(change);
  end case;
  return public.byteloop_workspace();
end
$$;
