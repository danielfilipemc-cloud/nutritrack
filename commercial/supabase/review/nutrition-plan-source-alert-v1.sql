-- REVIEW ONLY. Install after nutrition-daily-targets-lock-order-v1.sql. No new tables or data.
-- 1. A plan withdrawn for safety stayed marked as withdrawn only until the professional published a
-- correction: the accepted copy was then described as merely superseded. Published history is immutable,
-- so any withdrawal after the accepted publication now keeps the stronger state. Accepting a later
-- publication ends it, because the state always refers to the latest acceptance.
-- 2. The warning was readable only by the delivery panel, which asks for a recent second factor, while the
-- plan itself is also shown under the daily session. The new read answers one question (was the publication
-- behind the plan in use withdrawn?) under exactly the access rule of reading that plan.
-- Fail closed if the installed function is not the reviewed one.
do $source_alert$begin
 if (select encode(sha256(convert_to(prosrc,'UTF8')),'hex') from pg_catalog.pg_proc where oid='app_private.nutrition_offer_accepted_v1(uuid,uuid,uuid)'::regprocedure) is distinct from 'f3661e8116989573d4526bcf2e815db5c5e556f4100c8eafa6c3d14090d1a711'
 then raise exception 'Unexpected accepted reference function: review required';end if;
end;$source_alert$;

create function app_private.nutrition_publication_withdrawn_v1(p_document uuid,p_revision bigint)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select exists(select 1 from public.nutrition_documents h where h.id=p_document and h.published_revision is null)
 or exists(select 1 from public.nutrition_document_versions v where v.document_id=p_document and v.revision>p_revision and v.status='withdrawn');
$fn$;
revoke all on function app_private.nutrition_publication_withdrawn_v1(uuid,bigint) from public,anon,authenticated;

create or replace function app_private.nutrition_offer_accepted_v1(p_org uuid,p_client uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare a uuid:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,false);result jsonb;
begin
 select jsonb_build_object('offerId',o.id,'documentId',o.document_id,'documentRevision',o.document_revision,
  'sourceHash',o.source_hash,'source',v.body,'acceptedRevision',r.personal_revision,
  'isCurrent',r.personal_revision=(select max(p.revision) from app_private.nutrition_personal_plan_versions p where p.organization_id=p_org and p.client_id=p_client and p.personal_user_id=a),
  'sourceAvailable',h.published_revision is not distinct from o.document_revision and app_private.nutrition_offer_authority_v2(o.organization_id,o.client_id,o.actor) and not exists(select 1 from app_private.nutrition_offer_authority_invalidations_v2 i where i.offer_id=o.id) and not exists(select 1 from app_private.nutrition_plan_offer_cancellations_v1 c where c.offer_id=o.id),
  'sourceState',case when app_private.nutrition_publication_withdrawn_v1(o.document_id,o.document_revision) then 'withdrawn'
   when h.published_revision<>o.document_revision then 'superseded'
   when not (app_private.nutrition_offer_authority_v2(o.organization_id,o.client_id,o.actor) and not exists(select 1 from app_private.nutrition_offer_authority_invalidations_v2 i where i.offer_id=o.id)) then 'authority_lost'
   when exists(select 1 from app_private.nutrition_plan_offer_cancellations_v1 c where c.offer_id=o.id) then 'cancelled'
   else 'available' end)
 into result from app_private.nutrition_plan_offer_receipts_v1 r
 join app_private.nutrition_plan_offers_v1 o on o.id=r.offer_id
 join public.client_users l on l.organization_id=o.organization_id and l.client_id=o.client_id and l.user_id=o.recipient and l.linked_at=o.linked_at and l.revoked_at is null
 join public.nutrition_documents h on h.id=o.document_id
 join public.nutrition_document_versions v on v.document_id=o.document_id and v.revision=o.document_revision and v.status='published'
 where r.organization_id=p_org and r.client_id=p_client and r.recipient=a and r.operation='accept'
 order by r.personal_revision desc limit 1;
 return result;
end;$fn$;

create function app_private.student_plan_source_alert_v1(p_org uuid,p_client uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare head_status text;o app_private.nutrition_plan_offers_v1%rowtype;
begin
 if not app_private.nutrition_self_allowed(p_org,p_client,false) then raise exception using errcode='42501',message='Access denied';end if;
 select p.status into head_status from app_private.nutrition_personal_plan_versions p
 where p.organization_id=p_org and p.client_id=p_client and p.personal_user_id=auth.uid() order by p.revision desc limit 1;
 -- The link date is deliberately not compared: a plan kept from an earlier link is still shown to its owner.
 select x.* into o from app_private.nutrition_plan_offer_receipts_v1 r join app_private.nutrition_plan_offers_v1 x on x.id=r.offer_id
 where r.organization_id=p_org and r.client_id=p_client and r.recipient=auth.uid() and r.operation='accept' order by r.personal_revision desc limit 1;
 return jsonb_build_object('scope',jsonb_build_object('organizationId',p_org,'clientId',p_client,'userId',auth.uid()),
  'sourceWithdrawn',coalesce(head_status='available' and o.id is not null and app_private.nutrition_publication_withdrawn_v1(o.document_id,o.document_revision),false));
end;$fn$;
create function public.aura_student_plan_source_alert_v1(p_org uuid,p_client uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$select app_private.student_plan_source_alert_v1(p_org,p_client);$fn$;
revoke all on function app_private.student_plan_source_alert_v1(uuid,uuid),public.aura_student_plan_source_alert_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.student_plan_source_alert_v1(uuid,uuid),public.aura_student_plan_source_alert_v1(uuid,uuid) to authenticated;
