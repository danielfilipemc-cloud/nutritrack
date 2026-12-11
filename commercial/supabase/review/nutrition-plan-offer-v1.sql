-- REVIEW ONLY: disposable B2B nutrition rehearsal (20 sources prerequisite).
-- Do not promote, deploy or enable flags. No new raw table grants.
-- Staff offers; recipient accepts. Staff never reads/writes personal plans.
create table app_private.nutrition_plan_offers_v1(
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, client_id uuid not null,
 recipient uuid not null references auth.users(id), linked_at timestamptz not null,
 actor uuid not null references auth.users(id), request_id uuid not null,
 document_id uuid not null, document_revision bigint not null,
 source_hash text not null check(source_hash ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default statement_timestamp(),
 unique(organization_id,actor,request_id),
 unique(organization_id,client_id,recipient,linked_at,document_id,document_revision),
 foreign key(document_id,document_revision,organization_id,client_id)
 references public.nutrition_document_versions(document_id,revision,organization_id,client_id)
);
create table app_private.nutrition_plan_offer_cancellations_v1(
 offer_id uuid primary key references app_private.nutrition_plan_offers_v1(id),
 actor uuid not null references auth.users(id), created_at timestamptz not null default statement_timestamp()
);
create table app_private.nutrition_plan_offer_receipts_v1(
 offer_id uuid not null references app_private.nutrition_plan_offers_v1(id),
 organization_id uuid not null,client_id uuid not null,recipient uuid not null,
 request_id uuid not null,operation text not null check(operation in ('accept','withdraw')),
 expected_revision bigint not null check(expected_revision>=0), personal_revision bigint not null,
 created_at timestamptz not null default statement_timestamp(),
 primary key(offer_id,operation),unique(organization_id,client_id,recipient,request_id),
 foreign key(organization_id,client_id,recipient,personal_revision)
 references app_private.nutrition_personal_plan_versions(organization_id,client_id,personal_user_id,revision),
 check(personal_revision=expected_revision+1)
);
do $ddl$ declare n text;begin
 foreach n in array array['nutrition_plan_offers_v1','nutrition_plan_offer_cancellations_v1','nutrition_plan_offer_receipts_v1'] loop
  execute format('alter table app_private.%I enable row level security',n);
  execute format('revoke all on app_private.%I from public,anon,authenticated',n);
  execute format('create trigger immutable before update or delete on app_private.%I for each row execute function app_private.nutrition_immutable()',n);
 end loop;
end;$ddl$;

-- Recent AAL2 is mandatory for offer/accept/withdraw, even if a student has
-- separately opted into daily access. Explicit live session and verified factor.
create function app_private.nutrition_offer_actor_v1(p_org uuid,p_client uuid,p_actor uuid,p_staff boolean)
returns uuid language plpgsql security invoker set search_path='' as $fn$
declare a uuid:=auth.uid();claims jsonb;sid uuid;
begin
 if a is null or a is distinct from p_actor or p_staff is null then raise exception using errcode='42501',message='Plan delivery denied';end if;
 claims:=coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
 if coalesce(claims->>'session_id','') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
 or coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$' or (claims->>'exp')::bigint<=extract(epoch from statement_timestamp())
 then raise exception using errcode='42501',message='Plan delivery denied';end if;
 sid:=(claims->>'session_id')::uuid;
 perform app_private.require_aal2_session();
 if not exists(select 1 from auth.sessions s join auth.users u on u.id=s.user_id join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
  where s.id=sid and s.user_id=a and s.aal::text='aal2' and (s.not_after is null or s.not_after>statement_timestamp())
  and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp()) and f.status='verified' and f.factor_type='totp')
 or not exists(select 1 from public.clients c where c.organization_id=p_org and c.id=p_client and c.archived_at is null)
 or not exists(select 1 from app_private.organization_security s where s.organization_id=p_org and s.require_sensitive_aal2)
 or (p_staff and not coalesce(app_private.nutrition_allowed(p_org,p_client,true),false))
 or (not p_staff and not coalesce(app_private.nutrition_self_allowed(p_org,p_client,true),false))
 then raise exception using errcode='42501',message='Plan delivery denied';end if;
 return a;
end;$fn$;

