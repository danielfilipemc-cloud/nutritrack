-- REVIEW ONLY. Staff-internal supplement; existing assessment sharing never
-- automatically exposes this additional health-related data. No app grants.
create table app_private.assessment_context_versions_v1(
 organization_id uuid not null,client_id uuid not null,assessment_id uuid not null,revision integer not null check(revision between 1 and 1000000),
 parent_revision bigint not null check(parent_revision>0),body jsonb not null,actor_id uuid not null references auth.users(id),
 request_id uuid not null unique,command_sha text not null check(command_sha ~ '^[0-9a-f]{64}$'),recorded_at timestamptz not null default statement_timestamp(),
 primary key(organization_id,client_id,assessment_id,revision),
 foreign key(client_id,organization_id) references public.clients(id,organization_id),
 foreign key(assessment_id,organization_id) references public.assessments(id,organization_id),
 check(jsonb_typeof(body)='object' and body->'contractVersion' is not distinct from '1'::jsonb
 and body->'scope' is not distinct from jsonb_build_object('organizationId',organization_id,'clientId',client_id)
 and body->>'assessmentId' is not distinct from assessment_id::text and body->'assessmentRevision' is not distinct from to_jsonb(parent_revision)
 and body->'revision' is not distinct from to_jsonb(revision))
);
alter table app_private.assessment_context_versions_v1 enable row level security;
revoke all on app_private.assessment_context_versions_v1 from public,anon,authenticated;
create function app_private.assessment_context_immutable_v1() returns trigger language plpgsql security invoker set search_path='' as $fn$begin
 raise exception using errcode='55000',message='Assessment context history is append-only';
end;$fn$;
create trigger assessment_context_immutable before update or delete on app_private.assessment_context_versions_v1 for each row execute function app_private.assessment_context_immutable_v1();
-- Existing assessment capability, not generic admin or training/recovery capability.
-- Owner-side service must independently authenticate the actor and enforce MFA.
create function app_private.assessment_context_allowed_v1(p_org uuid,p_client uuid,p_actor uuid,p_write boolean)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select p_write is not null and exists(select 1 from public.clients c
 join public.client_assignments a on (a.organization_id,a.client_id)=(c.organization_id,c.id)
 join public.staff_capabilities s on (s.organization_id,s.user_id)=(a.organization_id,a.user_id)
 join public.organization_members m on (m.organization_id,m.user_id)=(a.organization_id,a.user_id)
 join auth.users u on u.id=a.user_id
 where c.organization_id=p_org and c.id=p_client and a.user_id=p_actor and u.email_confirmed_at is not null and s.module='assessments'
 and (not p_write or (s.can_write and c.archived_at is null)))
 and not exists(select 1 from app_private.organization_security where organization_id=p_org and require_sensitive_aal2);
$fn$;
create function app_private.assessment_context_parent_matches_v1(p_body jsonb,p public.assessments,p_exact boolean)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select p_exact is not null and p.id is not null and p.superseded_at is null and p.assessed_on<=app_private.business_today()
 and p_body->>'assessmentId'=p.id::text and p_body->>'day'=p.assessed_on::text
 and p_body->'scope'=jsonb_build_object('organizationId',p.organization_id,'clientId',p.client_id)
 and p_body->'values'=jsonb_build_object('weight_kg',p.weight_kg,'height_cm',p.height_cm,'waist_cm',p.waist_cm)
 and (case when p_exact then p_body->'assessmentRevision'=to_jsonb(p.revision)
 else jsonb_typeof(p_body->'assessmentRevision')='number' and (p_body->>'assessmentRevision')::numeric between 1 and p.revision end);
