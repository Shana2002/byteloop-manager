-- Existing amounts were USD. Leave untagged legacy records read-only.
alter table byteloop.records
  add column currency text check (currency is null or (currency='LKR' and kind in ('invoice','subscription'))),
  add column tax_amount bigint not null default 0 check (tax_amount=0 or (kind='invoice' and tax_amount>0 and tax_amount<amount)),
  add column subscription_id text,
  add foreign key (workspace_id,subscription_id) references byteloop.records(workspace_id,id);
create index records_subscription on byteloop.records(workspace_id,subscription_id);
create unique index invoice_numbers on byteloop.records(workspace_id,detail) where kind='invoice' and currency='LKR';
create unique index renewal_invoices on byteloop.records(workspace_id,subscription_id,due_date)
  where subscription_id is not null and status<>'Void';

create table byteloop.invoice_counters (
  workspace_id uuid primary key references byteloop.workspaces,
  last_number bigint not null check(last_number>0)
);

-- Payments, their corrections and renewal issues are append-only. Positive payments and
-- negative reversals give the collected amount without rewriting any previous receipt.
create table byteloop.billing_entries (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  record_id text not null,
  kind text not null check(kind in ('Payment','Reversal','Failure','Recovery')),
  actor uuid not null,
  posted_at timestamptz not null default clock_timestamp(),
  entry_date date not null,
  amount bigint not null default 0,
  method text check(method in ('Bank transfer','Cash','Card','Other')),
  reference text not null default '' check(length(reference)<=100),
  reason text not null default '' check(length(reason)<=500),
  reverses uuid,
  primary key(workspace_id,id),
  unique(workspace_id,reverses),
  foreign key(workspace_id,record_id) references byteloop.records(workspace_id,id),
  foreign key(workspace_id,actor) references byteloop.staff(workspace_id,id),
  foreign key(workspace_id,reverses) references byteloop.billing_entries(workspace_id,id),
  check(case kind
    when 'Payment' then amount>0 and method is not null and reverses is null
    when 'Reversal' then amount<0 and reverses is not null and length(btrim(reason))>0
    else amount=0 and reverses is null end)
);
create index billing_entries_record on byteloop.billing_entries(workspace_id,record_id,posted_at);
create index billing_entries_actor on byteloop.billing_entries(workspace_id,actor);
create trigger billing_entry_audit before insert on byteloop.billing_entries
  for each row execute function byteloop.log_change();
alter table byteloop.invoice_counters enable row level security;
alter table byteloop.billing_entries enable row level security;
revoke all on byteloop.invoice_counters,byteloop.billing_entries from public,anon,authenticated,service_role;
create policy billing_staff_read on byteloop.billing_entries for select to authenticated using (
  workspace_id=(select (byteloop.me()).workspace_id) and (select (byteloop.me()).role) in ('Admin','Finance')
);
grant select on byteloop.billing_entries to authenticated;

