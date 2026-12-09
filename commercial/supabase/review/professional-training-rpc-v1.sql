-- REVIEW ONLY. Disposable DB after training-native-v1 and participant policy fixtures.
-- No automatic migration or hosted execution. No new table grants.
create function app_private.professional_training_actor_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_write boolean)
returns uuid language plpgsql security invoker set search_path='' as $fn$
declare actor uuid:=auth.uid();claims jsonb:=coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
begin
 if actor is null or actor is distinct from p_expected_user
 or not coalesce(app_private.training_actor_allowed_v1(p_org,p_client,actor,false,p_write),false)
 or coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$'
 or (claims->>'exp')::bigint<=extract(epoch from statement_timestamp())
 or not exists(select 1 from auth.users u where u.id=actor and (u.banned_until is null or u.banned_until<=statement_timestamp()))
 then raise exception using errcode='42501',message='Training professional access denied';end if;
 -- New professional module always requires recent MFA, even if a tenant has not
 -- opted into the legacy policy. Student daily consent does not extend to staff.
 perform app_private.require_aal2_session();
 return actor;
end;$fn$;
create function app_private.training_exact_keys_v1(v jsonb,k text[]) returns boolean language sql immutable security invoker set search_path='' as $fn$
 select coalesce(jsonb_typeof(v)='object' and v ?& k and v-k='{}'::jsonb,false);
