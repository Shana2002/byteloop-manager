-- Only the two public RPCs are exposed through the Data API.
create schema byteloop;
revoke all on schema byteloop from public, anon, authenticated;
grant usage on schema byteloop to authenticated;

create table byteloop.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  created_at timestamptz not null default now()
);

-- One workspace per Auth identity. Deactivation preserves assignments and authorship.
create table byteloop.staff (
  id uuid primary key references auth.users(id),
  workspace_id uuid not null references byteloop.workspaces,
  name text not null check (length(btrim(name)) between 1 and 100),
  role text not null check (role in ('Admin','Manager','Team','Support','Finance')),
  active boolean not null default true,
  version integer not null default 1,
  unique (workspace_id, id)
);

-- Projects and operations share ownership, dates, status, internal notes and history.
create table byteloop.records (
  id text not null check (id ~ '^[0-9a-f]{32}$'),
  workspace_id uuid not null references byteloop.workspaces,
  kind text not null,
  title text not null check (length(btrim(title)) between 1 and 100),
  client text not null check (length(btrim(client)) between 1 and 100),
  owner uuid not null,
  status text not null,
  due_date date not null check (due_date between '2000-01-01' and '2100-12-31'),
  detail text not null check (length(btrim(detail)) between 1 and 100),
  description text not null default '' check (length(description) <= 2000),
  amount bigint,
  mark integer not null default 0 check (mark >= 0),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  primary key (workspace_id, id),
  foreign key (workspace_id, owner) references byteloop.staff (workspace_id, id),
  check (case when kind in ('invoice','subscription')
    then amount is not null and amount between 1 and 99999999900 else amount is null end),
  check (case kind
    when 'project' then status in ('On track','In review','At risk','On hold','Completed')
      and detail in ('Development','Social media','Design','Marketing')
    when 'campaign' then status in ('Draft','Scheduled','Running','Paused','Completed')
    when 'ticket' then status in ('Open','In progress','Waiting','Resolved')
      and detail in ('Normal','High','Low')
    when 'lead' then status in ('New','Contacted','Qualified','Won','Closed')
      and detail ~ '^[^[:space:]@]+@[^[:space:]@]+$'
    when 'invoice' then status in ('Draft','Issued','Overdue','Paid','Void')
    when 'subscription' then status in ('Active','Payment failed','Paused','Cancelled')
      and detail in ('Monthly','Quarterly','Yearly')
    else false end)
);
create index records_owner on byteloop.records (workspace_id, owner);

create table byteloop.milestones (
  id text not null check (id ~ '^[0-9a-f]{32}$'),
  workspace_id uuid not null,
  project_id text not null,
  title text not null check (length(btrim(title)) between 1 and 100),
  owner uuid not null,
  due_date date not null check (due_date between '2000-01-01' and '2100-12-31'),
  done boolean not null,
  version integer not null default 1,
  primary key (workspace_id, id),
  foreign key (workspace_id, project_id) references byteloop.records (workspace_id, id),
  foreign key (workspace_id, owner) references byteloop.staff (workspace_id, id)
);
create index milestones_project on byteloop.milestones (workspace_id, project_id, owner);
create index milestones_owner on byteloop.milestones (workspace_id, owner);

create table byteloop.notes (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  record_id text not null,
  author uuid not null,
  body text not null check (length(btrim(body)) between 1 and 1500),
  posted_at timestamptz not null default clock_timestamp(),
  foreign key (workspace_id, record_id) references byteloop.records (workspace_id, id),
  foreign key (workspace_id, author) references byteloop.staff (workspace_id, id)
);
create index notes_record on byteloop.notes (workspace_id, record_id, id);
create index notes_author on byteloop.notes (workspace_id, author);

create table byteloop.audit (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  actor uuid,
  changed_at timestamptz not null default clock_timestamp(),
  resource text not null,
  previous jsonb,
  current_row jsonb not null
);
create index audit_workspace on byteloop.audit (workspace_id, changed_at);

create function byteloop.log_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
  end if;
  insert into byteloop.audit (workspace_id, actor, resource, previous, current_row)
    values (new.workspace_id, auth.uid(), tg_table_name, to_jsonb(old), to_jsonb(new));
  return new;
end
$$;
create trigger staff_changes before insert or update on byteloop.staff
  for each row execute function byteloop.log_change();
create trigger record_changes before insert or update on byteloop.records
  for each row execute function byteloop.log_change();
create trigger milestone_changes before insert or update on byteloop.milestones
  for each row execute function byteloop.log_change();
create trigger note_changes before insert on byteloop.notes
  for each row execute function byteloop.log_change();

alter table byteloop.workspaces enable row level security;
alter table byteloop.staff enable row level security;
alter table byteloop.records enable row level security;
alter table byteloop.milestones enable row level security;
alter table byteloop.notes enable row level security;
alter table byteloop.audit enable row level security;

-- These helpers bypass RLS only to resolve the caller and avoid recursive membership policies.
create function byteloop.me() returns byteloop.staff
language sql stable security definer set search_path = '' as $$
  select s.* from byteloop.staff s where s.id = auth.uid() and s.active