$fn$;
-- Defense in depth: strict method/composition shape and numeric bounds.
create function app_private.assessment_context_fields_v1(b jsonb)
returns boolean language plpgsql immutable security invoker set search_path='' as $fn$
declare k text;m jsonb;c jsonb;n jsonb;v jsonb;
begin
 if jsonb_typeof(b) is distinct from 'object' or not b ?& array['contractVersion','scope','assessmentId','assessmentRevision','day','values','methods','composition','revision']
 or b-array['contractVersion','scope','assessmentId','assessmentRevision','day','values','methods','composition','revision']<>'{}'::jsonb then return false;end if;
 v:=b->'values';m:=b->'methods';c:=b->'composition';
 if jsonb_typeof(v) is distinct from 'object' or jsonb_typeof(m) is distinct from 'object'
 or not v ?& array['weight_kg','height_cm','waist_cm'] or v-array['weight_kg','height_cm','waist_cm']<>'{}'::jsonb
 or not m ?& array['weight_kg','height_cm','waist_cm'] or m-array['weight_kg','height_cm','waist_cm']<>'{}'::jsonb then return false;end if;
 foreach k in array array['weight_kg','height_cm','waist_cm'] loop
  n:=m->k;if n='null'::jsonb then continue;end if;
  if v->k='null'::jsonb or jsonb_typeof(n) is distinct from 'object' or not n ?& array['method','device','protocol','conditions']
  or n-array['method','device','protocol','conditions']<>'{}'::jsonb
  or jsonb_typeof(n->'method') is distinct from 'string' or jsonb_typeof(n->'conditions') is distinct from 'string'
  or n->>'conditions' not in ('followed','different','unknown')
  or (case k when 'weight_kg' then n->>'method'<>'scale' when 'height_cm' then n->>'method'<>'stadiometer' else n->>'method' not in ('waist-midpoint','waist-umbilicus','waist-other') end)
  or jsonb_typeof(n->'device') is distinct from 'string' or length(btrim(n->>'device')) not between 1 and 100
  or jsonb_typeof(n->'protocol') is distinct from 'string' or length(btrim(n->>'protocol')) not between 1 and 100 then return false;end if;
 end loop;
 if c='null'::jsonb then return true;end if;
 if jsonb_typeof(c) is distinct from 'object' or not c ?& array['method','device','protocol','conditions','bodyFatPct','fatMassKg','fatFreeMassKg','leanSoftTissueKg']
 or c-array['method','device','protocol','conditions','bodyFatPct','fatMassKg','fatFreeMassKg','leanSoftTissueKg']<>'{}'::jsonb
 or jsonb_typeof(c->'method') is distinct from 'string' or c->>'method' not in ('bia','dxa')
 or jsonb_typeof(c->'conditions') is distinct from 'string' or c->>'conditions' not in ('followed','different','unknown')
 or jsonb_typeof(c->'device') is distinct from 'string' or length(btrim(c->>'device')) not between 1 and 100
 or jsonb_typeof(c->'protocol') is distinct from 'string' or length(btrim(c->>'protocol')) not between 1 and 100
 or (c->>'method'='bia' and c->'leanSoftTissueKg'<>'null'::jsonb) or (c->>'method'='dxa' and c->'fatFreeMassKg'<>'null'::jsonb)
 or (c->'bodyFatPct'='null'::jsonb and c->'fatMassKg'='null'::jsonb and c->'fatFreeMassKg'='null'::jsonb and c->'leanSoftTissueKg'='null'::jsonb) then return false;end if;
 foreach k in array array['bodyFatPct','fatMassKg','fatFreeMassKg','leanSoftTissueKg'] loop
  n:=c->k;if n='null'::jsonb then continue;end if;
  if jsonb_typeof(n) is distinct from 'number' or (n::text)::numeric<=0 or (n::text)::numeric>(case when k='bodyFatPct' then 99.99 else 500 end)
  or round((n::text)::numeric,2)<>(n::text)::numeric then return false;end if;
 end loop;return true;
