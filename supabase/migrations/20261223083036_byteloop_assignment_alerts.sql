-- Store only pending notifications. Titles and deadlines always come from the visible work.
create table byteloop.assignment_alerts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  recipient uuid not null,
  record_id text not null,
  milestone_id text,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (workspace_id, recipient) references byteloop.staff (workspace_id, id),
  foreign key (workspace_id, record_id) references byteloop.records (workspace_id, id) on delete cascade,
  foreign key (workspace_id, milestone_id) references byteloop.milestones (workspace_id, id) on delete cascade,
  unique nulls not distinct (workspace_id, record_id, milestone_id)
);
create index alerts_by_recipient on byteloop.assignment_alerts (workspace_id, recipient, created_at desc);
create index alerts_by_milestone on byteloop.assignment_alerts (workspace_id, milestone_id);

alter table byteloop.assignment_alerts enable row level security;
revoke all on byteloop.assignment_alerts from public, anon, authenticated;
grant select on byteloop.assignment_alerts to authenticated;

-- Recheck both ownership and existing record policies on every read, including after role changes.
create policy own_assignments on byteloop.assignment_alerts for select to authenticated using (
  recipient = (select auth.uid()) and workspace_id = (select (byteloop.me()).workspace_id)
  and case when milestone_id is null then exists (
    select from byteloop.records r where r.workspace_id = assignment_alerts.workspace_id
      and r.id = assignment_alerts.record_id and r.owner = assignment_alerts.recipient
  ) else exists (
    select from byteloop.milestones m where m.workspace_id = assignment_alerts.workspace_id
      and m.project_id = assignment_alerts.record_id and m.id = assignment_alerts.milestone_id
      and m.owner = assignment_alerts.recipient
  ) end
);

-- Run inside the assignment transaction, including for self-assignment. Ordinary edits and
-- reopening work for the same owner never generate another alert.
create function byteloop.sync_assignment_alert() returns trigger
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
    if not closed then
      insert into byteloop.assignment_alerts (workspace_id,recipient,record_id,milestone_id)
        values (new.workspace_id,new.owner,parent_id,task_id);
    end if;
  end if;
  return new;
end
$$;
revoke all on function byteloop.sync_assignment_alert() from public, anon, authenticated;
create trigger record_assignment after insert or update of owner,status on byteloop.records
  for each row execute function byteloop.sync_assignment_alert();
create trigger milestone_assignment after insert or update of owner,done on byteloop.milestones
  for each row execute function byteloop.sync_assignment_alert();

-- Acknowledge only the caller's displayed notification IDs. A new assignment of the same
-- record gets a fresh UUID, so a delayed "mark all" cannot clear the new notification.
create function byteloop.read_assignments(ids jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor byteloop.staff := byteloop.me();
begin
  if actor.id is null then raise insufficient_privilege; end if;
  if jsonb_typeof(ids) is distinct from 'array' then
    raise exception 'Select assignments to mark as read.' using errcode = 'BL001';
  end if;
  delete from byteloop.assignment_alerts a using byteloop.records r
    where a.workspace_id = actor.workspace_id and a.recipient = actor.id
      and a.id in (select value::uuid from jsonb_array_elements_text(ids))
      and r.workspace_id = a.workspace_id and r.id = a.record_id
      and byteloop.can_read(r.workspace_id,r.kind,r.owner,r.id);
end
$$;
revoke all on function byteloop.read_assignments(jsonb) from public, anon, authenticated;
grant execute on function byteloop.read_assignments(jsonb) to authenticated;

-- Keep the original snapshot query private and append alerts in the same read snapshot.
alter function public.byteloop_workspace() set schema byteloop;
create function public.byteloop_workspace() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select byteloop.byteloop_workspace() || jsonb_build_object('unread', coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',a.id, 'recipient',a.recipient, 'recordId',a.record_id, 'milestoneId',a.milestone_id
    )) order by a.created_at desc,a.id)
    from byteloop.assignment_alerts a
  ),'[]'::jsonb))
$$;
revoke all on function public.byteloop_workspace() from public, anon, authenticated;
grant execute on function public.byteloop_workspace() to authenticated;

create or replace function public.byteloop_save(change jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
begin
  if change->>'type' = 'readAssignments' then
    perform byteloop.read_assignments(change->'ids');
  else
    perform byteloop.apply_change(change);
  end if;
  return public.byteloop_workspace();
end
$$;
