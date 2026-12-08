-- REVIEW ONLY. Trusted operator, no new browser API or privilege grant.
-- Requires professional documents, personal plan reference/changes and reviewed mass checks.
create table app_private.nutrition_assisted_delivery_receipts(
 request_id uuid primary key,organization_id uuid not null,client_id uuid not null,personal_user_id uuid not null,
 source_document_id uuid not null,source_revision bigint not null,personal_revision bigint not null,
 operation text not null check(operation in ('deliver','withdraw')),command_sha text not null check(command_sha ~ '^[0-9a-f]{64}$'),
 source_sha text not null check(source_sha ~ '^[0-9a-f]{64}$'),operator_role text not null,recorded_at timestamptz not null default statement_timestamp(),
 unique(organization_id,client_id,personal_user_id,personal_revision),
 foreign key(source_document_id,source_revision,organization_id,client_id)
 references public.nutrition_document_versions(document_id,revision,organization_id,client_id),
 foreign key(organization_id,client_id,personal_user_id,personal_revision)
 references app_private.nutrition_personal_plan_versions(organization_id,client_id,personal_user_id,revision)
);
alter table app_private.nutrition_assisted_delivery_receipts enable row level security;
revoke all on app_private.nutrition_assisted_delivery_receipts from public,anon,authenticated;
create trigger nutrition_assisted_delivery_immutable before update or delete on app_private.nutrition_assisted_delivery_receipts for each row execute function app_private.nutrition_immutable();
-- Use only the contents already frozen into a published plan version. No lookup
-- of today's recipe, scaling, inference or conversion from V2 components.
create function app_private.nutrition_assisted_dish_v1(p jsonb) returns jsonb
language plpgsql immutable security invoker set search_path='' as $fn$
begin
 if p->>'source'='manual' then return app_private.personal_plan_dish(p);
 elsif p->>'source'='recipe' and app_private.nutrition_keys(p,array['source','recipeId','revision','snapshot']) then
  return app_private.personal_plan_dish(jsonb_build_object('source','manual','items',p#>'{snapshot,items}'));
 end if;
 raise exception using errcode='22023',message='Unsupported frozen dish';
end;$fn$;
create function app_private.nutrition_assisted_projection_v1(p jsonb) returns jsonb
language plpgsql immutable security invoker set search_path='' as $fn$
declare m jsonb;a jsonb;meals jsonb:='[]';alts jsonb;
begin
 perform app_private.nutrition_review_document_mass(p);
 for m in select value from jsonb_array_elements(p->'meals') loop
  alts:='[]';
  for a in select value from jsonb_array_elements(m->'alternatives') loop
   alts:=alts||jsonb_build_array(jsonb_set(a,'{dish}',app_private.nutrition_assisted_dish_v1(a->'dish')));
  end loop;
  meals:=meals||jsonb_build_array(jsonb_set(jsonb_set(m,'{primary}',app_private.nutrition_assisted_dish_v1(m->'primary')),'{alternatives}',alts));
 end loop;
 return app_private.personal_plan_body(jsonb_set(p,'{meals}',meals));
end;$fn$;
-- Explicit assisted action, with an approved operator and exact destination
-- verified outside this function. Do not expose this as a professional RPC.
create function app_private.nutrition_assisted_delivery_v1(
 p_org uuid,p_client uuid,p_user uuid,p_document uuid,p_source_revision bigint,
 p_expected_private_revision bigint,p_request uuid,p_operation text,p_reason text
) returns jsonb
language plpgsql security invoker set search_path='' set lock_timeout='5s' as $fn$
declare h public.nutrition_documents%rowtype;v public.nutrition_document_versions%rowtype;
 previous app_private.nutrition_personal_plan_versions%rowtype;
 r app_private.nutrition_assisted_delivery_receipts%rowtype;
 prior app_private.nutrition_assisted_delivery_receipts%rowtype;
 fingerprint text;source_digest text;projected jsonb;next_rev bigint;
begin
 if p_org is null or p_client is null or p_user is null or p_document is null or p_request is null
 or p_source_revision is null or p_source_revision<2 or p_expected_private_revision is null
 or p_expected_private_revision not between 0 and 9007199254740989
 or p_operation is null or p_operation not in ('deliver','withdraw') then raise exception using errcode='22023',message='Invalid delivery';end if;
 p_reason:=app_private.personal_plan_text(to_jsonb(p_reason),300);
 if length(p_reason)<3 then raise exception using errcode='22023',message='Reason required';end if;
 -- Shared lock order with the personal plan writer; never inspect private data
 -- on behalf of a staff browser session.
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_client::text||':'||p_user::text,0));
 perform 1 from public.client_users where organization_id=p_org and client_id=p_client and user_id=p_user and revoked_at is null for share;
 if not found then raise exception using errcode='42501',message='Destination unavailable';end if;
 perform 1 from public.clients where organization_id=p_org and id=p_client and archived_at is null for share;
 if not found then raise exception using errcode='42501',message='Destination unavailable';end if;
 perform 1 from auth.users where id=p_user and email_confirmed_at is not null for share;
 if not found then raise exception using errcode='42501',message='Destination unavailable';end if;
 perform 1 from app_private.organization_security where organization_id=p_org and require_sensitive_aal2 for share;
 if not found then raise exception using errcode='42501',message='Destination requires MFA policy';end if;
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(p_org,p_client,p_user,p_document,p_source_revision,p_expected_private_revision,p_request,p_operation,p_reason)::text,'UTF8')),'hex');
 select * into r from app_private.nutrition_assisted_delivery_receipts where request_id=p_request;
 if found then
  if r.command_sha<>fingerprint then raise exception using errcode='PT409',message='Delivery request conflict';end if;
  return jsonb_build_object('requestId',p_request,'personalRevision',r.personal_revision,'sourceRevision',r.source_revision,'operation',r.operation,'replayed',true);
 end if;
 select * into previous from app_private.nutrition_personal_plan_versions where organization_id=p_org and client_id=p_client and personal_user_id=p_user order by revision desc limit 1;
 if coalesce(previous.revision,0)<>p_expected_private_revision then raise exception using errcode='PT409',message='Private plan revision conflict';end if;
 if previous.revision is not null then
  select * into prior from app_private.nutrition_assisted_delivery_receipts where organization_id=p_org and client_id=p_client and personal_user_id=p_user and personal_revision=previous.revision;
  -- Do not overwrite or withdraw an adjustment or older assisted reference
  -- without a separate, reviewed consent/reconciliation process.
  if not found then raise exception using errcode='PT409',message='Private plan requires independent reconciliation';end if;
 end if;
 select * into h from public.nutrition_documents where id=p_document and organization_id=p_org and client_id=p_client and kind='plan' for share;
 if not found then raise exception using errcode='42501',message='Source unavailable';end if;
 select * into v from public.nutrition_document_versions where document_id=p_document and revision=p_source_revision and organization_id=p_org and client_id=p_client;
 if not found then raise exception using errcode='42501',message='Source unavailable';end if;
 if p_operation='deliver' then
  if v.status<>'published' or h.published_revision is distinct from p_source_revision then raise exception using errcode='PT409',message='Source publication no longer current';end if;
  if prior.operation='deliver' and prior.source_document_id=p_document and prior.source_revision=p_source_revision then raise exception using errcode='PT409',message='Source already delivered';end if;
  projected:=app_private.nutrition_assisted_projection_v1(v.body);
 else
  if previous.status is distinct from 'available' or prior.operation is distinct from 'deliver' or prior.source_document_id is distinct from p_document
   or v.status<>'withdrawn' or h.current_revision<>p_source_revision or h.published_revision is not null then
   raise exception using errcode='PT409',message='No matching withdrawal';end if;
  projected:=null;
 end if;
 source_digest:=encode(sha256(convert_to(v.body::text,'UTF8')),'hex');next_rev:=p_expected_private_revision+1;
 insert into app_private.nutrition_personal_plan_versions(organization_id,client_id,personal_user_id,revision,status,body,source_label,reason)
 values(p_org,p_client,p_user,next_rev,case when p_operation='deliver' then 'available' else 'withdrawn' end,projected,
 'Plano profissional — publicação assistida, versão de origem '||p_source_revision::text,p_reason);
 insert into app_private.nutrition_assisted_delivery_receipts(request_id,organization_id,client_id,personal_user_id,source_document_id,source_revision,personal_revision,operation,command_sha,source_sha,operator_role)
 values(p_request,p_org,p_client,p_user,p_document,p_source_revision,next_rev,p_operation,fingerprint,source_digest,current_user);
 return jsonb_build_object('requestId',p_request,'personalRevision',next_rev,'sourceRevision',p_source_revision,'operation',p_operation,'replayed',false);
exception when unique_violation then raise exception using errcode='PT409',message='Delivery conflict';
end;$fn$;
revoke all on function app_private.nutrition_assisted_dish_v1(jsonb),app_private.nutrition_assisted_projection_v1(jsonb),app_private.nutrition_assisted_delivery_v1(uuid,uuid,uuid,uuid,bigint,bigint,uuid,text,text) from public,anon,authenticated;
-- No service_role grant, no public wrapper. Actual operator identity and approval
-- must be recorded in the later operational process; current_user is only DB role.
