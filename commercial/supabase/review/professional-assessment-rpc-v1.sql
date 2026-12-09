-- REVIEW ONLY: run after assessment-context-v1 in disposable DB.
-- Replace old rehearsal guard (which rejected MFA-enabled organizations) with
-- exact authenticated actor, assignment, capability and current session check.
-- The old storage cores remain non-executable by browser roles.
create or replace function app_private.assessment_context_allowed_v1(p_org uuid,p_client uuid,p_actor uuid,p_write boolean)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select p_actor=auth.uid() and p_write is not null and app_private.sensitive_session_valid(p_org)
 and exists(select 1 from public.clients c join public.client_assignments a on (a.organization_id,a.client_id)=(c.organization_id,c.id)
 join public.staff_capabilities s on (s.organization_id,s.user_id)=(a.organization_id,a.user_id)
 join public.organization_members m on (m.organization_id,m.user_id)=(a.organization_id,a.user_id)
 join auth.users u on u.id=a.user_id
 where c.organization_id=p_org and c.id=p_client and a.user_id=p_actor and u.email_confirmed_at is not null
 and (u.banned_until is null or u.banned_until<=statement_timestamp()) and s.module='assessments'
 and (not p_write or (s.can_write and c.archived_at is null)));
$fn$;
create function app_private.professional_assessment_actor_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_write boolean)
returns uuid language plpgsql security invoker set search_path='' as $fn$
declare actor uuid:=auth.uid();claims jsonb:=coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
begin
 if actor is null or actor is distinct from p_expected_user
 or not coalesce(app_private.assessment_context_allowed_v1(p_org,p_client,actor,p_write),false)
 or coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$' then raise exception using errcode='42501',message='Assessment access denied';end if;
 if (claims->>'exp')::bigint<=extract(epoch from statement_timestamp()) then raise exception using errcode='42501',message='Assessment access denied';end if;
 perform app_private.require_aal2_session();return actor;
end;$fn$;
create function app_private.assessment_parent_projection_v1(p public.assessments)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select jsonb_build_object('id',p.id,'organization_id',p.organization_id,'client_id',p.client_id,'assessed_on',p.assessed_on,
 'revision',p.revision,'superseded_at',p.superseded_at,'weight_kg',p.weight_kg,'height_cm',p.height_cm,'waist_cm',p.waist_cm);
$fn$;
create function app_private.professional_assessment_read_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_assessment uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=app_private.professional_assessment_actor_v1(p_org,p_client,p_expected_user,false);p public.assessments%rowtype;
begin
 select * into p from public.assessments where organization_id=p_org and client_id=p_client and id=p_assessment and superseded_at is null and assessed_on<=app_private.business_today();
 if not found then raise exception using errcode='42501',message='Assessment unavailable';end if;
 return jsonb_build_object('parent',app_private.assessment_parent_projection_v1(p),'context',app_private.assessment_context_read_v1(p_org,p_client,actor,p_assessment));
end;$fn$;
create function app_private.professional_assessment_list_v1(p_org uuid,p_client uuid,p_expected_user uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=app_private.professional_assessment_actor_v1(p_org,p_client,p_expected_user,false);items jsonb;goals jsonb;more boolean;
begin
 select coalesce(jsonb_agg(jsonb_build_object('parent',app_private.assessment_parent_projection_v1(p.parent),'context',app_private.assessment_context_read_v1(p_org,p_client,actor,p.id)) order by p.assessed_on desc,p.id desc),'[]'::jsonb)
 into items from (select a as parent,a.id,a.assessed_on from public.assessments a where a.organization_id=p_org and a.client_id=p_client and a.superseded_at is null and a.assessed_on<=app_private.business_today() order by a.assessed_on desc,a.id desc limit 26) p;
 more:=jsonb_array_length(items)>25;
 -- Independent Followup capability, never inferred from Assessment.
 if app_private.can_access_client(p_org,p_client,'followup',false) then
 select coalesce(jsonb_agg(to_jsonb(g) order by g.id),'[]'::jsonb) into goals from
 (select id,organization_id,client_id,title,state,revision from public.client_objectives where organization_id=p_org and client_id=p_client and state='active' order by id limit 25) g;
 end if;
 return jsonb_build_object('items',case when more then items-25 else items end,'hasMore',more,'canWrite',coalesce(app_private.assessment_context_allowed_v1(p_org,p_client,actor,true),false),'goals',goals);
end;$fn$;
create function app_private.professional_assessment_save_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_assessment uuid,p_request uuid,p_expected integer,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $fn$
declare actor uuid;receipt jsonb;
begin
 perform 1 from public.organizations where id=p_org for update;
 actor:=app_private.professional_assessment_actor_v1(p_org,p_client,p_expected_user,true);
 if p_request is null or p_request='00000000-0000-0000-0000-000000000000'::uuid or p_assessment is null then raise exception using errcode='22023',message='Invalid assessment command';end if;
 receipt:=app_private.assessment_context_save_v1(p_org,p_client,actor,p_assessment,p_request,p_expected,p_body);
 perform app_private.professional_assessment_actor_v1(p_org,p_client,p_expected_user,true);return receipt;
end;$fn$;
create function public.aura_professional_assessment_list_v1(p_org uuid,p_client uuid,p_expected_user uuid) returns jsonb language sql security invoker set search_path='' as $fn$select app_private.professional_assessment_list_v1(p_org,p_client,p_expected_user);$fn$;
create function public.aura_professional_assessment_read_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_assessment uuid) returns jsonb language sql security invoker set search_path='' as $fn$select app_private.professional_assessment_read_v1(p_org,p_client,p_expected_user,p_assessment);$fn$;
create function public.aura_professional_assessment_save_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_assessment uuid,p_request uuid,p_expected integer,p_body jsonb) returns jsonb language sql security invoker set search_path='' as $fn$select app_private.professional_assessment_save_v1(p_org,p_client,p_expected_user,p_assessment,p_request,p_expected,p_body);$fn$;
revoke all on function app_private.professional_assessment_actor_v1(uuid,uuid,uuid,boolean),app_private.assessment_parent_projection_v1(public.assessments) from public,anon,authenticated;
revoke all on function app_private.professional_assessment_list_v1(uuid,uuid,uuid),
 public.aura_professional_assessment_list_v1(uuid,uuid,uuid),
 app_private.professional_assessment_read_v1(uuid,uuid,uuid,uuid),
 public.aura_professional_assessment_read_v1(uuid,uuid,uuid,uuid),
 app_private.professional_assessment_save_v1(uuid,uuid,uuid,uuid,uuid,integer,jsonb),
 public.aura_professional_assessment_save_v1(uuid,uuid,uuid,uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function app_private.professional_assessment_list_v1(uuid,uuid,uuid),
 public.aura_professional_assessment_list_v1(uuid,uuid,uuid),
 app_private.professional_assessment_read_v1(uuid,uuid,uuid,uuid),
 public.aura_professional_assessment_read_v1(uuid,uuid,uuid,uuid),
 app_private.professional_assessment_save_v1(uuid,uuid,uuid,uuid,uuid,integer,jsonb),
 public.aura_professional_assessment_save_v1(uuid,uuid,uuid,uuid,uuid,integer,jsonb) to authenticated;
