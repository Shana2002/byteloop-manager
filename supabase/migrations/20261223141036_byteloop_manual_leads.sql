alter table byteloop.staff drop constraint staff_role_check,
  add constraint staff_role_check check (role in ('Admin','Manager','Team','Support','Finance','Marketing'));

-- Manual leads use the same record, version, notes, assignment and audit history as website leads.
-- Keep the email in detail for existing clients. A phone-only contact has an empty email.
alter table byteloop.records
  alter column owner drop not null,
  add constraint owner_or_lead_queue check (owner is not null or kind = 'lead'),
  add column lead_phone text check (length(lead_phone) <= 32 and lead_phone ~ '^[+]?[0-9 ().-]+$'
    and length(regexp_replace(lead_phone,'[^0-9]','','g')) between 7 and 15),
  add column lead_location text check (length(lead_location) <= 300),
  add column lead_company text check (length(lead_company) <= 100),
  add column lead_source text check (length(lead_source) <= 100),
  add column follow_up date check (follow_up between '2000-01-01' and '2100-12-31'),
  add constraint lead_fields_only check (kind = 'lead' or
    (lead_phone,lead_location,lead_company,lead_source,follow_up) is null),
  drop constraint records_detail_check,
  add constraint records_detail_check check (
    length(btrim(detail)) between 1 and 100 or (kind = 'lead' and detail = '')),
  drop constraint records_check1,
  add constraint records_kind_status
  check (case kind
    when 'project' then status in ('On track','In review','At risk','On hold','Completed')
      and detail in ('Development','Social media','Design','Marketing')
    when 'campaign' then status in ('Draft','Scheduled','Running','Paused','Completed')
    when 'ticket' then status in ('Open','In progress','Waiting','Resolved')
      and detail in ('Normal','High','Low')
    when 'lead' then status in ('New','Contacted','Qualified','Won','Closed')
      and (detail ~ '^[^[:space:]@]+@[^[:space:]@]+$' or (detail = '' and lead_phone is not null))
    when 'invoice' then status in ('Draft','Issued','Overdue','Paid','Void')
    when 'subscription' then status in ('Active','Payment failed','Paused','Cancelled')
      and detail in ('Monthly','Quarterly','Yearly')
    else false end);

-- A shared lead has no individual alert. Returning one to the queue clears its old alert.
create or replace function byteloop.sync_assignment_alert() returns trigger
language plpgsql set search_path = '' as $$
declare
  parent_id text;
  task_id text;
  closed boolean;
  assigned boolean := tg_op = 'INSERT' or old.owner is distinct from new.owner;
begin
  if tg_table_name = 'milestones' then
    parent_id := new.project_id;
    task_id := new.id;
    closed := new.done;
  else
    parent_id := new.id;
    closed := new.status in ('Completed','Resolved','Won','Closed','Paid','Void','Cancelled');
  end if;
  if assigned or closed then
    delete from byteloop.assignment_alerts where workspace_id = new.workspace_id
      and record_id = parent_id and milestone_id is not distinct from task_id;
    if not closed and new.owner is not null then
      insert into byteloop.assignment_alerts (workspace_id,recipient,record_id,milestone_id)
        values (new.workspace_id,new.owner,parent_id,task_id);
    end if;
  end if;
  return new;
end
$$;

-- Support needs the names of active Marketing members for the handoff.
create policy lead_assignees on byteloop.staff for select to authenticated using (
  active and role = 'Marketing' and workspace_id = (select (byteloop.me()).workspace_id)
    and (select (byteloop.me()).role) in ('Support','Marketing')
);