$fn$;
create function app_private.training_text_v1(v jsonb,lo integer,hi integer) returns boolean language sql immutable security invoker set search_path='' as $fn$
 select coalesce(jsonb_typeof(v)='string' and length(v#>>'{}') between lo and hi and btrim(v#>>'{}')=v#>>'{}',false);
$fn$;
create function app_private.training_uuid_v1(v jsonb) returns boolean language sql immutable security invoker set search_path='' as $fn$
 select coalesce(jsonb_typeof(v)='string' and (v#>>'{}') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and (v#>>'{}')<>'00000000-0000-0000-0000-000000000000',false);
$fn$;
-- Structural parity with the pinned TS catalog. Invalid envelopes fail before
-- the immutable storage core; no arbitrary nested JSON or invented exercises.
create function app_private.training_plan_valid_v1(p jsonb,p_org uuid,p_client uuid,p_plan uuid)
returns boolean language plpgsql immutable security invoker set search_path='' as $fn$
declare s jsonb;b jsonb;i jsonb;t jsonb;ids text[]:='{}';identifier text;exercise text;mode text;side text;limit_n integer;positions integer:=0;slots integer:=0;rounds integer;d1 date;d2 date;
begin
 if not app_private.training_exact_keys_v1(p,array['contractVersion','catalogVersion','scope','planId','revision','title','from','to','sessions'])
 or p->'contractVersion' is distinct from '1'::jsonb or p->>'catalogVersion' is distinct from 'aura-training-2026-12-09-v1'
 or p->'scope' is distinct from jsonb_build_object('organizationId',p_org,'clientId',p_client) or p->>'planId' is distinct from p_plan::text
 or not app_private.training_uuid_v1(p->'planId') or not app_private.training_numeric_v1(p->'revision',1,1000000,0,false)
 or not app_private.training_text_v1(p->'title',2,120)
 or not app_private.training_text_v1(p->'from',10,10) or not app_private.training_text_v1(p->'to',10,10)
 or p->>'from' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or p->>'to' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 or jsonb_typeof(p->'sessions') is distinct from 'array' then return false;end if;
 d1:=(p->>'from')::date;d2:=(p->>'to')::date;
 if d1<date '2000-01-01' or d2>date '2100-12-31' or d1>d2 or jsonb_array_length(p->'sessions') not between 1 and 6 then return false;end if;
 for s in select value from jsonb_array_elements(p->'sessions') loop
  if not app_private.training_exact_keys_v1(s,array['id','title','blocks']) or not app_private.training_uuid_v1(s->'id') or not app_private.training_text_v1(s->'title',1,80) or jsonb_typeof(s->'blocks') is distinct from 'array' then return false;end if;
  identifier:=s->>'id';if identifier=any(ids) then return false;end if;ids:=array_append(ids,identifier);
  if jsonb_array_length(s->'blocks') not between 1 and 8 then return false;end if;
  for b in select value from jsonb_array_elements(s->'blocks') loop
   if not app_private.training_exact_keys_v1(b,array['id','title','kind','rounds','restSeconds','items']) or not app_private.training_uuid_v1(b->'id') or not app_private.training_text_v1(b->'title',1,80)
   or coalesce(b->>'kind','') not in ('single','circuit') or not app_private.training_numeric_v1(b->'rounds',1,12,0,false) or not app_private.training_numeric_v1(b->'restSeconds',0,3600,0,false) or jsonb_typeof(b->'items') is distinct from 'array' then return false;end if;
   identifier:=b->>'id';if identifier=any(ids) then return false;end if;ids:=array_append(ids,identifier);
   if (b->>'kind'='single' and jsonb_array_length(b->'items')<>1) or (b->>'kind'='circuit' and jsonb_array_length(b->'items') not between 2 and 6) then return false;end if;
   rounds:=(b->>'rounds')::int;
   for i in select value from jsonb_array_elements(b->'items') loop
    if not app_private.training_exact_keys_v1(i,array['id','exerciseId','mode','counting','target','loadKg','rir']) or not app_private.training_uuid_v1(i->'id') then return false;end if;
    identifier:=i->>'id';if identifier=any(ids) then return false;end if;ids:=array_append(ids,identifier);
    exercise:=coalesce(i->>'exerciseId','');mode:=coalesce(i->>'mode','');side:=coalesce(i->>'counting','');
    if exercise not in ('squat','row','wall','step','calf','march','bridge','bird','biceps','overhead','hip','lunge','goblet-squat','rdl','bench-press','lat-pulldown')
    or mode not in ('reps','seconds') or (exercise='march' and mode<>'seconds') or (mode='seconds' and exercise not in ('march','bridge','bird'))
    or side not in ('total','per-side') or (side='per-side' and exercise not in ('step','calf','bird','biceps','hip','lunge')) then return false;end if;
    t:=i->'target';limit_n:=case when mode='reps' then 1000 else 3600 end;
    if not app_private.training_exact_keys_v1(t,array['min','max']) or not app_private.training_numeric_v1(t->'min',1,limit_n,0,false) or not app_private.training_numeric_v1(t->'max',1,limit_n,0,false) then return false;end if;
    if (t->>'min')::numeric>(t->>'max')::numeric or not app_private.training_numeric_v1(i->'loadKg',0,1000,2,true) or not app_private.training_numeric_v1(i->'rir',0,10,0,true)
    or (exercise in ('row','wall','march','bird','hip','lat-pulldown') and i->'loadKg'<>'null'::jsonb) or (mode='seconds' and i->'rir'<>'null'::jsonb) then return false;end if;
    positions:=positions+1;slots:=slots+rounds*case when side='per-side' then 2 else 1 end;
    if positions>80 or slots>960 then return false;end if;
   end loop;
  end loop;
 end loop;
 return true;
exception when data_exception then return false;
end;$fn$;

create function app_private.professional_training_context_v1(p_org uuid,p_client uuid,p_expected_user uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=app_private.professional_training_actor_v1(p_org,p_client,p_expected_user,false);ids jsonb;recipient uuid;can_write boolean;
begin
 can_write:=app_private.training_actor_allowed_v1(p_org,p_client,actor,false,true);
 select coalesce(jsonb_agg(plan_id order by plan_id),'[]'::jsonb) into ids from (select plan_id from app_private.training_heads_v1 where organization_id=p_org and client_id=p_client order by plan_id limit 26) h;
 if can_write then select l.user_id into recipient from public.client_users l join auth.users u on u.id=l.user_id where l.organization_id=p_org and l.client_id=p_client and l.revoked_at is null and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp());end if;
 return jsonb_build_object('planIds',case when jsonb_array_length(ids)>25 then ids-25 else ids end,'hasMore',jsonb_array_length(ids)>25,'canWrite',can_write,'recipientUserId',recipient);
end;$fn$;
create function app_private.professional_training_read_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_plan uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=app_private.professional_training_actor_v1(p_org,p_client,p_expected_user,false);
begin
 if p_plan is null or p_plan='00000000-0000-0000-0000-000000000000'::uuid then raise exception using errcode='22023',message='Invalid plan';end if;
 return app_private.training_read_v1(p_org,p_client,actor,p_plan,false);
end;$fn$;
create function app_private.professional_training_write_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_plan uuid,p_request uuid,p_op text,p_expected integer,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $fn$
declare actor uuid;receipt jsonb;draft jsonb;
begin
 perform 1 from public.organizations where id=p_org for update;
 actor:=app_private.professional_training_actor_v1(p_org,p_client,p_expected_user,true);
 if p_op='withdraw' and p_body is null then p_body:='null'::jsonb;end if;
 if p_op is null or p_op not in ('save-draft','publish','withdraw','review') or p_plan is null or p_plan='00000000-0000-0000-0000-000000000000'::uuid or p_request is null or p_request='00000000-0000-0000-0000-000000000000'::uuid or p_body is null or octet_length(p_body::text)>524288 then raise exception using errcode='22023',message='Invalid professional command';end if;
 if p_op='save-draft' and not app_private.training_plan_valid_v1(p_body,p_org,p_client,p_plan) then raise exception using errcode='22023',message='Invalid plan structure';end if;
 if p_op='publish' then
  if not app_private.training_exact_keys_v1(p_body,array['recipientUserId']) or not app_private.training_uuid_v1(p_body->'recipientUserId') then raise exception using errcode='22023',message='Invalid recipient';end if;
  if not exists(select 1 from public.client_users l join auth.users u on u.id=l.user_id where l.organization_id=p_org and l.client_id=p_client and l.revoked_at is null and l.user_id=(p_body->>'recipientUserId')::uuid and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp())) then raise exception using errcode='42501',message='Recipient unavailable';end if;
  select v.body into draft from app_private.training_heads_v1 h join app_private.training_versions_v1 v on (v.organization_id,v.client_id,v.plan_id,v.revision)=(h.organization_id,h.client_id,h.plan_id,h.draft_revision) where h.organization_id=p_org and h.client_id=p_client and h.plan_id=p_plan;
  if not app_private.training_plan_valid_v1(draft,p_org,p_client,p_plan) then raise exception using errcode='22023',message='Invalid saved draft';end if;
 end if;
 if p_op='withdraw' and p_body<>'null'::jsonb then raise exception using errcode='22023',message='Invalid withdrawal';end if;
 if p_op='review' and (not app_private.training_exact_keys_v1(p_body,array['executionId','feedback']) or not app_private.training_uuid_v1(p_body->'executionId') or (p_body->'feedback'<>'null'::jsonb and not app_private.training_text_v1(p_body->'feedback',1,500))) then raise exception using errcode='22023',message='Invalid feedback';end if;
 receipt:=app_private.training_write_v1(p_org,p_client,actor,p_request,p_plan,p_op,p_expected,p_body);
 perform app_private.professional_training_actor_v1(p_org,p_client,p_expected_user,true);
 return receipt;
end;$fn$;
create function public.aura_professional_training_context_v1(p_org uuid,p_client uuid,p_expected_user uuid) returns jsonb language sql security invoker set search_path='' as $fn$select app_private.professional_training_context_v1(p_org,p_client,p_expected_user);$fn$;
create function public.aura_professional_training_read_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_plan uuid) returns jsonb language sql security invoker set search_path='' as $fn$select app_private.professional_training_read_v1(p_org,p_client,p_expected_user,p_plan);$fn$;
create function public.aura_professional_training_write_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_plan uuid,p_request uuid,p_op text,p_expected integer,p_body jsonb) returns jsonb language sql security invoker set search_path='' as $fn$select app_private.professional_training_write_v1(p_org,p_client,p_expected_user,p_plan,p_request,p_op,p_expected,p_body);$fn$;
revoke all on function app_private.professional_training_actor_v1(uuid,uuid,uuid,boolean),app_private.training_exact_keys_v1(jsonb,text[]),app_private.training_text_v1(jsonb,integer,integer),app_private.training_uuid_v1(jsonb),app_private.training_plan_valid_v1(jsonb,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function app_private.professional_training_context_v1(uuid,uuid,uuid),
 public.aura_professional_training_context_v1(uuid,uuid,uuid),
 app_private.professional_training_read_v1(uuid,uuid,uuid,uuid),
 public.aura_professional_training_read_v1(uuid,uuid,uuid,uuid),
 app_private.professional_training_write_v1(uuid,uuid,uuid,uuid,uuid,text,integer,jsonb),
 public.aura_professional_training_write_v1(uuid,uuid,uuid,uuid,uuid,text,integer,jsonb) from public,anon,authenticated;
grant execute on function app_private.professional_training_context_v1(uuid,uuid,uuid),
 public.aura_professional_training_context_v1(uuid,uuid,uuid),
 app_private.professional_training_read_v1(uuid,uuid,uuid,uuid),
 public.aura_professional_training_read_v1(uuid,uuid,uuid,uuid),
 app_private.professional_training_write_v1(uuid,uuid,uuid,uuid,uuid,text,integer,jsonb),
 public.aura_professional_training_write_v1(uuid,uuid,uuid,uuid,uuid,text,integer,jsonb) to authenticated;
