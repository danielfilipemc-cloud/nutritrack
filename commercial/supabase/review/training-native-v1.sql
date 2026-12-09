-- REVIEW ONLY. Disposable synthetic PostgreSQL/PGlite; no migration or hosted execution.
-- Owner-side trusted service candidate. App roles receive no table or RPC access.
-- Validated TrainingWriteV1 is required. Actor is supplied by a trusted service,
-- not by an untrusted browser; live Auth/MFA/consent verification remains mandatory.
create table app_private.training_capabilities_v1(
 organization_id uuid not null,user_id uuid not null,can_write boolean not null,
 primary key(organization_id,user_id),
 foreign key(organization_id,user_id) references public.organization_members(organization_id,user_id) on delete cascade
);
create table app_private.training_heads_v1(
 organization_id uuid not null,client_id uuid not null,plan_id uuid not null,
 state_revision integer not null check(state_revision between 1 and 1000000),
 draft_revision integer not null check(draft_revision between 1 and state_revision),
 active_publication integer check(active_publication between 1 and state_revision),
 primary key(organization_id,client_id,plan_id),
 foreign key(client_id,organization_id) references public.clients(id,organization_id)
);
create table app_private.training_versions_v1(
 organization_id uuid not null,client_id uuid not null,plan_id uuid not null,revision integer not null check(revision between 1 and 1000000),
 body jsonb not null,author_id uuid not null references auth.users(id),recorded_at timestamptz not null default statement_timestamp(),
 primary key(organization_id,client_id,plan_id,revision),
 foreign key(organization_id,client_id,plan_id) references app_private.training_heads_v1(organization_id,client_id,plan_id),
 check(jsonb_typeof(body)='object' and body->'contractVersion' is not distinct from '1'::jsonb
 and body->>'catalogVersion' is not distinct from 'aura-training-2026-12-09-v1'
 and body->'scope' is not distinct from jsonb_build_object('organizationId',organization_id,'clientId',client_id)
 and body->>'planId' is not distinct from plan_id::text and body->'revision' is not distinct from to_jsonb(revision)
 and jsonb_typeof(body->'sessions') is not distinct from 'array')
);
alter table app_private.training_heads_v1 add foreign key(organization_id,client_id,plan_id,draft_revision)
 references app_private.training_versions_v1(organization_id,client_id,plan_id,revision) deferrable initially deferred;
create table app_private.training_publications_v1(
 organization_id uuid not null,client_id uuid not null,plan_id uuid not null,publication_revision integer not null check(publication_revision>0),
 plan_revision integer not null,recipient_user_id uuid not null references auth.users(id),author_id uuid not null references auth.users(id),
 published_at timestamptz not null default statement_timestamp(),
 primary key(organization_id,client_id,plan_id,publication_revision),
 unique(organization_id,client_id,plan_id,publication_revision,plan_revision,recipient_user_id),
 foreign key(organization_id,client_id,plan_id,plan_revision) references app_private.training_versions_v1(organization_id,client_id,plan_id,revision)
);
alter table app_private.training_heads_v1 add foreign key(organization_id,client_id,plan_id,active_publication)
 references app_private.training_publications_v1(organization_id,client_id,plan_id,publication_revision);
create table app_private.training_executions_v1(
 request_id uuid primary key,organization_id uuid not null,client_id uuid not null,plan_id uuid not null,
 publication_revision integer not null,plan_revision integer not null,student_user_id uuid not null,
 body jsonb not null,recorded_at timestamptz not null default statement_timestamp(),
 unique(organization_id,client_id,plan_id,request_id),
 foreign key(organization_id,client_id,plan_id,publication_revision,plan_revision,student_user_id)
 references app_private.training_publications_v1(organization_id,client_id,plan_id,publication_revision,plan_revision,recipient_user_id),
 check(jsonb_typeof(body)='object' and body->'contractVersion' is not distinct from '1'::jsonb
 and body->'scope' is not distinct from jsonb_build_object('organizationId',organization_id,'clientId',client_id)
 and body->>'planId' is not distinct from plan_id::text and body->'planRevision' is not distinct from to_jsonb(plan_revision)
 and body->>'requestId' is not distinct from request_id::text and jsonb_typeof(body->'results') is not distinct from 'array')
);
create table app_private.training_reviews_v1(
 organization_id uuid not null,client_id uuid not null,plan_id uuid not null,execution_id uuid not null,
 reviewer_id uuid not null references auth.users(id),feedback text check(feedback is null or length(btrim(feedback)) between 1 and 500),
 reviewed_at timestamptz not null default statement_timestamp(),
 primary key(organization_id,client_id,plan_id,execution_id),
 foreign key(organization_id,client_id,plan_id,execution_id) references app_private.training_executions_v1(organization_id,client_id,plan_id,request_id)
);
create table app_private.training_receipts_v1(
 request_id uuid primary key,organization_id uuid not null,client_id uuid not null,plan_id uuid not null,actor_id uuid not null references auth.users(id),
 command_sha text not null check(command_sha ~ '^[0-9a-f]{64}$'),result jsonb not null,recorded_at timestamptz not null default statement_timestamp(),
 foreign key(organization_id,client_id,plan_id) references app_private.training_heads_v1(organization_id,client_id,plan_id)
);
create index training_execution_scope_v1 on app_private.training_executions_v1(organization_id,client_id,plan_id,student_user_id,recorded_at,request_id);
create function app_private.training_immutable_v1() returns trigger language plpgsql security invoker set search_path='' as $fn$begin
 raise exception using errcode='55000',message='Training history is append-only';
