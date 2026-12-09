-- REVIEW ONLY. Apply to a disposable database after training-native-v1,
-- recovery-personal-v1 and reviewed participant daily-session candidates.
-- Never apply automatically to a hosted project. No table privileges added.
-- Actor is ALWAYS auth.uid(); p_expected_user is an equality check, not an actor.
create function app_private.student_module_actor_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_write boolean)
returns uuid language plpgsql stable security invoker set search_path='' as $fn$
declare actor uuid:=auth.uid();
begin
 if actor is null or actor is distinct from p_expected_user
 or not coalesce(app_private.nutrition_self_allowed(p_org,p_client,p_write),false)
 or not exists(select 1 from public.clients c where c.organization_id=p_org and c.id=p_client and c.archived_at is null)
 or not exists(select 1 from auth.users u where u.id=actor and (u.banned_until is null or u.banned_until<=statement_timestamp()))
 then raise exception using errcode='42501',message='Student module access denied';end if;
 return actor;
end;$fn$;

create function app_private.student_training_plans_v1(p_org uuid,p_client uuid,p_expected_user uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare actor uuid:=app_private.student_module_actor_v1(p_org,p_client,p_expected_user,false);ids jsonb;
begin
 select coalesce(jsonb_agg(plan_id order by plan_id),'[]'::jsonb) into ids from (
  select h.plan_id from app_private.training_heads_v1 h
  where h.organization_id=p_org and h.client_id=p_client and (
   exists(select 1 from app_private.training_publications_v1 p where (p.organization_id,p.client_id,p.plan_id,p.publication_revision)=(h.organization_id,h.client_id,h.plan_id,h.active_publication) and p.recipient_user_id=actor)
   or exists(select 1 from app_private.training_executions_v1 e where (e.organization_id,e.client_id,e.plan_id)=(h.organization_id,h.client_id,h.plan_id) and e.student_user_id=actor))
  order by h.plan_id limit 26
 ) visible;
 return jsonb_build_object('planIds',case when jsonb_array_length(ids)>25 then ids-25 else ids end,'hasMore',jsonb_array_length(ids)>25);
end;$fn$;

create function app_private.student_training_read_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_plan uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare actor uuid:=app_private.student_module_actor_v1(p_org,p_client,p_expected_user,false);
begin
 if p_plan is null then raise exception using errcode='22023',message='Missing plan';end if;
 return app_private.training_read_v1(p_org,p_client,actor,p_plan,true);
end;$fn$;

-- Student can ONLY record execution. No arbitrary operation, staff publication,
-- review or draft. The immutable SQL core checks publication, slot matrix,
-- numeric limits, ownership, revision and replay fingerprint.
create function app_private.student_training_record_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_plan uuid,p_request uuid,p_expected integer,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $fn$
declare actor uuid;receipt jsonb;
begin
 perform 1 from public.organizations where id=p_org for update;
 actor:=app_private.student_module_actor_v1(p_org,p_client,p_expected_user,true);
 if p_request is null or p_request='00000000-0000-0000-0000-000000000000'::uuid or p_plan is null
 or p_expected is null or p_expected not between 1 and 1000000
 or p_body is null or jsonb_typeof(p_body) is distinct from 'object' or octet_length(p_body::text)>524288
 or not p_body ?& array['contractVersion','scope','requestId','planId','planRevision','sessionId','performedOn','outcome','note','results']
 or p_body-array['contractVersion','scope','requestId','planId','planRevision','sessionId','performedOn','outcome','note','results']<>'{}'::jsonb
 or p_body->'contractVersion' is distinct from '1'::jsonb
 or p_body->'scope' is distinct from jsonb_build_object('organizationId',p_org,'clientId',p_client)
 or p_body->>'requestId' is distinct from p_request::text or p_body->>'planId' is distinct from p_plan::text
 or not app_private.training_numeric_v1(p_body->'planRevision',1,1000000,0,false)
 or jsonb_typeof(p_body->'sessionId') is distinct from 'string'
 or coalesce(p_body->>'sessionId','') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
 or jsonb_typeof(p_body->'performedOn') is distinct from 'string'
 or coalesce(p_body->>'performedOn','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 or jsonb_typeof(p_body->'note') not in ('null','string')
 or (jsonb_typeof(p_body->'note')='string' and (length(p_body->>'note') not between 1 and 500 or btrim(p_body->>'note')<>p_body->>'note'))
 then raise exception using errcode='22023',message='Invalid student execution';end if;
 receipt:=app_private.training_write_v1(p_org,p_client,actor,p_request,p_plan,'record',p_expected,p_body);
 perform app_private.student_module_actor_v1(p_org,p_client,p_expected_user,true);
 return receipt;
end;$fn$;

create function app_private.student_recovery_day_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_day date)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare actor uuid:=app_private.student_module_actor_v1(p_org,p_client,p_expected_user,false);
begin return app_private.recovery_read_day_v1(p_org,p_client,actor,p_day);end;$fn$;
create function app_private.student_recovery_window_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_end date,p_days integer)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare actor uuid:=app_private.student_module_actor_v1(p_org,p_client,p_expected_user,false);
begin return app_private.recovery_read_window_v1(p_org,p_client,actor,p_end,p_days);end;$fn$;
create function app_private.student_recovery_write_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_day date,p_expected integer,p_request uuid,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $fn$
declare actor uuid;receipt jsonb;
begin
 perform 1 from public.organizations where id=p_org for update;
 actor:=app_private.student_module_actor_v1(p_org,p_client,p_expected_user,true);
 receipt:=app_private.recovery_write_v1(p_org,p_client,actor,p_day,p_expected,p_request,p_body);
 perform app_private.student_module_actor_v1(p_org,p_client,p_expected_user,true);
 return receipt;