-- apply_change already holds the workspace lock and has resolved the active actor.
alter function byteloop.save_record(byteloop.staff,jsonb) rename to save_standard_record;
create function byteloop.save_record(actor byteloop.staff,change jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  w uuid := actor.workspace_id;
  k text := change->>'kind';
  rid text := change->>'id';
  original byteloop.records;
  parent byteloop.records;
  assigned uuid;
  linked text;
  target_date date;
  total bigint;
  tax bigint;
  state text := change->>'status';
  detail_value text;
  serial_number bigint;
  received bigint;
  today date := (clock_timestamp() at time zone 'Asia/Colombo')::date;
begin
  if k is null or k not in ('invoice','subscription') then
    perform byteloop.save_standard_record(actor,change);
    return;
  end if;
  if actor.role not in ('Admin','Finance') then raise insufficient_privilege; end if;
  select * into original from byteloop.records where workspace_id=w and id=rid;
  if original.id is not null and original.kind<>k then raise insufficient_privilege; end if;
  if (change->>'version')::integer is distinct from coalesce(original.version,0) then
    raise exception 'Record changed' using errcode='BL409';
  end if;
  if original.id is not null and original.currency is distinct from 'LKR' then
    raise exception 'Legacy billing records are read-only.' using errcode='BL001';
  end if;
  if change->>'currency' is distinct from 'LKR' then
    raise exception 'Reload ByteLoop and enter the billing amount in LKR.' using errcode='BL001';
  end if;
  assigned := (change->>'owner')::uuid;
  perform byteloop.check_owner(w,k,assigned);
  target_date := (change->>'date')::date;
  total := (change->>'amount')::bigint;
  tax := coalesce((change->>'tax')::bigint,0);
  linked := change->>'subscriptionId';
  if k='invoice' then
    if state not in ('Draft','Issued','Void') or original.status in ('Paid','Void')
        or (original.id is null and state='Void') or (original.status='Issued' and state='Draft') then
      raise exception 'Use payment records to settle an issued invoice.' using errcode='BL001';
    end if;
    if original.id is null then
      if linked is not null then
        select * into parent from byteloop.records where workspace_id=w and id=linked and kind='subscription' and currency='LKR';
        if parent.id is null or parent.status not in ('Active','Payment failed')
          or parent.client is distinct from btrim(change->>'client') or parent.due_date is distinct from target_date then
          raise exception 'Check the subscription, client and renewal date.' using errcode='BL001';
        end if;
      end if;
      loop
        insert into byteloop.invoice_counters(workspace_id,last_number) values(w,1)
          on conflict (workspace_id) do update set last_number=byteloop.invoice_counters.last_number+1
          returning last_number into serial_number;
        detail_value := 'INV-' || lpad(serial_number::text,greatest(6,length(serial_number::text)),'0');
        exit when not exists(select from byteloop.records where workspace_id=w and kind='invoice' and detail=detail_value);
      end loop;
    else
      detail_value := original.detail;
      if original.subscription_id is distinct from linked or
        (linked is not null and (original.client,original.due_date) is distinct from (btrim(change->>'client'),target_date)) then
        raise exception 'The linked subscription, client and billing date are fixed.' using errcode='BL001';
      end if;
      select coalesce(sum(amount),0) into received from byteloop.billing_entries where workspace_id=w and record_id=rid;
      if received>0 and (state<>'Issued' or (original.amount,original.tax_amount,original.client)
        is distinct from (total,tax,btrim(change->>'client'))) then
        raise exception 'Reverse recorded payments before changing amounts, client or voiding the invoice.' using errcode='BL001';
      end if;
    end if;
    if linked is not null and state<>'Void' and exists(select from byteloop.records
      where workspace_id=w and subscription_id=linked and due_date=target_date and status<>'Void' and id<>rid) then
      raise exception 'This renewal already has an invoice.' using errcode='BL001';
    end if;
  else
    if linked is not null or original.status='Cancelled' then
      raise exception 'This subscription cannot be changed.' using errcode='BL001';
    end if;
    detail_value := change->>'detail';
  end if;

  if original.id is null then
    insert into byteloop.records(workspace_id,id,kind,title,client,owner,status,due_date,detail,description,
      amount,currency,tax_amount,subscription_id)
      values(w,rid,k,btrim(change->>'title'),btrim(change->>'client'),assigned,state,target_date,detail_value,
        coalesce(change->>'description',''),total,'LKR',tax,linked);
  else
    update byteloop.records set title=btrim(change->>'title'),client=btrim(change->>'client'),owner=assigned,
      status=state,due_date=target_date,detail=detail_value,description=coalesce(change->>'description',''),
      amount=total,tax_amount=tax where workspace_id=w and id=rid;
  end if;
  if k='subscription' and state is distinct from original.status then
    if state='Payment failed' then
      insert into byteloop.billing_entries(workspace_id,record_id,actor,kind,entry_date,reason)
        values(w,rid,actor.id,'Failure',today,coalesce(nullif(btrim(change->>'issue'),''),'Renewal payment failed'));
    elsif original.status='Payment failed' then
      insert into byteloop.billing_entries(workspace_id,record_id,actor,kind,entry_date,reason)
        values(w,rid,actor.id,'Recovery',today,'Status changed to '||state);
    end if;
  end if;
end
$$;
revoke all on function byteloop.save_record(byteloop.staff,jsonb) from public,anon,authenticated;

create function byteloop.post_payment(change jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor byteloop.staff;
  w uuid;
  invoice byteloop.records;
  prior byteloop.billing_entries;
  receipt byteloop.billing_entries;
  entry_id uuid;
  target uuid;
  delta bigint;
  collected bigint;
  today date := (clock_timestamp() at time zone 'Asia/Colombo')::date;
  paid_on date;
  ref text := btrim(coalesce(change->>'reference',''));
  explanation text := btrim(coalesce(change->>'reason',''));
  method_in text := change->>'method';
begin
  perform from byteloop.workspaces where id=(byteloop.me()).workspace_id for update;
  actor := byteloop.me();
  if actor.id is null or actor.role not in ('Admin','Finance') then raise insufficient_privilege; end if;
  w := actor.workspace_id;
  select * into invoice from byteloop.records where workspace_id=w and id=change->>'recordId'
    and kind='invoice' and currency='LKR';
  if not found then raise insufficient_privilege; end if;
  entry_id := (change->>'id')::uuid;
  target := (change->>'reverses')::uuid;
  if coalesce(change->>'currency','LKR')<>'LKR' then
    raise exception 'Use LKR for payments.' using errcode='BL001';
  end if;
  if target is null then
    delta := (change->>'amount')::bigint;
    paid_on := (change->>'date')::date;
    if delta is null or delta<=0 or paid_on is null or paid_on not between '2000-01-01' and today then
      raise exception 'Enter a positive payment and a valid payment date through today.' using errcode='BL001';
    end if;
  else
    select * into receipt from byteloop.billing_entries where workspace_id=w and record_id=invoice.id
      and id=target and kind='Payment';
    if not found or explanation='' then raise exception 'Select a payment and enter a reason.' using errcode='BL001'; end if;
    delta := -receipt.amount;
    paid_on := today;
    method_in := null;
    ref := '';
  end if;

  -- A retried save after a lost response must not post a second entry, even after settlement.
  select * into prior from byteloop.billing_entries where workspace_id=w and id=entry_id;
  if found then
    if (prior.actor,prior.record_id,prior.amount,prior.method,prior.reference,prior.reason,prior.reverses)
      is distinct from (actor.id,invoice.id,delta,method_in,ref,explanation,target)
      or (target is null and prior.entry_date<>paid_on) then
      raise exception 'This payment ID has already been used.' using errcode='BL001';
    end if;
    return;
  end if;
  if invoice.version is distinct from (change->>'version')::integer then
    raise exception 'Invoice changed' using errcode='BL409';
  end if;
  if invoice.status not in ('Issued','Paid') or (invoice.status='Paid' and target is null) then
    raise exception 'Record payments on issued invoices only.' using errcode='BL001';
  end if;
  if target is not null and exists(select from byteloop.billing_entries where workspace_id=w and reverses=target) then
    raise exception 'This payment has already been reversed.' using errcode='BL001';
  end if;
  if ref<>'' and exists(select from byteloop.billing_entries p where p.workspace_id=w and p.record_id=invoice.id
    and p.kind='Payment' and lower(p.reference)=lower(ref)
    and not exists(select from byteloop.billing_entries r where r.workspace_id=w and r.reverses=p.id)) then
    raise exception 'A payment with this reference already exists on this invoice.' using errcode='BL001';
  end if;
  select coalesce(sum(amount),0) into collected from byteloop.billing_entries where workspace_id=w and record_id=invoice.id;
  if delta>invoice.amount-collected or delta< -collected then
    raise exception 'Payment exceeds the remaining balance.' using errcode='BL001';
  end if;
  insert into byteloop.billing_entries(workspace_id,id,record_id,actor,kind,entry_date,amount,method,reference,reason,reverses)
    values(w,entry_id,invoice.id,actor.id,case when target is null then 'Payment' else 'Reversal' end,
      paid_on,delta,method_in,ref,explanation,target);
  update byteloop.records set status=case when collected+delta=invoice.amount then 'Paid' else 'Issued' end
    where workspace_id=w and id=invoice.id;
end
$$;
revoke all on function byteloop.post_payment(jsonb) from public,anon,authenticated;
grant execute on function byteloop.post_payment(jsonb) to authenticated;

create or replace function byteloop.byteloop_workspace() returns jsonb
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
      'kind',r.kind, 'detail',r.detail, 'description',r.description, 'amount',r.amount,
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

create or replace function public.byteloop_save(change jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
begin
  case change->>'type'
    when 'payment' then perform byteloop.post_payment(change);
    when 'supportApp' then perform byteloop.save_support_app(change);
    when 'websiteSource' then perform byteloop.save_website_source(change);
    when 'readAssignments' then perform byteloop.read_assignments(change->'ids');
    else perform byteloop.apply_change(change);
  end case;
  return public.byteloop_workspace();
end
$$;
