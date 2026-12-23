-- Website sources route incoming submissions. Only the website server holds the issued key.
create table byteloop.website_sources (
  id uuid primary key,
  workspace_id uuid not null references byteloop.workspaces,
  name text not null check (length(btrim(name)) between 1 and 80),
  owner uuid not null,
  campaign_id text,
  enabled boolean not null default true,
  key_hash text not null check (key_hash ~ '^[a-f0-9]{64}$'),
  version integer not null default 1,
  unique (workspace_id, id),
  foreign key (workspace_id, owner) references byteloop.staff(workspace_id, id),
  foreign key (workspace_id, campaign_id) references byteloop.records(workspace_id, id)
);
create index website_sources_owner on byteloop.website_sources (workspace_id, owner);
create index website_sources_campaign on byteloop.website_sources (workspace_id, campaign_id);

-- Attribution is captured on receipt. Later routing changes only affect future submissions.
create table byteloop.enquiries (
  workspace_id uuid not null,
  source_id uuid not null,
  source_name text not null,
  submission_id text not null check (submission_id ~ '^[a-zA-Z0-9_.:-]{1,100}$'),
  record_id text not null,
  received_at timestamptz not null,
  campaign_id text,
  phone text check (length(phone) between 3 and 32),
  marketing_consent boolean not null,
  notice_version text not null check (length(btrim(notice_version)) between 1 and 80),
  payload_hash bytea not null,
  primary key (source_id, submission_id),
  unique (workspace_id, record_id),
  foreign key (workspace_id, record_id) references byteloop.records(workspace_id, id),
  foreign key (workspace_id, source_id) references byteloop.website_sources(workspace_id, id),
  foreign key (workspace_id, campaign_id) references byteloop.records(workspace_id, id)
);
create index enquiries_rate on byteloop.enquiries (source_id, received_at desc);
create index enquiries_source on byteloop.enquiries (workspace_id, source_id);
create index enquiries_campaign on byteloop.enquiries (workspace_id, campaign_id);

alter table byteloop.website_sources enable row level security;
alter table byteloop.enquiries enable row level security;
revoke all on byteloop.website_sources, byteloop.enquiries from public, anon, authenticated, service_role;

