-- REVIEW ONLY: requires the prepared personal session fixture and training review SQL.
-- One bounded operational page; no personal nutrition, Recovery, composition,
-- goal text, execution notes or private student data in this projection.
create function app_private.professional_360_v1(p_org uuid,p_expected_user uuid,p_search text,p_after uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=auth.uid();claims jsonb:=coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
 today date:=app_private.business_today();items jsonb;more boolean;cursor_id uuid;
begin
 if actor is null or actor is distinct from p_expected_user
 or not exists(select 1 from public.organization_members m join auth.users u on u.id=m.user_id where m.organization_id=p_org and m.user_id=actor and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp()))
 or coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$' then raise exception using errcode='42501',message='Dashboard access denied';end if;
 if (claims->>'exp')::bigint<=extract(epoch from statement_timestamp()) then raise exception using errcode='42501',message='Dashboard access denied';end if;
 perform app_private.require_aal2_session();
 if p_search is null or length(p_search)>160 or p_search ~ '[[:cntrl:]]' then raise exception using errcode='22023',message='Invalid search';end if;
 with page as materialized (
  select c.id,c.full_name from public.clients c
  where c.organization_id=p_org and c.archived_at is null and (p_after is null or c.id>p_after)
   and app_private.can_access_client(p_org,c.id,'profile',false)
   and (p_search='' or strpos(lower(c.full_name),lower(p_search))>0)
  order by c.id limit 26
 ), flags as materialized (
  select p.*,
   app_private.can_access_client(p_org,p.id,'assessments',false) as assessments,
   app_private.can_access_client(p_org,p.id,'followup',false) as followup,
   app_private.can_access_client(p_org,p.id,'schedule',false) as schedule,
   app_private.training_actor_allowed_v1(p_org,p.id,actor,false,false) as training,
   app_private.nutrition_allowed(p_org,p.id,false) as nutrition
  from page p
 ), projections as (
  select f.id,jsonb_build_object('id',f.id,'name',f.full_name,
   'assessment',case when f.assessments then jsonb_build_object('latestDay',(select max(a.assessed_on) from public.assessments a where a.organization_id=p_org and a.client_id=f.id and a.superseded_at is null and a.assessed_on<=today)) else null end,
   'followup',case when f.followup then jsonb_build_object(
    'nextReview',(select n.next_review from public.client_followups n where n.organization_id=p_org and n.client_id=f.id and n.status='active'),
    'activeGoals',(select count(*) from public.client_objectives g where g.organization_id=p_org and g.client_id=f.id and g.state='active'),
    'overdueGoals',(select count(*) from public.client_objectives g where g.organization_id=p_org and g.client_id=f.id and g.state='active' and g.due_on<today)) else null end,
   'training',case when f.training then jsonb_build_object(
    'publishedPlans',(select count(*) from app_private.training_heads_v1 h join app_private.training_publications_v1 p on (p.organization_id,p.client_id,p.plan_id,p.publication_revision)=(h.organization_id,h.client_id,h.plan_id,h.active_publication) join public.client_users l on l.organization_id=p.organization_id and l.client_id=p.client_id and l.user_id=p.recipient_user_id and l.revoked_at is null where h.organization_id=p_org and h.client_id=f.id),
    'unreviewedExecutions',(select count(*) from app_private.training_executions_v1 e where e.organization_id=p_org and e.client_id=f.id and not exists(select 1 from app_private.training_reviews_v1 r where (r.organization_id,r.client_id,r.plan_id,r.execution_id)=(e.organization_id,e.client_id,e.plan_id,e.request_id)))) else null end,
   'nutrition',coalesce(f.nutrition,false),'schedule',coalesce(f.schedule,false)) item from flags f
 )
 select coalesce(jsonb_agg(item order by id),'[]'::jsonb) into items from projections;
 more:=jsonb_array_length(items)>25;
 if more then items:=items-25;cursor_id:=(items->24->>'id')::uuid;end if;
 return jsonb_build_object('organizationId',p_org,'day',today,'items',items,'nextCursor',cursor_id);
end;$fn$;
create function public.aura_professional_360_v1(p_org uuid,p_expected_user uuid,p_search text,p_after uuid)
returns jsonb language sql security invoker set search_path='' as $fn$select app_private.professional_360_v1(p_org,p_expected_user,p_search,p_after);$fn$;
revoke all on function app_private.professional_360_v1(uuid,uuid,text,uuid),public.aura_professional_360_v1(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function app_private.professional_360_v1(uuid,uuid,text,uuid),public.aura_professional_360_v1(uuid,uuid,text,uuid) to authenticated;
