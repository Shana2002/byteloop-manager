-- Run as a database operator after migrations or a restore. One row for the whole project.
-- Returns only counts and times. Investigate any nonzero value in the first four columns.
with routing as (
  select workspace_id, owner from byteloop.website_sources where enabled
  union all
  select workspace_id, owner from byteloop.support_apps where enabled
), private_tables as (
  select oid, relrowsecurity from pg_class
  where relnamespace = 'byteloop'::regnamespace and relkind in ('r','p')
), expected(signature, staff_access) as (
  values ('public.byteloop_workspace()', true),
         ('public.byteloop_save(jsonb)', true),
         ('public.byteloop_receive_enquiry(jsonb,text)', false),
         ('public.byteloop_support_ticket(jsonb,text)', false)
), rpc as (
  select p.oid, e.staff_access
  from expected e full join (
    select oid from pg_proc where pronamespace = 'public'::regnamespace
    and starts_with(proname, 'byteloop_')
  ) p on p.oid = to_regprocedure(e.signature)
)
select
  (select count(*) from private_tables where not relrowsecurity) as missing_rls,
  (select count(*) from private_tables where
    has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or
    has_table_privilege('authenticated',oid,'INSERT,UPDATE,DELETE,TRUNCATE')) as unsafe_grants,
  (select count(*) from rpc where oid is null or staff_access is null
    or has_function_privilege('anon',oid,'EXECUTE')
    or has_function_privilege('authenticated',oid,'EXECUTE') <> staff_access
    or (not staff_access and not has_function_privilege('service_role',oid,'EXECUTE'))) as unexpected_rpc_access,
  (select count(*) from routing r where not exists (
    select from byteloop.staff s where s.workspace_id=r.workspace_id and s.id=r.owner
      and s.active and s.role in ('Admin','Manager','Support')
  )) as unroutable_connections,
  (select count(*) from byteloop.assignment_alerts) as pending_alerts,
  (select count(*) from byteloop.enquiries) as website_receipts,
  (select count(*) from byteloop.app_tickets) as ticket_receipts,
  (select count(*) from byteloop.billing_entries) as billing_entries,
  count(*) as audit_entries, min(changed_at) as first_audit, max(changed_at) as last_audit
from byteloop.audit;