end;$fn$;
do $guard$declare n text;begin
 foreach n in array array['training_capabilities_v1','training_heads_v1','training_versions_v1','training_publications_v1','training_executions_v1','training_reviews_v1','training_receipts_v1'] loop
  execute format('alter table app_private.%I enable row level security',n);
  execute format('revoke all on app_private.%I from public,anon,authenticated',n);
  if n not in ('training_capabilities_v1','training_heads_v1') then
   execute format('create trigger training_immutable before update or delete on app_private.%I for each row execute function app_private.training_immutable_v1()',n);
  end if;
 end loop;
end;$guard$;
create function app_private.training_actor_allowed_v1(p_org uuid,p_client uuid,p_actor uuid,p_student boolean,p_write boolean)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select p_student is not null and p_write is not null and exists(select 1 from public.clients c where c.id=p_client and c.organization_id=p_org and c.archived_at is null)
 and exists(select 1 from auth.users u where u.id=p_actor and u.email_confirmed_at is not null)
 and (case when p_student then exists(select 1 from public.client_users u where u.organization_id=p_org and u.client_id=p_client and u.user_id=p_actor and u.revoked_at is null)
 else exists(select 1 from app_private.training_capabilities_v1 c join public.client_assignments a using(organization_id,user_id)
 join public.organization_members m using(organization_id,user_id)
 where c.organization_id=p_org and c.user_id=p_actor and a.client_id=p_client and (not p_write or c.can_write)) end);
$fn$;
create function app_private.training_numeric_v1(v jsonb,lo numeric,hi numeric,places integer,allow_null boolean)
returns boolean language sql immutable security invoker set search_path='' as $fn$
 select case when v='null'::jsonb then allow_null when jsonb_typeof(v)='number' then (v::text)::numeric between lo and hi and (v::text)::numeric=round((v::text)::numeric,places) else false end;
$fn$;
-- Structural defense: match the exact expected matrix and units, not only a
-- client-supplied result count. Catalog/plan validation is also done by TS.
create function app_private.training_results_valid_v1(p_plan jsonb,p_execution jsonb)
returns boolean language plpgsql immutable security invoker set search_path='' as $fn$
declare s jsonb;expected integer;actual integer;valid integer;distinct_slots integer;
begin
 select value into s from jsonb_array_elements(p_plan->'sessions') where value->>'id'=p_execution->>'sessionId';
 if not found or jsonb_typeof(p_execution->'results') is distinct from 'array'
 or p_execution->>'outcome' is null or p_execution->>'outcome' not in ('completed','partial') then return false;end if;
 with slots as (
  select i->>'id' item_id,r as round_no,side,i->>'mode' mode,i->>'exerciseId' exercise
  from jsonb_array_elements(s->'blocks') b cross join lateral jsonb_array_elements(b->'items') i
  cross join lateral generate_series(1,(b->>'rounds')::int) r
  cross join lateral unnest(case when i->>'counting'='per-side' then array['left','right'] else array['total'] end) side
 ), results as (select value r from jsonb_array_elements(p_execution->'results'))
 select (select count(*) from slots),(select count(*) from results),
 count(*) filter(where jsonb_typeof(r)='object' and r ?& array['itemId','round','side','status','amount','loadKg','rir']
 and r-array['itemId','round','side','status','amount','loadKg','rir']='{}'::jsonb
 and (case when r->>'status'='performed' then app_private.training_numeric_v1(r->'amount',1,case when mode='reps' then 1000 else 3600 end,0,false)
 and app_private.training_numeric_v1(r->'loadKg',0,1000,2,true)
 and (r->'loadKg'='null'::jsonb or exercise not in ('row','wall','march','bird','hip','lat-pulldown'))
 and (case when mode='seconds' then r->'rir'='null'::jsonb else app_private.training_numeric_v1(r->'rir',0,10,0,true) end)
 when r->>'status' in ('skipped','not-recorded') then p_execution->>'outcome'='partial' and r->'amount'='null'::jsonb and r->'loadKg'='null'::jsonb and r->'rir'='null'::jsonb
 else false end)),
 count(distinct (item_id,round_no,side))
 into expected,actual,valid,distinct_slots from slots join results on r->>'itemId'=item_id and r->'round'=to_jsonb(round_no) and r->>'side'=side;
 return expected between 1 and 960 and actual=expected and valid=expected and distinct_slots=expected;