-- Only admins can change routing or rotate the source key. Hashes stay out of history and snapshots.
create function byteloop.save_website_source(change jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor byteloop.staff;
  source uuid := (change->>'id')::uuid;
  assigned uuid := (change->>'owner')::uuid;
  campaign text := change->>'campaignId';
  enabled_now boolean := (change->>'enabled')::boolean;
  previous byteloop.website_sources;
  saved byteloop.website_sources;
begin
  perform from byteloop.workspaces where id = (byteloop.me()).workspace_id for update;
  actor := byteloop.me();
  if actor.role is distinct from 'Admin' then raise insufficient_privilege; end if;
  select * into previous from byteloop.website_sources
    where id = source and workspace_id = actor.workspace_id for update;
  if (change->>'version')::integer is distinct from coalesce(previous.version,0) then
    raise exception 'Source changed' using errcode = 'BL409';
  end if;
  if enabled_now or previous.owner is distinct from assigned then
    perform byteloop.check_owner(actor.workspace_id,'lead',assigned);
  end if;
  if campaign is not null and not exists (
    select from byteloop.records where workspace_id = actor.workspace_id and id = campaign and kind = 'campaign'
  ) then raise exception 'Choose a campaign in this workspace.' using errcode = 'BL001'; end if;

  if previous.id is null then
    insert into byteloop.website_sources (workspace_id,id,name,owner,campaign_id,enabled,key_hash)
      values (actor.workspace_id,source,btrim(change->>'name'),assigned,campaign,enabled_now,change->>'keyHash')
      returning * into saved;
  else
    update byteloop.website_sources set name=btrim(change->>'name'), owner=assigned, campaign_id=campaign,
      enabled=enabled_now, key_hash=coalesce(change->>'keyHash',previous.key_hash), version=previous.version+1
      where workspace_id=actor.workspace_id and id=source returning * into saved;
  end if;
  insert into byteloop.audit (workspace_id,actor,resource,previous,current_row)
    values (actor.workspace_id,actor.id,'website_sources',to_jsonb(previous)-'key_hash',
      (to_jsonb(saved)-'key_hash') || jsonb_build_object('key_changed',previous.key_hash is distinct from saved.key_hash));
end
$$;

-- The Edge Function validates the wire format and sends only the digest to this service-only RPC.
create function byteloop.receive_enquiry(payload jsonb, key_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  source byteloop.website_sources;
  prior byteloop.enquiries;
  submitted text := payload->>'submissionId';
  fingerprint bytea := sha256(convert_to(payload::text,'UTF8'));
  arrival timestamptz;
  lead_id text := replace(gen_random_uuid()::text,'-','');
begin
  -- Follow the staff writer lock order. Different sources can share the workspace lock.
  perform from byteloop.workspaces w join byteloop.website_sources s on s.workspace_id=w.id
    where s.id=(payload->>'sourceId')::uuid and s.enabled and s.key_hash=$2 for key share of w;
  if not found then return jsonb_build_object('status','unauthorized'); end if;
  -- Recheck credentials under the source lock in case the key changed while we waited.
  select s.* into source from byteloop.website_sources s
    where s.id=(payload->>'sourceId')::uuid and s.enabled and s.key_hash=$2 for update;
  if source.id is null then return jsonb_build_object('status','unauthorized'); end if;

  select * into prior from byteloop.enquiries where source_id=source.id and submission_id=submitted;
  if prior.record_id is not null then
    if prior.payload_hash<>fingerprint then return jsonb_build_object('status','conflict'); end if;
    return jsonb_build_object('status','duplicate','id',prior.record_id,'receivedAt',prior.received_at);
  end if;

  arrival := clock_timestamp();
  if (select count(*) from byteloop.enquiries
      where source_id=source.id and received_at>arrival-interval '1 minute') >= 30 then
    return jsonb_build_object('status','limited');
  end if;
  perform from byteloop.staff s where s.workspace_id=source.workspace_id and s.id=source.owner
    and s.active and s.role in ('Admin','Manager','Support') for share;
  if not found then return jsonb_build_object('status','unavailable'); end if;

  insert into byteloop.records (workspace_id,id,kind,title,client,owner,status,due_date,detail,description,created_at)
    values (source.workspace_id,lead_id,'lead',payload->>'service',payload->>'name',source.owner,'New',
      (arrival at time zone 'UTC')::date,payload->>'email',payload->>'message',arrival);
  insert into byteloop.enquiries (workspace_id,source_id,source_name,submission_id,record_id,received_at,campaign_id,
    phone,marketing_consent,notice_version,payload_hash)
    values (source.workspace_id,source.id,source.name,submitted,lead_id,arrival,source.campaign_id,
      payload->>'phone',(payload#>>'{consent,marketing}')::boolean,payload#>>'{consent,noticeVersion}',fingerprint);
  return jsonb_build_object('status','created','id',lead_id,'receivedAt',arrival);
end
$$;
create function public.byteloop_receive_enquiry(payload jsonb, key_hash text) returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select byteloop.receive_enquiry(payload,key_hash)
$$;
revoke all on function public.byteloop_receive_enquiry(jsonb,text), byteloop.receive_enquiry(jsonb,text)
  from public,anon,authenticated;
grant usage on schema byteloop to service_role;
grant execute on function public.byteloop_receive_enquiry(jsonb,text), byteloop.receive_enquiry(jsonb,text) to service_role;

-- Staff can triage and reassign a submitted lead without rewriting the original message or receipt.
create function byteloop.preserve_enquiry() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.kind='lead' and (old.title,old.client,old.detail,old.description,old.due_date)
      is distinct from (new.title,new.client,new.detail,new.description,new.due_date)
      and exists (select from byteloop.enquiries where workspace_id=old.workspace_id and record_id=old.id)
  then raise exception 'Submitted enquiry details cannot be edited.' using errcode = 'BL001'; end if;
  return new;
end
$$;
create trigger preserve_enquiry before update on byteloop.records
  for each row execute function byteloop.preserve_enquiry();

-- Only expose source settings to administrators. Support can see the submission but not campaign data.
create function byteloop.website_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor byteloop.staff := byteloop.me();
  sources jsonb := '[]';
  receipts jsonb := '{}';
begin
  if actor.role='Admin' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',s.id, 'name',s.name, 'owner',s.owner, 'campaignId',s.campaign_id,
      'enabled',s.enabled, 'version',s.version
    ) order by s.name,s.id),'[]') into sources
    from byteloop.website_sources s where s.workspace_id=actor.workspace_id;
  end if;
  if actor.role in ('Admin','Manager','Support') then
    select coalesce(jsonb_object_agg(e.record_id,jsonb_strip_nulls(jsonb_build_object(
      'source',e.source_name, 'submissionId',e.submission_id, 'receivedAt',e.received_at, 'phone',e.phone,
      'marketingConsent',e.marketing_consent, 'noticeVersion',e.notice_version,
      'campaignId',case when actor.role in ('Admin','Manager') then e.campaign_id end
    ))),'{}') into receipts
    from byteloop.enquiries e join byteloop.records r on r.workspace_id=e.workspace_id and r.id=e.record_id
    where e.workspace_id=actor.workspace_id and r.kind='lead' and byteloop.can_read(r.workspace_id,r.kind,r.owner,r.id);
  end if;
  return jsonb_build_object('sources',sources,'receipts',receipts);
end
$$;
revoke all on function byteloop.save_website_source(jsonb), byteloop.website_snapshot(), byteloop.preserve_enquiry()
  from public,anon,authenticated;
grant execute on function byteloop.save_website_source(jsonb), byteloop.website_snapshot() to authenticated;

create or replace function public.byteloop_workspace() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select byteloop.byteloop_workspace() || byteloop.website_snapshot() || jsonb_build_object('unread', coalesce((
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
    when 'websiteSource' then perform byteloop.save_website_source(change);
    when 'readAssignments' then perform byteloop.read_assignments(change->'ids');
    else perform byteloop.apply_change(change);
  end case;
  return public.byteloop_workspace();
end
$$;