-- Marketing can see manual leads across the workspace, including after another member claims one.
create or replace function byteloop.can_read(w uuid, k text, assigned uuid, record_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from byteloop.staff s where s.id = auth.uid() and s.active and s.workspace_id = w
    and case s.role
      when 'Admin' then true
      when 'Manager' then k in ('project','campaign','ticket','lead')
      when 'Support' then k in ('ticket','lead')
      when 'Finance' then k in ('invoice','subscription')
      when 'Marketing' then k = 'lead' and exists (
        select from byteloop.records r where r.workspace_id = w and r.id = $4 and r.kind = 'lead'
          and not exists (select from byteloop.enquiries e where e.workspace_id = w and e.record_id = r.id))
      when 'Team' then (k in ('project','campaign') and assigned = s.id) or
        (k = 'project' and exists (
          select from byteloop.milestones m
          where m.workspace_id = w and m.project_id = record_id and m.owner = s.id))
      else false end)
$$;

-- The existing dispatcher holds the workspace lock. Preserve its original path for other
-- records and for website submissions, whose routing and immutable fields stay unchanged.
alter function byteloop.save_standard_record(byteloop.staff,jsonb) rename to save_basic_record;
create function byteloop.save_standard_record(actor byteloop.staff, change jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  w uuid := actor.workspace_id;
  rid text := change->>'id';
  original byteloop.records;
  assigned uuid;
  phone text;
  email text;
  location text;
  company text;
  source text;
  follow_date date;
begin
  if change->>'kind' is distinct from 'lead' then
    perform byteloop.save_basic_record(actor,change);
    return;
  end if;
  if actor.role not in ('Admin','Manager','Support','Marketing') then raise insufficient_privilege; end if;
  select * into original from byteloop.records where workspace_id = w and id = rid;
  if original.id is not null and original.kind <> 'lead' then raise insufficient_privilege; end if;
  if actor.role = 'Marketing' and original.id is not null
      and not byteloop.can_read(w,'lead',original.owner,rid) then
    raise insufficient_privilege;
  end if;
  if (change->>'version')::integer is distinct from coalesce(original.version,0) then
    raise exception 'Record changed' using errcode = 'BL409';
  end if;
  if exists (select from byteloop.enquiries where workspace_id = w and record_id = rid) then
    if change ?| array['phone','location','company','leadSource','followUp'] then
      raise exception 'Submitted enquiry details cannot be edited.' using errcode = 'BL001';
    end if;
    perform byteloop.save_basic_record(actor,change);
    return;
  end if;

  assigned := nullif(change->>'owner','')::uuid;
  if actor.role = 'Marketing' and original.id is not null then
    if original.owner is null then
      -- Claim only. A second claimant must refresh after the version changes.
      if assigned is distinct from actor.id or original.status in ('Won','Closed') then
        raise insufficient_privilege;
      end if;
      update byteloop.records set owner = actor.id where workspace_id = w and id = rid;
      return;
    elsif original.owner <> actor.id then
      raise insufficient_privilege;
    end if;
  end if;
  if assigned is not null and not exists (select from byteloop.staff s where s.workspace_id = w and s.id = assigned
      and s.active and (s.role = 'Marketing' or (actor.role <> 'Marketing' and s.role in ('Admin','Manager','Support')))) then
    raise exception 'Choose an active lead owner.' using errcode = 'BL001';
  end if;
  -- Omitted fields survive saves from older clients. An empty input explicitly clears a field.
  follow_date := case when change ? 'followUp' then nullif(change->>'followUp','')::date else original.follow_up end;
  phone := case when change ? 'phone' then nullif(btrim(change->>'phone'),'') else original.lead_phone end;
  email := coalesce(btrim(change->>'detail'),'');
  if phone is null and email = '' then
    raise exception 'Enter a phone number or email address.' using errcode = 'BL001';
  end if;
  location := case when change ? 'location' then nullif(btrim(change->>'location'),'') else original.lead_location end;
  company := case when change ? 'company' then nullif(btrim(change->>'company'),'') else original.lead_company end;
  source := case when change ? 'leadSource' then nullif(btrim(change->>'leadSource'),'') else original.lead_source end;
  if original.id is null then
    insert into byteloop.records (workspace_id,id,kind,title,client,owner,status,due_date,detail,description,
      lead_phone,lead_location,lead_company,lead_source,follow_up)
    values (w,rid,'lead',btrim(change->>'title'),btrim(change->>'client'),assigned,change->>'status',
      (change->>'date')::date,email,coalesce(change->>'description',''),phone,location,company,source,follow_date);
  else
    update byteloop.records set title = btrim(change->>'title'), client = btrim(change->>'client'),
      owner = assigned, status = change->>'status', due_date = (change->>'date')::date,
      detail = email, description = coalesce(change->>'description',''), lead_phone = phone,
      lead_location = location, lead_company = company, lead_source = source, follow_up = follow_date
    where workspace_id = w and id = rid;
  end if;
end
$$;
revoke all on function byteloop.save_standard_record(byteloop.staff,jsonb) from public,anon,authenticated;

-- Include the new fields in the same RLS-filtered workspace snapshot.
create or replace function byteloop.byteloop_workspace() returns jsonb
language sql stable security invoker set search_path = '' as $$
  with rows as (
    select r.kind, r.created_at, jsonb_build_object(
      'id',r.id, 'version',r.version, 'title',r.title, 'client',r.client, 'owner',coalesce(r.owner::text,''),
      'status',r.status, 'date',r.due_date,
      'notes',coalesce((select jsonb_agg(jsonb_build_object(
          'author',n.author, 'text',n.body, 'time',n.posted_at) order by n.id)
        from byteloop.notes n where n.workspace_id = r.workspace_id and n.record_id = r.id),'[]')
    ) || case when r.kind = 'project' then jsonb_build_object(
      'type',r.detail, 'mark',r.mark,
      'milestones',coalesce((select jsonb_agg(jsonb_build_object(
          'id',m.id, 'version',m.version, 'title',m.title, 'date',m.due_date,
          'owner',m.owner, 'done',m.done) order by m.due_date,m.id)
        from byteloop.milestones m where m.workspace_id = r.workspace_id and m.project_id = r.id),'[]')
    ) else jsonb_strip_nulls(jsonb_build_object(
      'kind',r.kind, 'detail',r.detail, 'description',r.description, 'amount',r.amount,
      'phone',r.lead_phone, 'location',r.lead_location, 'company',r.lead_company,
      'leadSource',r.lead_source, 'followUp',r.follow_up,
      'currency',case when r.amount is not null then coalesce(r.currency,'USD') end,
      'tax',case when r.kind='invoice' then r.tax_amount end,'subscriptionId',r.subscription_id,
      'entries',case when r.amount is not null then coalesce((select jsonb_agg(jsonb_build_object(
        'id',e.id,'type',e.kind,'actor',e.actor,'postedAt',e.posted_at,'date',e.entry_date,
        'amount',e.amount,'method',e.method,'reference',e.reference,'reason',e.reason,'reverses',e.reverses
      ) order by e.posted_at,e.id) from byteloop.billing_entries e
        where e.workspace_id=r.workspace_id and e.record_id=r.id),'[]') end
    )) end as payload from byteloop.records r
  )
  select jsonb_build_object(
    'userId',auth.uid(), 'created',w.created_at::date, 'workspaceName',w.name, 'leadContacts',true,
    'people',(select jsonb_agg(jsonb_build_object(
      'id',s.id, 'version',s.version, 'name',s.name, 'role',s.role, 'active',s.active,
      'color',case s.role when 'Admin' then 'blue' when 'Manager' then 'purple'
        when 'Team' then 'teal' when 'Support' then 'pink' else 'orange' end
    ) order by s.name,s.id) from byteloop.staff s),
    'projects',coalesce((select jsonb_agg(payload order by created_at desc) from rows where kind = 'project'),'[]'),
    'items',coalesce((select jsonb_agg(payload order by created_at desc) from rows where kind <> 'project'),'[]')
  ) from byteloop.workspaces w
$$;