exception when data_exception then return false;
end;$fn$;
create function app_private.training_write_v1(p_org uuid,p_client uuid,p_actor uuid,p_request uuid,p_plan uuid,p_op text,p_expected integer,p_body jsonb)
returns jsonb language plpgsql security invoker set search_path='' set lock_timeout='5s' as $fn$
declare h app_private.training_heads_v1%rowtype;pub app_private.training_publications_v1%rowtype;
 previous app_private.training_receipts_v1%rowtype;version_body jsonb;recipient uuid;execution_id uuid;
 fingerprint text;res jsonb;next_state integer;next_draft integer;student boolean;
begin
 if p_org is null or p_client is null or p_actor is null or p_request is null or p_plan is null
 or p_op is null or p_op not in ('save-draft','publish','withdraw','record','review')
 or (p_op='review' and p_expected is not null) or (p_op<>'review' and (p_expected is null or p_expected not between 0 and 1000000))
 or p_body is null or octet_length(p_body::text)>524288 then raise exception using errcode='22023',message='Invalid training command';end if;
 student:=p_op='record';
 -- Same organization-first lock convention as existing AURA permissions.
 perform 1 from public.organizations where id=p_org for update;
 perform 1 from public.clients where id=p_client and organization_id=p_org and archived_at is null for share;
 perform 1 from auth.users where id=p_actor and email_confirmed_at is not null for share;
 if student then
  perform 1 from public.client_users where organization_id=p_org and client_id=p_client and user_id=p_actor and revoked_at is null for share;
 else
  perform 1 from public.organization_members where organization_id=p_org and user_id=p_actor for share;
  perform 1 from public.client_assignments where organization_id=p_org and client_id=p_client and user_id=p_actor for share;
  perform 1 from app_private.training_capabilities_v1 where organization_id=p_org and user_id=p_actor and can_write for share;
 end if;
 if not app_private.training_actor_allowed_v1(p_org,p_client,p_actor,student,true) then raise exception using errcode='42501',message='Training access denied';end if;
 perform pg_advisory_xact_lock(hashtextextended('training-request:'||p_request::text,0));
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(p_org,p_client,p_actor,p_request,p_plan,p_op,p_expected,p_body)::text,'UTF8')),'hex');
 select * into previous from app_private.training_receipts_v1 where request_id=p_request;
 if found then
  if previous.command_sha<>fingerprint then raise exception using errcode='PT409',message='Request conflict';end if;
  return previous.result||jsonb_build_object('replayed',true);
 end if;
 select * into h from app_private.training_heads_v1 where organization_id=p_org and client_id=p_client and plan_id=p_plan for update;
 if not found and p_op<>'save-draft' then raise exception using errcode='42501',message='Plan unavailable';end if;
 if p_op in ('save-draft','publish','withdraw') then
  if coalesce(h.state_revision,0)<>p_expected or p_expected>=1000000 then raise exception using errcode='PT409',message='Plan state conflict';end if;
  next_state:=p_expected+1;
 end if;
 if p_op='save-draft' then
  next_draft:=coalesce(h.draft_revision,0)+1;
  if jsonb_typeof(p_body) is distinct from 'object' or p_body->'revision' is distinct from to_jsonb(next_draft)
  or p_body->'scope' is distinct from jsonb_build_object('organizationId',p_org,'clientId',p_client) or p_body->>'planId' is distinct from p_plan::text then raise exception using errcode='22023',message='Invalid draft identity';end if;
  if h.plan_id is null then insert into app_private.training_heads_v1 values(p_org,p_client,p_plan,next_state,next_draft,null);
  else update app_private.training_heads_v1 set state_revision=next_state,draft_revision=next_draft where organization_id=p_org and client_id=p_client and plan_id=p_plan;end if;
  insert into app_private.training_versions_v1(organization_id,client_id,plan_id,revision,body,author_id) values(p_org,p_client,p_plan,next_draft,p_body,p_actor);
  res:=jsonb_build_object('stateRevision',next_state,'draftRevision',next_draft,'activePublication',h.active_publication);
 elsif p_op='publish' then
  if jsonb_typeof(p_body) is distinct from 'object' or not p_body ? 'recipientUserId' or p_body-'recipientUserId'<>'{}'::jsonb or jsonb_typeof(p_body->'recipientUserId') is distinct from 'string' then raise exception using errcode='22023',message='Recipient required';end if;
  recipient:=(p_body->>'recipientUserId')::uuid;
  perform 1 from public.client_users where organization_id=p_org and client_id=p_client and user_id=recipient and revoked_at is null for share;
  if not found then raise exception using errcode='42501',message='Recipient unavailable';end if;
  perform 1 from auth.users where id=recipient and email_confirmed_at is not null for share;
  if not found then raise exception using errcode='42501',message='Recipient unavailable';end if;
  if exists(select 1 from app_private.training_publications_v1 where organization_id=p_org and client_id=p_client and plan_id=p_plan and publication_revision=h.active_publication and plan_revision=h.draft_revision and recipient_user_id=recipient) then raise exception using errcode='PT409',message='Already published';end if;
  insert into app_private.training_publications_v1(organization_id,client_id,plan_id,publication_revision,plan_revision,recipient_user_id,author_id)
  values(p_org,p_client,p_plan,next_state,h.draft_revision,recipient,p_actor);
  update app_private.training_heads_v1 set state_revision=next_state,active_publication=next_state where organization_id=p_org and client_id=p_client and plan_id=p_plan;
  res:=jsonb_build_object('stateRevision',next_state,'draftRevision',h.draft_revision,'activePublication',next_state);
 elsif p_op='withdraw' then
  if p_body<>'null'::jsonb or h.active_publication is null then raise exception using errcode='PT409',message='No active publication';end if;
  update app_private.training_heads_v1 set state_revision=next_state,active_publication=null where organization_id=p_org and client_id=p_client and plan_id=p_plan;
  res:=jsonb_build_object('stateRevision',next_state,'draftRevision',h.draft_revision,'activePublication',null);
 elsif p_op='record' then
  if h.active_publication is distinct from p_expected then raise exception using errcode='PT409',message='Publication changed';end if;
  select * into pub from app_private.training_publications_v1 where organization_id=p_org and client_id=p_client and plan_id=p_plan and publication_revision=h.active_publication and recipient_user_id=p_actor;
  if not found then raise exception using errcode='42501',message='Publication unavailable';end if;
  select body into version_body from app_private.training_versions_v1 where organization_id=p_org and client_id=p_client and plan_id=p_plan and revision=pub.plan_revision;
  if jsonb_typeof(p_body) is distinct from 'object' or p_body->'planRevision' is distinct from to_jsonb(pub.plan_revision)
   or p_body->>'performedOn' is null or (p_body->>'performedOn')::date not between (version_body->>'from')::date and (version_body->>'to')::date
   or (p_body->>'performedOn')::date>(statement_timestamp() at time zone 'Europe/Lisbon')::date
   or not app_private.training_results_valid_v1(version_body,p_body) then raise exception using errcode='22023',message='Invalid execution';end if;
  insert into app_private.training_executions_v1(request_id,organization_id,client_id,plan_id,publication_revision,plan_revision,student_user_id,body)
  values(p_request,p_org,p_client,p_plan,p_expected,pub.plan_revision,p_actor,p_body);
  res:=jsonb_build_object('executionId',p_request,'publicationRevision',p_expected,'planRevision',pub.plan_revision);
 else
  if jsonb_typeof(p_body) is distinct from 'object' or not p_body ?& array['executionId','feedback'] or p_body-array['executionId','feedback']<>'{}'::jsonb
  or jsonb_typeof(p_body->'executionId') is distinct from 'string' or jsonb_typeof(p_body->'feedback') not in ('null','string') then raise exception using errcode='22023',message='Invalid feedback';end if;
  execution_id:=(p_body->>'executionId')::uuid;
  if not exists(select 1 from app_private.training_executions_v1 e where e.organization_id=p_org and e.client_id=p_client and e.plan_id=p_plan and e.request_id=execution_id) then raise exception using errcode='42501',message='Execution unavailable';end if;
  insert into app_private.training_reviews_v1(organization_id,client_id,plan_id,execution_id,reviewer_id,feedback) values(p_org,p_client,p_plan,execution_id,p_actor,p_body->>'feedback');
  res:=jsonb_build_object('executionId',execution_id,'reviewed',true);
 end if;
 res:=res||jsonb_build_object('requestId',p_request,'operation',p_op,'replayed',false);
 insert into app_private.training_receipts_v1(request_id,organization_id,client_id,plan_id,actor_id,command_sha,result)
 values(p_request,p_org,p_client,p_plan,p_actor,fingerprint,res);
 return res;