-- Derive the personal body exclusively from immutable server-side publication.
-- Recipe metadata remains in the source preview; no browser-supplied plan body.
create function app_private.nutrition_offer_projection_v1(p jsonb)
returns jsonb language plpgsql immutable security invoker set search_path='' as $fn$
declare m jsonb;a jsonb;d jsonb;alts jsonb;meals jsonb:='[]';body jsonb;
begin
 for m in select value from jsonb_array_elements(p->'meals') loop
  d:=m->'primary';
  if d->>'source'='recipe' then d:=jsonb_build_object('source','manual','items',d->'snapshot'->'items');end if;
  m:=jsonb_set(m,'{primary}',d);alts:='[]';
  for a in select value from jsonb_array_elements(m->'alternatives') loop
   d:=a->'dish';
   if d->>'source'='recipe' then d:=jsonb_build_object('source','manual','items',d->'snapshot'->'items');end if;
   alts:=alts||jsonb_build_array(jsonb_set(a,'{dish}',d));
  end loop;
  meals:=meals||jsonb_build_array(jsonb_set(m,'{alternatives}',alts));
 end loop;
 body:=app_private.personal_plan_body(jsonb_set(p,'{meals}',meals));
 perform app_private.nutrition_review_document_mass(body);
 return body;
end;$fn$;

create function app_private.nutrition_offer_create_v1(p_org uuid,p_client uuid,p_actor uuid,p_recipient uuid,p_linked_at timestamptz,p_document uuid,p_revision bigint,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $fn$
declare a uuid;link_time timestamptz;source jsonb;o app_private.nutrition_plan_offers_v1%rowtype;
begin
 a:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,true);
 if p_request is null or p_request='00000000-0000-0000-0000-000000000000'::uuid or p_recipient is null or p_recipient=a or p_linked_at is null or p_document is null or p_revision is null or p_revision<1 then raise exception using errcode='22023',message='Invalid offer';end if;
 perform 1 from public.organizations where id=p_org for update;
 a:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,true);
 select l.linked_at into link_time from public.client_users l join auth.users u on u.id=l.user_id
 where l.organization_id=p_org and l.client_id=p_client and l.user_id=p_recipient and l.revoked_at is null and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of l;
 if not found then raise exception using errcode='42501',message='Recipient unavailable';end if;
 if link_time is distinct from p_linked_at then raise exception using errcode='PT409',message='Recipient link changed';end if;
 select * into o from app_private.nutrition_plan_offers_v1 where organization_id=p_org and actor=a and request_id=p_request;
 if found then
  if (o.client_id,o.recipient,o.linked_at,o.document_id,o.document_revision) is distinct from (p_client,p_recipient,link_time,p_document,p_revision) then raise exception using errcode='PT409',message='Request conflict';end if;
  return jsonb_build_object('offerId',o.id,'replayed',true);
 end if;
 select v.body into source from public.nutrition_documents h join public.nutrition_document_versions v on v.document_id=h.id and v.revision=h.published_revision
 where h.id=p_document and h.organization_id=p_org and h.client_id=p_client and h.kind='plan' and h.published_revision=p_revision and v.status='published' for share of h;
 if not found then raise exception using errcode='PT409',message='Publication unavailable';end if;
 perform app_private.nutrition_offer_projection_v1(source);
 a:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,true);
 insert into app_private.nutrition_plan_offers_v1(organization_id,client_id,recipient,linked_at,actor,request_id,document_id,document_revision,source_hash)
 values(p_org,p_client,p_recipient,link_time,a,p_request,p_document,p_revision,encode(sha256(convert_to(source::text,'UTF8')),'hex')) returning * into o;
 return jsonb_build_object('offerId',o.id,'replayed',false);
exception when unique_violation then raise exception using errcode='PT409',message='Offer already exists or request conflict';
end;$fn$;

create function app_private.nutrition_offer_cancel_v1(p_org uuid,p_client uuid,p_actor uuid,p_offer uuid)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $fn$
declare a uuid;
begin
 a:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,true);
 perform 1 from public.organizations where id=p_org for update;
 a:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,true);
 if not exists(select 1 from app_private.nutrition_plan_offers_v1 where id=p_offer and organization_id=p_org and client_id=p_client and actor=a) then raise exception using errcode='42501',message='Offer unavailable';end if;
 insert into app_private.nutrition_plan_offer_cancellations_v1(offer_id,actor) values(p_offer,a) on conflict(offer_id) do nothing;
 -- Identical response whether or not a personal copy exists; no acceptance leak.
 return jsonb_build_object('offerId',p_offer,'cancelled',true);
end;$fn$;

create function app_private.nutrition_offer_read_v1(p_org uuid,p_client uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare a uuid:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,false);result jsonb;
begin
 select jsonb_build_object('offerId',o.id,'documentId',o.document_id,'documentRevision',o.document_revision,
  'sourceHash',o.source_hash,'source',v.body,'personalBody',app_private.nutrition_offer_projection_v1(v.body))
 into result from app_private.nutrition_plan_offers_v1 o
 join public.client_users l on l.organization_id=o.organization_id and l.client_id=o.client_id and l.user_id=o.recipient and l.linked_at=o.linked_at and l.revoked_at is null
 join public.nutrition_documents h on h.id=o.document_id and h.published_revision=o.document_revision
 join public.nutrition_document_versions v on v.document_id=o.document_id and v.revision=o.document_revision and v.status='published'
 where o.organization_id=p_org and o.client_id=p_client and o.recipient=a
 and not exists(select 1 from app_private.nutrition_plan_offer_cancellations_v1 c where c.offer_id=o.id)
 and not exists(select 1 from app_private.nutrition_plan_offer_receipts_v1 r where r.offer_id=o.id and r.operation='accept')
 order by o.created_at desc,o.id limit 1;
 return result;