exception when data_exception then return false;
end;$fn$;
create function app_private.assessment_context_save_v1(p_org uuid,p_client uuid,p_actor uuid,p_assessment uuid,p_request uuid,p_expected integer,p_body jsonb)
returns jsonb language plpgsql security invoker set search_path='' set lock_timeout='5s' as $fn$
declare p public.assessments%rowtype;previous app_private.assessment_context_versions_v1%rowtype;head integer;digest text;
begin
 if p_org is null or p_client is null or p_actor is null or p_assessment is null or p_request is null or p_expected is null or p_expected not between 0 and 999999
 or p_body is null or octet_length(p_body::text)>16384 or not app_private.assessment_context_fields_v1(p_body)
 or p_body->'contractVersion' is distinct from '1'::jsonb or p_body->'revision' is distinct from to_jsonb(p_expected+1) then raise exception using errcode='22023',message='Invalid assessment context';end if;
 perform 1 from public.organizations where id=p_org for update;
 perform 1 from public.clients where id=p_client and organization_id=p_org and archived_at is null for share;
 perform 1 from public.organization_members where organization_id=p_org and user_id=p_actor for share;
 perform 1 from public.client_assignments where organization_id=p_org and client_id=p_client and user_id=p_actor for share;
 perform 1 from public.staff_capabilities where organization_id=p_org and user_id=p_actor and module='assessments' and can_write for share;
 perform 1 from auth.users where id=p_actor and email_confirmed_at is not null for share;
 if not app_private.assessment_context_allowed_v1(p_org,p_client,p_actor,true) then raise exception using errcode='42501',message='Assessment context access denied';end if;
 perform pg_advisory_xact_lock(hashtextextended('assessment-context-request:'||p_request::text,0));
 digest:=encode(sha256(convert_to(jsonb_build_array(p_org,p_client,p_actor,p_assessment,p_request,p_expected,p_body)::text,'UTF8')),'hex');
 select * into previous from app_private.assessment_context_versions_v1 where request_id=p_request;
 if found then
  if previous.command_sha<>digest then raise exception using errcode='PT409',message='Assessment context request conflict';end if;
  return jsonb_build_object('requestId',p_request,'revision',previous.revision,'replayed',true);
 end if;
 select * into p from public.assessments where organization_id=p_org and client_id=p_client and id=p_assessment for share;
 if not found or app_private.assessment_context_parent_matches_v1(p_body,p,true) is distinct from true then raise exception using errcode='PT409',message='Assessment parent changed';end if;
 select coalesce(max(revision),0) into head from app_private.assessment_context_versions_v1 where organization_id=p_org and client_id=p_client and assessment_id=p_assessment;
 if head<>p_expected then raise exception using errcode='PT409',message='Assessment context revision conflict';end if;
 insert into app_private.assessment_context_versions_v1(organization_id,client_id,assessment_id,revision,parent_revision,body,actor_id,request_id,command_sha)
 values(p_org,p_client,p_assessment,head+1,p.revision,p_body,p_actor,p_request,digest);
 return jsonb_build_object('requestId',p_request,'revision',head+1,'replayed',false);
exception when unique_violation then raise exception using errcode='PT409',message='Assessment context conflict';
end;$fn$;
create function app_private.assessment_context_read_v1(p_org uuid,p_client uuid,p_actor uuid,p_assessment uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare p public.assessments%rowtype;v jsonb;
begin
 if not app_private.assessment_context_allowed_v1(p_org,p_client,p_actor,false) then raise exception using errcode='42501',message='Assessment context access denied';end if;
 select * into p from public.assessments where organization_id=p_org and client_id=p_client and id=p_assessment and superseded_at is null;
 if not found then return null;end if;
 select body into v from app_private.assessment_context_versions_v1 where organization_id=p_org and client_id=p_client and assessment_id=p_assessment order by revision desc limit 1;
 if not found or app_private.assessment_context_parent_matches_v1(v,p,false) is distinct from true then return null;end if;
 return v;
end;$fn$;
revoke all on function app_private.assessment_context_immutable_v1(),app_private.assessment_context_allowed_v1(uuid,uuid,uuid,boolean),app_private.assessment_context_parent_matches_v1(jsonb,public.assessments,boolean),app_private.assessment_context_fields_v1(jsonb),app_private.assessment_context_save_v1(uuid,uuid,uuid,uuid,uuid,integer,jsonb),app_private.assessment_context_read_v1(uuid,uuid,uuid,uuid) from public,anon,authenticated;
-- No student read, no new API, no migration, no automatic sharing.