exception when unique_violation then raise exception using errcode='PT409',message='Training conflict';
end;$fn$;
-- Separate audience projection. No student access to drafts, staff authors,
-- receipts, capabilities, unrelated students or earlier recipient's results.
create function app_private.training_read_v1(p_org uuid,p_client uuid,p_actor uuid,p_plan uuid,p_student boolean)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare h app_private.training_heads_v1%rowtype;pub app_private.training_publications_v1%rowtype;
 draft jsonb;active jsonb;records jsonb;total bigint;
begin
 if not app_private.training_actor_allowed_v1(p_org,p_client,p_actor,p_student,false) then raise exception using errcode='42501',message='Training access denied';end if;
 select * into h from app_private.training_heads_v1 where organization_id=p_org and client_id=p_client and plan_id=p_plan;
 if not found then return jsonb_build_object('active',null,'executions','[]'::jsonb,'hasMore',false)||case when p_student then '{}'::jsonb else jsonb_build_object('stateRevision',0,'draft',null,'recipientUserId',null,'canWrite',app_private.training_actor_allowed_v1(p_org,p_client,p_actor,false,true)) end;end if;
 select * into pub from app_private.training_publications_v1 where organization_id=p_org and client_id=p_client and plan_id=p_plan and publication_revision=h.active_publication and (not p_student or recipient_user_id=p_actor);
 if found then select body into active from app_private.training_versions_v1 where organization_id=p_org and client_id=p_client and plan_id=p_plan and revision=pub.plan_revision;end if;
 if not p_student then select body into draft from app_private.training_versions_v1 where organization_id=p_org and client_id=p_client and plan_id=p_plan and revision=h.draft_revision;end if;
 select count(*) into total from app_private.training_executions_v1 e where e.organization_id=p_org and e.client_id=p_client and e.plan_id=p_plan and (not p_student or e.student_user_id=p_actor);
 select coalesce(jsonb_agg(x.entry order by x.recorded_at desc,x.request_id desc),'[]'::jsonb) into records from (
  select e.recorded_at,e.request_id,jsonb_build_object('publicationRevision',e.publication_revision,'execution',e.body,'plan',v.body,
  'review',case when r.execution_id is null then null else jsonb_build_object('feedback',r.feedback,'reviewedAt',r.reviewed_at) end) entry
  from app_private.training_executions_v1 e join app_private.training_versions_v1 v on (v.organization_id,v.client_id,v.plan_id,v.revision)=(e.organization_id,e.client_id,e.plan_id,e.plan_revision)
  left join app_private.training_reviews_v1 r on (r.organization_id,r.client_id,r.plan_id,r.execution_id)=(e.organization_id,e.client_id,e.plan_id,e.request_id)
  where e.organization_id=p_org and e.client_id=p_client and e.plan_id=p_plan and (not p_student or e.student_user_id=p_actor)
  order by e.recorded_at desc,e.request_id desc limit 50
 ) x;
 return jsonb_build_object('active',case when active is null then null else jsonb_build_object('publicationRevision',pub.publication_revision,'plan',active) end,'executions',records,'hasMore',total>50)
 ||case when p_student then '{}'::jsonb else jsonb_build_object('stateRevision',h.state_revision,'draft',draft,'recipientUserId',pub.recipient_user_id,'canWrite',app_private.training_actor_allowed_v1(p_org,p_client,p_actor,false,true)) end;
end;$fn$;
revoke all on function app_private.training_immutable_v1(),app_private.training_actor_allowed_v1(uuid,uuid,uuid,boolean,boolean),app_private.training_numeric_v1(jsonb,numeric,numeric,integer,boolean),app_private.training_results_valid_v1(jsonb,jsonb),app_private.training_write_v1(uuid,uuid,uuid,uuid,uuid,text,integer,jsonb),app_private.training_read_v1(uuid,uuid,uuid,uuid,boolean) from public,anon,authenticated;
-- No service_role grant, no public wrapper. No permission-management UI or
-- production actor binding; explicit capability is seeded only in local tests.