$$;

create function byteloop.can_read(w uuid, k text, assigned uuid, record_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from byteloop.staff s where s.id = auth.uid() and s.active and s.workspace_id = w
    and case s.role
      when 'Admin' then true
      when 'Manager' then k in ('project','campaign','ticket','lead')
      when 'Support' then k in ('ticket','lead')
      when 'Finance' then k in ('invoice','subscription')
      when 'Team' then (k in ('project','campaign') and assigned = s.id) or
        (k = 'project' and exists (
          select from byteloop.milestones m
          where m.workspace_id = w and m.project_id = record_id and m.owner = s.id))
      else false end)
$$;

create policy own_workspace on byteloop.workspaces for select to authenticated
  using (id = (select (byteloop.me()).workspace_id));
create policy visible_records on byteloop.records for select to authenticated
  using (byteloop.can_read(workspace_id, kind, owner, id));
create policy visible_milestones on byteloop.milestones for select to authenticated
  using (exists (select from byteloop.records r
    where r.workspace_id = milestones.workspace_id and r.id = milestones.project_id and r.kind = 'project'));
create policy visible_notes on byteloop.notes for select to authenticated
  using (exists (select from byteloop.records r
    where r.workspace_id = notes.workspace_id and r.id = notes.record_id));

-- Outside the directory, return only eligible assignees and people on visible work.
create policy visible_people on byteloop.staff for select to authenticated using (
  workspace_id = (select (byteloop.me()).workspace_id) and (
    id = (select auth.uid()) or (select (byteloop.me()).role) in ('Admin','Manager')
    or (active and (select (byteloop.me()).role) = 'Support' and role in ('Support','Admin','Manager'))
    or (active and (select (byteloop.me()).role) = 'Finance' and role in ('Finance','Admin'))
    or id in (select owner from byteloop.records)
    or id in (select owner from byteloop.milestones)
    or id in (select author from byteloop.notes)
  )
);

-- One consistent, RLS-filtered snapshot for the dashboard, search, forms and discussion.
create function public.byteloop_workspace() returns jsonb
language sql stable security invoker set search_path = '' as $$
  with rows as (
    select r.kind, r.created_at, jsonb_build_object(
      'id',r.id, 'version',r.version, 'title',r.title, 'client',r.client, 'owner',r.owner,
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
      'kind',r.kind, 'detail',r.detail, 'description',r.description, 'amount',r.amount
    )) end as payload from byteloop.records r
  )
  select jsonb_build_object(
    'userId',auth.uid(), 'created',w.created_at::date, 'workspaceName',w.name,
    'people',(select jsonb_agg(jsonb_build_object(
      'id',s.id, 'version',s.version, 'name',s.name, 'role',s.role, 'active',s.active,
      'color',case s.role when 'Admin' then 'blue' when 'Manager' then 'purple'
        when 'Team' then 'teal' when 'Support' then 'pink' else 'orange' end
    ) order by s.name,s.id) from byteloop.staff s),
    'projects',coalesce((select jsonb_agg(payload order by created_at desc) from rows where kind = 'project'),'[]'),
    'items',coalesce((select jsonb_agg(payload order by created_at desc) from rows where kind <> 'project'),'[]')
  ) from byteloop.workspaces w
$$;
-- Write helpers are private to the dispatcher.

