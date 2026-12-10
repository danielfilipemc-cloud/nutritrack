-- REVIEW ONLY. Read-only aggregate projection after business, finance and CRM review SQL.
-- No clinical tables, no lead/customer identifiers, no new storage.
create function app_private.analytics_business_v1(o uuid,u uuid,days integer)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare today date:=app_private.business_today();first_day date;result jsonb;
begin
 perform app_private.business_manager_v1(o,u,false);
 if days is null or days not in (30,90) then raise exception using errcode='22023',message='Invalid analytics period';end if;
 first_day:=today-(days-1);
 -- One statement snapshot, exact inclusive date bounds in Europe/Lisbon.
 with
 agreements as materialized (
  select a.id,a.client_id,a.service_id,a.starts_on,a.ends_before,a.cancelled,
  (a.created_at at time zone 'Europe/Lisbon')::date as created_day,
  (a.cancelled_at at time zone 'Europe/Lisbon')::date as cancelled_day
  from app_private.business_agreements_v1 a where a.organization_id=o
 ),
 cohort as materialized (
  select l.stage,l.source,l.loss_reason,(l.created_at at time zone 'Europe/Lisbon')::date as created_day from app_private.crm_leads_v1 l
  where l.organization_id=o and not l.erased and l.created_at >= (first_day::timestamp at time zone 'Europe/Lisbon') and l.created_at < ((today+1)::timestamp at time zone 'Europe/Lisbon')
 ),
 receipts as materialized (
  -- Restate the original received day when a mistaken receipt has been reversed.
  select e.received_on,e.amount_cents from app_private.finance_entries_v1 e
  join agreements a on a.id=e.agreement_id
  where e.kind='receipt' and e.received_on between first_day and today and not exists(select 1 from app_private.finance_entries_v1 r where r.reverses=e.id and r.kind='reverse')
 ),
 cohort_daily as (select created_day,count(*) n from cohort group by created_day),
 receipt_daily as (select received_on,sum(amount_cents) amount_cents from receipts group by received_on),
 renewal_keys as (select distinct client_id,service_id,starts_on from agreements where not cancelled),
 position as (
  select coalesce(sum(f.amount_cents) filter(where not f.voided),0) as assessed,
  coalesce(sum(n.net),0) as received,
  coalesce(sum(f.amount_cents-n.net) filter(where not f.voided),0) as outstanding,
  coalesce(sum(f.amount_cents-n.net) filter(where not f.voided and f.due_on<today),0) as overdue
  from app_private.finance_obligations_v1 f join agreements a on a.id=f.agreement_id
  cross join lateral (select coalesce(sum(e.amount_cents),0) net from app_private.finance_entries_v1 e where e.agreement_id=f.agreement_id) n
 ),
 ended as (
  select a.id,a.client_id,a.service_id,a.ends_before from agreements a where not a.cancelled and a.ends_before between first_day and today
 ),
 renewal as (
  select count(*) eligible,count(b.starts_on) renewed from ended a left join renewal_keys b on b.client_id=a.client_id and b.service_id=a.service_id and b.starts_on=a.ends_before
 ),
 buckets as (
  select first_day+n as start_day,least(first_day+n+6,today) as end_day from generate_series(0,days-1,7) n
 ),
 bucket_rows as (
  select b.start_day,b.end_day,
  (select coalesce(sum(d.n),0) from cohort_daily d where d.created_day between b.start_day and b.end_day) leads,
  (select count(*) from agreements a where a.created_day<=a.starts_on and a.starts_on between b.start_day and b.end_day and (a.cancelled_day is null or a.cancelled_day>a.starts_on)) starts,
  (select count(*) from agreements a where a.cancelled and a.cancelled_day between b.start_day and b.end_day) cancellations,
  (select count(distinct a.client_id) from agreements a where a.created_day<=b.end_day and a.starts_on<=b.end_day and a.ends_before>b.end_day and (a.cancelled_day is null or a.cancelled_day>b.end_day)) active_clients,
  (select coalesce(sum(r.amount_cents),0) from receipt_daily r where r.received_on between b.start_day and b.end_day) received
  from buckets b
 )
 select jsonb_build_object(
 'organizationId',o,'day',today,'from',first_day,'days',days,
 'cohort',(select jsonb_build_object('total',count(*),'new',count(*) filter(where stage='new'),'contacted',count(*) filter(where stage='contacted'),'proposal',count(*) filter(where stage='proposal'),'won',count(*) filter(where stage='won'),'lost',count(*) filter(where stage='lost'),
 'sources',jsonb_build_object('referral',count(*) filter(where source='referral'),'website',count(*) filter(where source='website'),'social',count(*) filter(where source='social'),'walk-in',count(*) filter(where source='walk-in'),'other',count(*) filter(where source='other')),
 'losses',jsonb_build_object('price',count(*) filter(where loss_reason='price'),'timing',count(*) filter(where loss_reason='timing'),'fit',count(*) filter(where loss_reason='fit'),'no-response',count(*) filter(where loss_reason='no-response'),'withdrawn',count(*) filter(where loss_reason='withdrawn'),'other',count(*) filter(where loss_reason='other'))) from cohort),
 'membership',jsonb_build_object('activeClients',(select count(distinct a.client_id) from agreements a where a.created_day<=today and a.starts_on<=today and a.ends_before>today and not a.cancelled),
 'activeAgreements',(select count(*) from agreements a where a.created_day<=today and a.starts_on<=today and a.ends_before>today and not a.cancelled),
 'starts',(select coalesce(sum(b.starts),0) from bucket_rows b),'cancellations',(select coalesce(sum(b.cancellations),0) from bucket_rows b),
 'eligibleRenewals',(select eligible from renewal),'renewed',(select renewed from renewal)),
 'finance',(select jsonb_build_object('assessedCents',p.assessed,'receivedCents',p.received,'outstandingCents',p.outstanding,'overdueCents',p.overdue,'periodReceivedCents',(select coalesce(sum(b.received),0) from bucket_rows b)) from position p),
 'buckets',(select jsonb_agg(jsonb_build_object('from',b.start_day,'to',b.end_day,'leads',b.leads,'starts',b.starts,'cancellations',b.cancellations,'activeClients',b.active_clients,'receivedCents',b.received) order by b.start_day) from bucket_rows b)
 ) into result;
 perform app_private.business_manager_v1(o,u,false);
 return result;
end;$f$;
create function public.aura_analytics_business_v1(o uuid,u uuid,days integer)
returns jsonb language sql security invoker set search_path='' as $f$select app_private.analytics_business_v1(o,u,days);$f$;
revoke all on function app_private.analytics_business_v1(uuid,uuid,integer),public.aura_analytics_business_v1(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function app_private.analytics_business_v1(uuid,uuid,integer),public.aura_analytics_business_v1(uuid,uuid,integer) to authenticated;
