-- REVIEW ONLY. Requires nutrition-plan-offer-v1.sql. No data or grant widening
-- on underlying tables. The professional may rediscover only their own offers.
-- No student receipt, acceptance, personal revision, plan, diary or feedback.
create function app_private.nutrition_offer_recipients_v1(p_org uuid,p_client uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare a uuid:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,true);result jsonb;
begin
 select coalesce(jsonb_agg(jsonb_build_object('recipientId',q.user_id,'emailHint',q.hint,'linkedAt',q.linked_at) order by q.user_id),'[]'::jsonb) into result from (
  select l.user_id,l.linked_at,
  case when u.email is null or position('@' in u.email)<=1 then null
  else left(split_part(u.email,'@',1),1)||'***@'||left(split_part(u.email,'@',2),1)||'***' end hint
  from public.client_users l join auth.users u on u.id=l.user_id
  where l.organization_id=p_org and l.client_id=p_client and l.user_id<>a and l.revoked_at is null
  and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp())
  order by l.user_id limit 26
 ) q;
 if jsonb_array_length(result)>25 then raise exception using errcode='54000',message='Assisted recipient review required';end if;
 return jsonb_build_object('recipients',result);
end;$fn$;
create function app_private.nutrition_offer_staff_list_v1(p_org uuid,p_client uuid,p_actor uuid,p_after uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare a uuid:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,true);result jsonb;
begin
 select coalesce(jsonb_agg(jsonb_build_object('offerId',q.id,'recipientId',q.recipient,'documentId',q.document_id,
 'documentRevision',q.document_revision,'requestId',q.request_id,'createdAt',q.created_at,'cancelled',q.cancelled,'sourceAvailable',q.source_available) order by q.id),'[]'::jsonb)
 into result from (
  select o.id,o.recipient,o.document_id,o.document_revision,o.request_id,o.created_at,
  exists(select 1 from app_private.nutrition_plan_offer_cancellations_v1 c where c.offer_id=o.id) cancelled,
  h.published_revision is not distinct from o.document_revision source_available
  from app_private.nutrition_plan_offers_v1 o join public.nutrition_documents h on h.id=o.document_id
  where o.organization_id=p_org and o.client_id=p_client and o.actor=a and (p_after is null or o.id>p_after)
  order by o.id limit 21
 ) q;
 return jsonb_build_object('offers',case when jsonb_array_length(result)>20 then result-20 else result end,
 'nextCursor',case when jsonb_array_length(result)>20 then result->19->>'offerId' else null end);
end;$fn$;
create function public.aura_nutrition_offer_recipients_v1(p_org uuid,p_client uuid,p_actor uuid)
returns jsonb language sql security invoker set search_path='' as $fn$select app_private.nutrition_offer_recipients_v1(p_org,p_client,p_actor);$fn$;
create function public.aura_nutrition_offer_staff_list_v1(p_org uuid,p_client uuid,p_actor uuid,p_after uuid default null)
returns jsonb language sql security invoker set search_path='' as $fn$select app_private.nutrition_offer_staff_list_v1(p_org,p_client,p_actor,p_after);$fn$;
revoke all on function app_private.nutrition_offer_recipients_v1(uuid,uuid,uuid),public.aura_nutrition_offer_recipients_v1(uuid,uuid,uuid),app_private.nutrition_offer_staff_list_v1(uuid,uuid,uuid,uuid),public.aura_nutrition_offer_staff_list_v1(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.nutrition_offer_recipients_v1(uuid,uuid,uuid),public.aura_nutrition_offer_recipients_v1(uuid,uuid,uuid),app_private.nutrition_offer_staff_list_v1(uuid,uuid,uuid,uuid),public.aura_nutrition_offer_staff_list_v1(uuid,uuid,uuid,uuid) to authenticated;

-- Read-only recovery after a lost network acknowledgement. Not a new write.
create function app_private.nutrition_offer_request_status_v1(p_org uuid,p_client uuid,p_actor uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare a uuid:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,true);result jsonb;
begin
 select jsonb_build_object('offerId',o.id,'recipientId',o.recipient,'documentId',o.document_id,'documentRevision',o.document_revision)
 into result from app_private.nutrition_plan_offers_v1 o where o.organization_id=p_org and o.client_id=p_client and o.actor=a and o.request_id=p_request;
 return result;
end;$fn$;
create function app_private.nutrition_offer_decision_status_v1(p_org uuid,p_client uuid,p_actor uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare a uuid:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,false);result jsonb;
begin
 select jsonb_build_object('offerId',r.offer_id,'operation',r.operation,'personalRevision',r.personal_revision,'expectedRevision',r.expected_revision)
 into result from app_private.nutrition_plan_offer_receipts_v1 r
 join app_private.nutrition_plan_offers_v1 o on o.id=r.offer_id and o.organization_id=r.organization_id and o.client_id=r.client_id and o.recipient=r.recipient
 join public.client_users l on l.organization_id=o.organization_id and l.client_id=o.client_id and l.user_id=o.recipient and l.linked_at=o.linked_at and l.revoked_at is null
 where r.organization_id=p_org and r.client_id=p_client and r.recipient=a and r.request_id=p_request;
 return result;
end;$fn$;
create function public.aura_nutrition_offer_request_status_v1(p_org uuid,p_client uuid,p_actor uuid,p_request uuid)
returns jsonb language sql security invoker set search_path='' as $fn$select app_private.nutrition_offer_request_status_v1(p_org,p_client,p_actor,p_request);$fn$;
create function public.aura_nutrition_offer_decision_status_v1(p_org uuid,p_client uuid,p_actor uuid,p_request uuid)
returns jsonb language sql security invoker set search_path='' as $fn$select app_private.nutrition_offer_decision_status_v1(p_org,p_client,p_actor,p_request);$fn$;
revoke all on function app_private.nutrition_offer_request_status_v1(uuid,uuid,uuid,uuid),public.aura_nutrition_offer_request_status_v1(uuid,uuid,uuid,uuid),app_private.nutrition_offer_decision_status_v1(uuid,uuid,uuid,uuid),public.aura_nutrition_offer_decision_status_v1(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.nutrition_offer_request_status_v1(uuid,uuid,uuid,uuid),public.aura_nutrition_offer_request_status_v1(uuid,uuid,uuid,uuid),app_private.nutrition_offer_decision_status_v1(uuid,uuid,uuid,uuid),public.aura_nutrition_offer_decision_status_v1(uuid,uuid,uuid,uuid) to authenticated;