create function byteloop.check_owner(w uuid, k text, assigned uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if not exists (select from byteloop.staff s
    where s.id = assigned and s.workspace_id = w and s.active and (
      s.role = 'Admin'
      or k in ('project','campaign') and s.role in ('Manager','Team')
      or k in ('ticket','lead') and s.role in ('Manager','Support')
      or k in ('invoice','subscription') and s.role = 'Finance'
    )) then
    raise exception 'Choose an active assignee with access to this work.' using errcode = 'BL001';
  end if;
end
$$;

create function byteloop.save_record(actor byteloop.staff, change jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  w uuid := actor.workspace_id;
  k text := change->>'kind';
  rid text := change->>'id';
  assigned uuid := (change->>'owner')::uuid;
  original byteloop.records;
begin
  if not byteloop.can_read(w,k,assigned,rid) and actor.role <> 'Team' then
    raise insufficient_privilege;
  end if;
  select * into original from byteloop.records where workspace_id = w and id = rid;
  if original.kind is not null and original.kind is distinct from k then
    raise insufficient_privilege;
  end if;
  if actor.role = 'Team' and (original.kind is distinct from 'campaign' or original.owner is distinct from actor.id) then
    raise insufficient_privilege;
  end if;
  if (change->>'version')::integer is distinct from coalesce(original.version,0) then
    raise exception 'Record changed' using errcode = 'BL409';
  end if;
  if actor.role = 'Team' then
    update byteloop.records set status = change->>'status' where workspace_id = w and id = rid;
    return;
  end if;

  perform byteloop.check_owner(w,k,assigned);
  if k = 'project' and change->>'status' = 'Completed' and exists (
    select from byteloop.milestones where workspace_id = w and project_id = rid and not done
  ) then
    raise exception 'Complete the open milestones first.' using errcode = 'BL001';
  end if;
  if original.id is null then
    insert into byteloop.records (workspace_id,id,kind,title,client,owner,status,due_date,detail,description,amount,mark)
    values (w,rid,k,btrim(change->>'title'),btrim(change->>'client'),assigned,change->>'status',
      (change->>'date')::date,btrim(change->>'detail'),coalesce(change->>'description',''),
      (change->>'amount')::bigint,coalesce((change->>'mark')::integer,0));
  else
    update byteloop.records set title = btrim(change->>'title'), client = btrim(change->>'client'),
      owner = assigned, status = change->>'status', due_date = (change->>'date')::date,
      detail = btrim(change->>'detail'), description = coalesce(change->>'description',''),
      amount = (change->>'amount')::bigint
    where workspace_id = w and id = rid;
  end if;
end
$$;

create function byteloop.save_milestone(actor byteloop.staff, change jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  w uuid := actor.workspace_id;
  pid text := change->>'projectId';
  mid text := change->>'id';
  completed boolean := (change->>'done')::boolean;
  original byteloop.milestones;
begin
  if actor.role not in ('Admin','Manager','Team') or not exists (
    select from byteloop.records where workspace_id = w and id = pid and kind = 'project'
  ) then
    raise insufficient_privilege;
  end if;
  select * into original from byteloop.milestones where workspace_id = w and id = mid;
  if (original.id is not null and original.project_id <> pid)
    or (actor.role = 'Team' and original.owner is distinct from actor.id) then
    raise insufficient_privilege;
  end if;
  if (change->>'version')::integer is distinct from coalesce(original.version,0) then
    raise exception 'Milestone changed' using errcode = 'BL409';
  end if;
  if actor.role = 'Team' then
    update byteloop.milestones set done = completed where workspace_id = w and id = mid;
  else
    perform byteloop.check_owner(w,'project',(change->>'owner')::uuid);
    if original.id is null then
      insert into byteloop.milestones (workspace_id,id,project_id,title,owner,due_date,done)
      values (w,mid,pid,btrim(change->>'title'),(change->>'owner')::uuid,(change->>'date')::date,completed);
    else
      update byteloop.milestones set title = btrim(change->>'title'), owner = (change->>'owner')::uuid,
        due_date = (change->>'date')::date, done = completed
      where workspace_id = w and id = mid;
    end if;
  end if;
  if not completed then
    update byteloop.records set status = 'On track'
    where workspace_id = w and id = pid and status = 'Completed';
  end if;
end
$$;

create function byteloop.save_person(actor byteloop.staff, change jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  target uuid;
  new_role text := change->>'role';
  enabled boolean := (change->>'active')::boolean;
begin
  if actor.role <> 'Admin' then raise insufficient_privilege; end if;
  if (change->>'version')::integer = 0 then
    -- An administrator provisions/invites the Auth user separately. Never trust user metadata for roles.
    select u.id into target from auth.users u where lower(u.email) = lower(btrim(change->>'email'))
      and not exists (select from byteloop.staff s where s.id = u.id);
    if target is null then
      raise exception 'Use an email from Supabase Auth that has no workspace yet.' using errcode = 'BL001';
    end if;
    insert into byteloop.staff (workspace_id,id,name,role)
    values (actor.workspace_id,target,btrim(change->>'name'),new_role);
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

create function byteloop.apply_change(change jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor byteloop.staff;
begin
  -- Serialize writes within a workspace, including membership changes and project completion.
  perform from byteloop.workspaces where id = (byteloop.me()).workspace_id for update;
  actor := byteloop.me();
  if actor.id is null then raise insufficient_privilege; end if;

  case change->>'type'
    when 'record' then perform byteloop.save_record(actor,change);
    when 'milestone' then perform byteloop.save_milestone(actor,change);
    when 'person' then perform byteloop.save_person(actor,change);
    when 'note' then
      if not exists (select from byteloop.records r
        where r.workspace_id = actor.workspace_id and r.id = change->>'recordId'
          and byteloop.can_read(r.workspace_id,r.kind,r.owner,r.id)) then
        raise insufficient_privilege;
      end if;
      insert into byteloop.notes (workspace_id,record_id,author,body)
        values (actor.workspace_id,change->>'recordId',actor.id,btrim(change->>'text'));
    else raise insufficient_privilege;
  end case;
end
$$;

-- Return the caller's updated snapshot in the same transaction as the mutation.
create function public.byteloop_save(change jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
begin
  perform byteloop.apply_change(change);
  return public.byteloop_workspace();
end
$$;

revoke all on all tables in schema byteloop from public, anon, authenticated;
revoke all on all functions in schema byteloop from public, anon, authenticated;
revoke all on function public.byteloop_workspace(), public.byteloop_save(jsonb) from public, anon, authenticated;
grant select on byteloop.workspaces, byteloop.staff, byteloop.records, byteloop.milestones, byteloop.notes to authenticated;
grant execute on function byteloop.me(), byteloop.can_read(uuid,text,uuid,text), byteloop.apply_change(jsonb) to authenticated;
grant execute on function public.byteloop_workspace(), public.byteloop_save(jsonb) to authenticated;