end;$fn$;

-- Student owns both accept and withdrawal. Withdrawal only if the accepted
-- revision is still current; a subsequent personal edit is never overwritten.
create function app_private.nutrition_offer_decide_v1(p_org uuid,p_client uuid,p_actor uuid,p_offer uuid,p_request uuid,p_operation text,p_expected bigint,p_source_hash text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $fn$
declare a uuid;o app_private.nutrition_plan_offers_v1%rowtype;r app_private.nutrition_plan_offer_receipts_v1%rowtype;source jsonb;head bigint;accepted bigint;link_time timestamptz;new_revision bigint;
begin
 a:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,false);
 if p_request is null or p_request='00000000-0000-0000-0000-000000000000'::uuid or p_offer is null or p_operation is null or p_operation not in ('accept','withdraw') or p_expected is null or p_expected not between 0 and 9007199254740990 or p_source_hash is null or p_source_hash !~ '^[a-f0-9]{64}$' then raise exception using errcode='22023',message='Invalid decision';end if;
 perform 1 from public.organizations where id=p_org for update;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_client::text||':'||a::text,0));
 a:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,false);
 select linked_at into link_time from public.client_users where organization_id=p_org and client_id=p_client and user_id=a and revoked_at is null for share;
 if not found then raise exception using errcode='42501',message='Offer unavailable';end if;
 select * into o from app_private.nutrition_plan_offers_v1 where id=p_offer and organization_id=p_org and client_id=p_client and recipient=a and linked_at=link_time;
 if not found then raise exception using errcode='42501',message='Offer unavailable';end if;
 if o.source_hash<>p_source_hash then raise exception using errcode='PT409',message='Source revision conflict';end if;
 select * into r from app_private.nutrition_plan_offer_receipts_v1 where organization_id=p_org and client_id=p_client and recipient=a and request_id=p_request;
 if found then
  if (r.offer_id,r.operation,r.expected_revision) is distinct from (p_offer,p_operation,p_expected) then raise exception using errcode='PT409',message='Request conflict';end if;
  return jsonb_build_object('offerId',p_offer,'operation',p_operation,'personalRevision',r.personal_revision,'replayed',true);
 end if;
 select coalesce(max(revision),0) into head from app_private.nutrition_personal_plan_versions where organization_id=p_org and client_id=p_client and personal_user_id=a;
 if head<>p_expected then raise exception using errcode='PT409',message='Personal revision conflict';end if;
 if p_operation='accept' then
  if exists(select 1 from app_private.nutrition_plan_offer_cancellations_v1 where offer_id=p_offer) or exists(select 1 from app_private.nutrition_plan_offer_receipts_v1 where offer_id=p_offer and operation='accept') then raise exception using errcode='PT409',message='Offer unavailable';end if;
  select v.body into source from public.nutrition_documents h join public.nutrition_document_versions v on v.document_id=h.id and v.revision=h.published_revision
   where h.id=o.document_id and h.organization_id=p_org and h.client_id=p_client and h.kind='plan' and h.published_revision=o.document_revision and v.status='published' for share of h;
  if not found or encode(sha256(convert_to(source::text,'UTF8')),'hex')<>o.source_hash then raise exception using errcode='PT409',message='Publication unavailable';end if;
  source:=app_private.nutrition_offer_projection_v1(source);
 else
  select personal_revision into accepted from app_private.nutrition_plan_offer_receipts_v1 where offer_id=p_offer and operation='accept';
  if not found or accepted<>head then raise exception using errcode='PT409',message='Accepted copy is not current';end if;
  source:=null;
 end if;
 a:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,false);
 new_revision:=head+1;
 insert into app_private.nutrition_personal_plan_versions(organization_id,client_id,personal_user_id,revision,status,body,source_label,reason)
 values(p_org,p_client,a,new_revision,case when p_operation='accept' then 'available' else 'withdrawn' end,source,'Plano profissional aceite — revisão '||o.document_revision,case when p_operation='accept' then 'Aceitação explícita do aluno' else 'Retirada explícita pelo aluno' end);
 insert into app_private.nutrition_plan_offer_receipts_v1(offer_id,organization_id,client_id,recipient,request_id,operation,expected_revision,personal_revision)
 values(p_offer,p_org,p_client,a,p_request,p_operation,p_expected,new_revision);
 return jsonb_build_object('offerId',p_offer,'operation',p_operation,'personalRevision',new_revision,'replayed',false);
