-- REVIEW ONLY: internal storage transaction, not a public writer.
-- Caller must independently authenticate, authorize, resolve trusted source snapshots
-- and recompute using the pinned engine before invoking. No production grants.
create table app_private.nutrition_snapshot_receipt_v2(
 request_id uuid primary key,organization_id uuid not null,client_id uuid not null,
 user_id uuid,kind text not null check(kind in ('recipe-snapshot','plan-snapshot','plan-consumption-snapshot')),
 document_id uuid not null,revision integer not null check(revision>=1),
 snapshot_sha text not null check(snapshot_sha ~ '^[0-9a-f]{64}$'),
 command_sha text not null check(command_sha ~ '^[0-9a-f]{64}$'),
 recorded_at timestamptz not null default statement_timestamp(),
 check((kind='plan-consumption-snapshot')=(user_id is not null)),
 foreign key(client_id,organization_id) references public.clients(id,organization_id)
);
alter table app_private.nutrition_snapshot_receipt_v2 enable row level security;
revoke all on app_private.nutrition_snapshot_receipt_v2 from public,anon,authenticated;
create trigger nutrition_snapshot_receipt_immutable_v2 before update or delete on app_private.nutrition_snapshot_receipt_v2 for each row execute function app_private.nutrition_snapshot_append_only_v2();
create function app_private.nutrition_snapshot_commit_v2(
 p_request uuid,p_org uuid,p_client uuid,p_user uuid,p_expected integer,p_sha text,p_json text
) returns jsonb
language plpgsql security invoker set search_path='' set lock_timeout='5s' as $fn$
declare b jsonb;i jsonb;k text;doc uuid;rev integer;parent text;head_rev integer;head_sha text;
 fp text;r app_private.nutrition_snapshot_receipt_v2%rowtype;
begin
 if p_request is null or p_org is null or p_client is null or p_expected is null or p_expected not between 0 and 2147483646
 or p_sha is null or p_sha !~ '^[0-9a-f]{64}$' or p_json is null or octet_length(p_json) not between 2 and 1000000
 or p_sha<>encode(sha256(convert_to(p_json,'UTF8')),'hex') then raise exception using errcode='22023',message='Invalid snapshot command';end if;
 b:=p_json::jsonb;i:=b->'input';k:=b->>'kind';
 if b->>'schemaVersion' is distinct from '2' or jsonb_typeof(i) is distinct from 'object'
 or k is null or k not in ('recipe-snapshot','plan-snapshot','plan-consumption-snapshot')
 or i->>'organizationId' is distinct from p_org::text or i->>'clientId' is distinct from p_client::text
 or i->>'userId' is distinct from p_user::text or (k='plan-consumption-snapshot')<>(p_user is not null)
 or (case when k='recipe-snapshot' then b->>'engine' is distinct from 'aura-preparation-2026-12-08-v1' else b->>'engine' is distinct from 'aura-plan-2026-12-08-v1' end)
 then raise exception using errcode='22023',message='Snapshot scope or engine mismatch';end if;
 doc:=(case k when 'recipe-snapshot' then i->>'recipeId' when 'plan-snapshot' then i->>'planId' else i->>'entryId' end)::uuid;
 rev:=(i->>'revision')::integer;parent:=i->>'parentSha';
 if doc is null or rev is distinct from p_expected+1 or not ((rev=1 and parent is null) or (rev>1 and parent is not null and parent ~ '^[0-9a-f]{64}$')) then
  raise exception using errcode='22023',message='Invalid revision command';end if;
 -- All callers of this candidate use request lock then scoped document lock.
 -- Never lock a client's personal-plan row for a professional browser.
 perform pg_advisory_xact_lock(hashtextextended('aura-v2-request:'||p_request::text,0));
 perform pg_advisory_xact_lock(hashtextextended('aura-v2-document:'||p_org::text||':'||p_client::text||':'||coalesce(p_user::text,'-')||':'||k||':'||doc::text,0));
 perform 1 from public.clients where id=p_client and organization_id=p_org and archived_at is null for share;
 if not found then raise exception using errcode='42501',message='Client unavailable';end if;
 if p_user is not null then
  perform 1 from public.client_users where organization_id=p_org and client_id=p_client and user_id=p_user and revoked_at is null for share;
  if not found then raise exception using errcode='42501',message='Personal link unavailable';end if;
  perform 1 from auth.users where id=p_user and email_confirmed_at is not null for share;
  if not found then raise exception using errcode='42501',message='Personal account unavailable';end if;
 end if;
 fp:=encode(sha256(convert_to(jsonb_build_array(p_org,p_client,p_user,p_expected,k,doc,p_sha)::text,'UTF8')),'hex');
 select * into r from app_private.nutrition_snapshot_receipt_v2 where request_id=p_request;
 if found then
  if r.command_sha<>fp then raise exception using errcode='PT409',message='Snapshot request conflict';end if;
  return jsonb_build_object('requestId',p_request,'snapshotSha',r.snapshot_sha,'revision',r.revision,'replayed',true);
 end if;
 if k='recipe-snapshot' then
  select revision,snapshot_sha into head_rev,head_sha from app_private.nutrition_recipe_snapshot_v2 where organization_id=p_org and client_id=p_client and recipe_id=doc order by revision desc limit 1;
 elsif k='plan-snapshot' then
  select revision,snapshot_sha into head_rev,head_sha from app_private.nutrition_plan_snapshot_v2 where organization_id=p_org and client_id=p_client and plan_id=doc order by revision desc limit 1;
 else
  select revision,snapshot_sha into head_rev,head_sha from app_private.nutrition_plan_consumption_snapshot_v2 where organization_id=p_org and client_id=p_client and user_id=p_user and entry_id=doc order by revision desc limit 1;
 end if;
 if coalesce(head_rev,0)<>p_expected or head_sha is distinct from parent then raise exception using errcode='PT409',message='Snapshot revision conflict';end if;
 if k='recipe-snapshot' then
  insert into app_private.nutrition_recipe_snapshot_v2 values(p_org,p_client,doc,rev,nullif(p_expected,0),parent,p_sha,p_json);
 elsif k='plan-snapshot' then
  insert into app_private.nutrition_plan_snapshot_v2 values(p_org,p_client,doc,rev,nullif(p_expected,0),parent,p_sha,p_json);
 else
  -- Storage only: this branch MUST NOT be exposed until publication/delivery,
  -- explicit consent, historical access and actor/session checks are implemented.
  insert into app_private.nutrition_plan_consumption_snapshot_v2 values(p_org,p_client,p_user,doc,rev,nullif(p_expected,0),parent,p_sha,p_json,i->>'planSha',(i->>'mealId')::uuid,(i->>'optionId')::uuid,(b#>>'{recipe,recipeId}')::uuid,(b#>>'{recipe,revision}')::integer,b#>>'{recipe,snapshotSha}');
 end if;
 insert into app_private.nutrition_snapshot_receipt_v2(request_id,organization_id,client_id,user_id,kind,document_id,revision,snapshot_sha,command_sha)
 values(p_request,p_org,p_client,p_user,k,doc,rev,p_sha,fp);
 return jsonb_build_object('requestId',p_request,'snapshotSha',p_sha,'revision',rev,'replayed',false);
 exception when unique_violation then raise exception using errcode='PT409',message='Snapshot revision or receipt conflict';
end;$fn$;
revoke all on function app_private.nutrition_snapshot_commit_v2(uuid,uuid,uuid,uuid,integer,text,text) from public,anon,authenticated;