end;$fn$;

-- Public invoker wrappers only. Private definer functions enforce exact identity
-- and all own-account checks even if invoked outside these public wrappers.
create function public.aura_student_training_plans_v1(p_org uuid,p_client uuid,p_expected_user uuid) returns jsonb language sql stable security invoker set search_path='' as $fn$select app_private.student_training_plans_v1(p_org,p_client,p_expected_user);$fn$;
create function public.aura_student_training_read_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_plan uuid) returns jsonb language sql stable security invoker set search_path='' as $fn$select app_private.student_training_read_v1(p_org,p_client,p_expected_user,p_plan);$fn$;
create function public.aura_student_training_record_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_plan uuid,p_request uuid,p_expected integer,p_body jsonb) returns jsonb language sql security invoker set search_path='' as $fn$select app_private.student_training_record_v1(p_org,p_client,p_expected_user,p_plan,p_request,p_expected,p_body);$fn$;
create function public.aura_student_recovery_day_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_day date) returns jsonb language sql stable security invoker set search_path='' as $fn$select app_private.student_recovery_day_v1(p_org,p_client,p_expected_user,p_day);$fn$;
create function public.aura_student_recovery_window_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_end date,p_days integer) returns jsonb language sql stable security invoker set search_path='' as $fn$select app_private.student_recovery_window_v1(p_org,p_client,p_expected_user,p_end,p_days);$fn$;
create function public.aura_student_recovery_write_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_day date,p_expected integer,p_request uuid,p_body jsonb) returns jsonb language sql security invoker set search_path='' as $fn$select app_private.student_recovery_write_v1(p_org,p_client,p_expected_user,p_day,p_expected,p_request,p_body);$fn$;

revoke all on function app_private.student_module_actor_v1(uuid,uuid,uuid,boolean) from public,anon,authenticated;
revoke all on function app_private.student_training_plans_v1(uuid,uuid,uuid),
 public.aura_student_training_plans_v1(uuid,uuid,uuid),
 app_private.student_training_read_v1(uuid,uuid,uuid,uuid),
 public.aura_student_training_read_v1(uuid,uuid,uuid,uuid),
 app_private.student_training_record_v1(uuid,uuid,uuid,uuid,uuid,integer,jsonb),
 public.aura_student_training_record_v1(uuid,uuid,uuid,uuid,uuid,integer,jsonb),
 app_private.student_recovery_day_v1(uuid,uuid,uuid,date),
 public.aura_student_recovery_day_v1(uuid,uuid,uuid,date),
 app_private.student_recovery_window_v1(uuid,uuid,uuid,date,integer),
 public.aura_student_recovery_window_v1(uuid,uuid,uuid,date,integer),
 app_private.student_recovery_write_v1(uuid,uuid,uuid,date,integer,uuid,jsonb),
 public.aura_student_recovery_write_v1(uuid,uuid,uuid,date,integer,uuid,jsonb) from public,anon,authenticated;
-- Candidate grants for disposable Auth rehearsal ONLY.
grant execute on function app_private.student_training_plans_v1(uuid,uuid,uuid),
 public.aura_student_training_plans_v1(uuid,uuid,uuid),
 app_private.student_training_read_v1(uuid,uuid,uuid,uuid),
 public.aura_student_training_read_v1(uuid,uuid,uuid,uuid),
 app_private.student_training_record_v1(uuid,uuid,uuid,uuid,uuid,integer,jsonb),
 public.aura_student_training_record_v1(uuid,uuid,uuid,uuid,uuid,integer,jsonb),
 app_private.student_recovery_day_v1(uuid,uuid,uuid,date),
 public.aura_student_recovery_day_v1(uuid,uuid,uuid,date),
 app_private.student_recovery_window_v1(uuid,uuid,uuid,date,integer),
 public.aura_student_recovery_window_v1(uuid,uuid,uuid,date,integer),
 app_private.student_recovery_write_v1(uuid,uuid,uuid,date,integer,uuid,jsonb),
 public.aura_student_recovery_write_v1(uuid,uuid,uuid,date,integer,uuid,jsonb) to authenticated;