exception when unique_violation then raise exception using errcode='PT409',message='Decision conflict';
end;$fn$;

-- Student-only recovery of the last accepted source, including original frozen
-- recipe metadata. It is not a claim that the current personal copy is unchanged
-- or that the professional publication remains active.
create function app_private.nutrition_offer_accepted_v1(p_org uuid,p_client uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare a uuid:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,false);result jsonb;
begin
 select jsonb_build_object('offerId',o.id,'documentId',o.document_id,'documentRevision',o.document_revision,
  'sourceHash',o.source_hash,'source',v.body,'acceptedRevision',r.personal_revision,
  'isCurrent',r.personal_revision=(select max(p.revision) from app_private.nutrition_personal_plan_versions p where p.organization_id=p_org and p.client_id=p_client and p.personal_user_id=a),
  'sourceAvailable',h.published_revision is not distinct from o.document_revision and not exists(select 1 from app_private.nutrition_plan_offer_cancellations_v1 c where c.offer_id=o.id))
 into result from app_private.nutrition_plan_offer_receipts_v1 r
 join app_private.nutrition_plan_offers_v1 o on o.id=r.offer_id
 join public.client_users l on l.organization_id=o.organization_id and l.client_id=o.client_id and l.user_id=o.recipient and l.linked_at=o.linked_at and l.revoked_at is null
 join public.nutrition_documents h on h.id=o.document_id
 join public.nutrition_document_versions v on v.document_id=o.document_id and v.revision=o.document_revision and v.status='published'
 where r.organization_id=p_org and r.client_id=p_client and r.recipient=a and r.operation='accept'
 order by r.personal_revision desc limit 1;
 return result;
end;$fn$;
create function public.aura_nutrition_offer_accepted_v1(p_org uuid,p_client uuid,p_actor uuid) returns jsonb language sql security invoker set search_path='' as $fn$select app_private.nutrition_offer_accepted_v1(p_org,p_client,p_actor);$fn$;
revoke all on function app_private.nutrition_offer_accepted_v1(uuid,uuid,uuid),public.aura_nutrition_offer_accepted_v1(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.nutrition_offer_accepted_v1(uuid,uuid,uuid),public.aura_nutrition_offer_accepted_v1(uuid,uuid,uuid) to authenticated;

create function public.aura_nutrition_offer_create_v1(p_org uuid,p_client uuid,p_actor uuid,p_recipient uuid,p_linked_at timestamptz,p_document uuid,p_revision bigint,p_request uuid) returns jsonb language sql security invoker set search_path='' as $$select app_private.nutrition_offer_create_v1(p_org,p_client,p_actor,p_recipient,p_linked_at,p_document,p_revision,p_request);$$;
create function public.aura_nutrition_offer_cancel_v1(p_org uuid,p_client uuid,p_actor uuid,p_offer uuid) returns jsonb language sql security invoker set search_path='' as $$select app_private.nutrition_offer_cancel_v1(p_org,p_client,p_actor,p_offer);$$;
create function public.aura_nutrition_offer_read_v1(p_org uuid,p_client uuid,p_actor uuid) returns jsonb language sql security invoker set search_path='' as $$select app_private.nutrition_offer_read_v1(p_org,p_client,p_actor);$$;
create function public.aura_nutrition_offer_decide_v1(p_org uuid,p_client uuid,p_actor uuid,p_offer uuid,p_request uuid,p_operation text,p_expected bigint,p_source_hash text) returns jsonb language sql security invoker set search_path='' as $$select app_private.nutrition_offer_decide_v1(p_org,p_client,p_actor,p_offer,p_request,p_operation,p_expected,p_source_hash);$$;
revoke all on function app_private.nutrition_offer_actor_v1(uuid,uuid,uuid,boolean),app_private.nutrition_offer_projection_v1(jsonb) from public,anon,authenticated;
do $acl$ declare sig text;ns text;begin
 foreach sig in array array['nutrition_offer_create_v1(uuid,uuid,uuid,uuid,timestamptz,uuid,bigint,uuid)','nutrition_offer_cancel_v1(uuid,uuid,uuid,uuid)','nutrition_offer_read_v1(uuid,uuid,uuid)','nutrition_offer_decide_v1(uuid,uuid,uuid,uuid,uuid,text,bigint,text)'] loop
  foreach ns in array array['app_private.','public.aura_'] loop
   execute 'revoke all on function '||ns||sig||' from public,anon,authenticated';
   execute 'grant execute on function '||ns||sig||' to authenticated';
  end loop;
 end loop;
end;$acl$;
