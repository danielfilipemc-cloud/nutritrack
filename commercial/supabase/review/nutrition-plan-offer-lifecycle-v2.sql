-- REVIEW ONLY: RN-01/RN-02 lifecycle correction candidate, after 22-source rehearsal.
-- Historical blobs and grants are unchanged. No production migration or deployment.
-- Supersession is a staff action independent of student acceptance/withdrawal.
-- Do not infer receipt status from the ability to reissue.
do $ddl$
declare c text; n integer;
begin
 select count(*),min(conname::text) into n,c from pg_catalog.pg_constraint
 where conrelid='app_private.nutrition_plan_offers_v1'::regclass
 and contype='u' and pg_get_constraintdef(oid)='UNIQUE (organization_id, client_id, recipient, linked_at, document_id, document_revision)';
 if n<>1 then raise exception 'Unexpected offer uniqueness constraint';end if;
 execute format('alter table app_private.nutrition_plan_offers_v1 drop constraint %I',c);
end;$ddl$;
create index nutrition_offers_publication_scope_v2 on app_private.nutrition_plan_offers_v1(organization_id,client_id,recipient,linked_at,document_id,document_revision);
create index nutrition_offers_author_scope_v2 on app_private.nutrition_plan_offers_v1(organization_id,actor,client_id);
create table app_private.nutrition_offer_authority_invalidations_v2(
 offer_id uuid primary key references app_private.nutrition_plan_offers_v1(id),
 invalidated_at timestamptz not null default statement_timestamp(),
 reason text not null check(reason='authority_lost')
);
alter table app_private.nutrition_offer_authority_invalidations_v2 enable row level security;
revoke all on app_private.nutrition_offer_authority_invalidations_v2 from public,anon,authenticated;
create trigger immutable before update or delete on app_private.nutrition_offer_authority_invalidations_v2 for each row execute function app_private.nutrition_immutable();

-- Match nutrition_allowed for an arbitrary author, without changing auth.uid().
-- Profile read is implicit for owner/admin; nutrition write and assignment
-- are still required. This is authority, not a check of the author's session.
create function app_private.nutrition_offer_authority_v2(p_org uuid,p_client uuid,p_author uuid)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select exists(
  select 1 from public.organization_members m
  join public.client_assignments a on a.organization_id=m.organization_id and a.user_id=m.user_id
  join public.nutrition_capabilities n on n.organization_id=m.organization_id and n.user_id=m.user_id
  join public.clients c on c.organization_id=a.organization_id and c.id=a.client_id
  where m.organization_id=p_org and m.user_id=p_author and a.client_id=p_client and n.can_write and c.archived_at is null
  and (m.role in ('owner','admin') or exists(select 1 from public.staff_capabilities s
   where s.organization_id=p_org and s.user_id=p_author and s.module='profile'))
 );
$fn$;
revoke all on function app_private.nutrition_offer_authority_v2(uuid,uuid,uuid) from public,anon,authenticated;

-- A lost grant is permanent for old offers, even if the actor later regains
-- authority. Invalidate conservatively after changes to the old authority row.
-- No student receipts are read by this trigger.
create function app_private.nutrition_offer_invalidate_authority_v2()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare before_row jsonb:=to_jsonb(old);scope_client uuid;scope_org uuid;scope_author uuid;
begin
 scope_org:=(before_row->>'organization_id')::uuid;scope_author:=(before_row->>'user_id')::uuid;
 if tg_table_name='client_assignments' then scope_client:=(before_row->>'client_id')::uuid;end if;
 if tg_table_name='staff_capabilities' and before_row->>'module'<>'profile' then return null;end if;
 insert into app_private.nutrition_offer_authority_invalidations_v2(offer_id,reason)
 select o.id,'authority_lost' from app_private.nutrition_plan_offers_v1 o
 where o.organization_id=scope_org and o.actor=scope_author and (scope_client is null or o.client_id=scope_client)
 and not app_private.nutrition_offer_authority_v2(o.organization_id,o.client_id,o.actor)
 on conflict(offer_id) do nothing;
 return null;
end;$fn$;
revoke all on function app_private.nutrition_offer_invalidate_authority_v2() from public,anon,authenticated;
create trigger nutrition_offer_member_authority_v2 after update or delete on public.organization_members for each row execute function app_private.nutrition_offer_invalidate_authority_v2();
create trigger nutrition_offer_assignment_authority_v2 after update or delete on public.client_assignments for each row execute function app_private.nutrition_offer_invalidate_authority_v2();
create trigger nutrition_offer_profile_authority_v2 after update or delete on public.staff_capabilities for each row execute function app_private.nutrition_offer_invalidate_authority_v2();
create trigger nutrition_offer_capability_authority_v2 after update or delete on public.nutrition_capabilities for each row execute function app_private.nutrition_offer_invalidate_authority_v2();
-- Also close any pre-existing orphan offers when installing the review overlay.
insert into app_private.nutrition_offer_authority_invalidations_v2(offer_id,reason)
select o.id,'authority_lost' from app_private.nutrition_plan_offers_v1 o
where not app_private.nutrition_offer_authority_v2(o.organization_id,o.client_id,o.actor)
on conflict(offer_id) do nothing;

create or replace function app_private.nutrition_offer_create_v1(p_org uuid,p_client uuid,p_actor uuid,p_recipient uuid,p_linked_at timestamptz,p_document uuid,p_revision bigint,p_request uuid)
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
 -- Reissue always replaces previous offers of this exact publication/link.
 -- Same action whether pending, accepted or withdrawn by student.
 insert into app_private.nutrition_plan_offer_cancellations_v1(offer_id,actor)
 select old_offer.id,a from app_private.nutrition_plan_offers_v1 old_offer
 where old_offer.organization_id=p_org and old_offer.client_id=p_client and old_offer.recipient=p_recipient
 and old_offer.linked_at=link_time and old_offer.document_id=p_document and old_offer.document_revision=p_revision
 on conflict(offer_id) do nothing;
 insert into app_private.nutrition_plan_offers_v1(organization_id,client_id,recipient,linked_at,actor,request_id,document_id,document_revision,source_hash)
 values(p_org,p_client,p_recipient,link_time,a,p_request,p_document,p_revision,encode(sha256(convert_to(source::text,'UTF8')),'hex')) returning * into o;
 return jsonb_build_object('offerId',o.id,'replayed',false);
exception when unique_violation then raise exception using errcode='PT409',message='Offer already exists or request conflict';
end;$fn$;

create or replace function app_private.nutrition_offer_cancel_v1(p_org uuid,p_client uuid,p_actor uuid,p_offer uuid)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $fn$
declare a uuid;
begin
 a:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,true);
 perform 1 from public.organizations where id=p_org for update;
 a:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,true);
 if not exists(select 1 from app_private.nutrition_plan_offers_v1 where id=p_offer and organization_id=p_org and client_id=p_client) then raise exception using errcode='42501',message='Offer unavailable';end if;
 insert into app_private.nutrition_plan_offer_cancellations_v1(offer_id,actor) values(p_offer,a) on conflict(offer_id) do nothing;
 -- Identical response whether or not a personal copy exists; no acceptance leak.
 return jsonb_build_object('offerId',p_offer,'cancelled',true);
end;$fn$;

create or replace function app_private.nutrition_offer_read_v1(p_org uuid,p_client uuid,p_actor uuid)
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
 and app_private.nutrition_offer_authority_v2(o.organization_id,o.client_id,o.actor) and not exists(select 1 from app_private.nutrition_offer_authority_invalidations_v2 i where i.offer_id=o.id)
 and not exists(select 1 from app_private.nutrition_plan_offer_cancellations_v1 c where c.offer_id=o.id)
 and not exists(select 1 from app_private.nutrition_plan_offer_receipts_v1 r where r.offer_id=o.id and r.operation='accept')
 order by o.created_at desc,o.id limit 1;
 return result;
end;$fn$;

create or replace function app_private.nutrition_offer_decide_v1(p_org uuid,p_client uuid,p_actor uuid,p_offer uuid,p_request uuid,p_operation text,p_expected bigint,p_source_hash text)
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
  if not (app_private.nutrition_offer_authority_v2(o.organization_id,o.client_id,o.actor) and not exists(select 1 from app_private.nutrition_offer_authority_invalidations_v2 i where i.offer_id=o.id)) then raise exception using errcode='PT409',message='Offer unavailable';end if;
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

create or replace function app_private.nutrition_offer_accepted_v1(p_org uuid,p_client uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare a uuid:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,false);result jsonb;
begin
 select jsonb_build_object('offerId',o.id,'documentId',o.document_id,'documentRevision',o.document_revision,
  'sourceHash',o.source_hash,'source',v.body,'acceptedRevision',r.personal_revision,
  'isCurrent',r.personal_revision=(select max(p.revision) from app_private.nutrition_personal_plan_versions p where p.organization_id=p_org and p.client_id=p_client and p.personal_user_id=a),
  'sourceAvailable',h.published_revision is not distinct from o.document_revision and app_private.nutrition_offer_authority_v2(o.organization_id,o.client_id,o.actor) and not exists(select 1 from app_private.nutrition_offer_authority_invalidations_v2 i where i.offer_id=o.id) and not exists(select 1 from app_private.nutrition_plan_offer_cancellations_v1 c where c.offer_id=o.id),
  'sourceState',case when h.published_revision is null then 'withdrawn'
   when h.published_revision<>o.document_revision then 'superseded'
   when not (app_private.nutrition_offer_authority_v2(o.organization_id,o.client_id,o.actor) and not exists(select 1 from app_private.nutrition_offer_authority_invalidations_v2 i where i.offer_id=o.id)) then 'authority_lost'
   when exists(select 1 from app_private.nutrition_plan_offer_cancellations_v1 c where c.offer_id=o.id) then 'cancelled'
   else 'available' end)
 into result from app_private.nutrition_plan_offer_receipts_v1 r
 join app_private.nutrition_plan_offers_v1 o on o.id=r.offer_id
 join public.client_users l on l.organization_id=o.organization_id and l.client_id=o.client_id and l.user_id=o.recipient and l.linked_at=o.linked_at and l.revoked_at is null
 join public.nutrition_documents h on h.id=o.document_id
 join public.nutrition_document_versions v on v.document_id=o.document_id and v.revision=o.document_revision and v.status='published'
 where r.organization_id=p_org and r.client_id=p_client and r.recipient=a and r.operation='accept'
 order by r.personal_revision desc limit 1;
 return result;
end;$fn$;

-- RN-10: newest first, scope-bound keyset pagination, deterministic tie break.
create index nutrition_offers_staff_chronology_v2 on app_private.nutrition_plan_offers_v1(organization_id,client_id,actor,created_at desc,id desc);
create or replace function app_private.nutrition_offer_staff_list_v1(p_org uuid,p_client uuid,p_actor uuid,p_after uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare a uuid:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,true);result jsonb;cursor_time timestamptz;
begin
 if p_after is not null then
  select o.created_at into cursor_time from app_private.nutrition_plan_offers_v1 o
  where o.id=p_after and o.organization_id=p_org and o.client_id=p_client and o.actor=a;
  if not found then raise exception using errcode='42501',message='Invalid delivery cursor';end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('offerId',q.id,'recipientId',q.recipient,'documentId',q.document_id,
 'documentRevision',q.document_revision,'documentTitle',q.document_title,'requestId',q.request_id,'createdAt',q.created_at,'cancelled',q.cancelled,'sourceAvailable',q.source_available) order by q.created_at desc,q.id desc),'[]'::jsonb)
 into result from (
  select o.id,o.recipient,o.document_id,o.document_revision,v.body->>'title' document_title,o.request_id,o.created_at,
  (exists(select 1 from app_private.nutrition_plan_offer_cancellations_v1 c where c.offer_id=o.id) or not (app_private.nutrition_offer_authority_v2(o.organization_id,o.client_id,o.actor) and not exists(select 1 from app_private.nutrition_offer_authority_invalidations_v2 i where i.offer_id=o.id))) cancelled,
  h.published_revision is not distinct from o.document_revision source_available
  from app_private.nutrition_plan_offers_v1 o join public.nutrition_documents h on h.id=o.document_id
  join public.nutrition_document_versions v on v.document_id=o.document_id and v.revision=o.document_revision and v.organization_id=o.organization_id and v.client_id=o.client_id
  where o.organization_id=p_org and o.client_id=p_client and o.actor=a and (p_after is null or (o.created_at,o.id)<(cursor_time,p_after))
  order by o.created_at desc,o.id desc limit 21
 ) q;
 return jsonb_build_object('offers',case when jsonb_array_length(result)>20 then result-20 else result end,
 'nextCursor',case when jsonb_array_length(result)>20 then result->19->>'offerId' else null end);
end;$fn$;

create or replace function app_private.nutrition_capability_save(p_org uuid,p_user uuid,p_enabled boolean,p_write boolean) returns void
language plpgsql security definer set search_path='' as $$begin
 perform app_private.require_sensitive_session(p_org);
 perform 1 from public.organizations where id=p_org for update;
 perform app_private.require_sensitive_session(p_org);
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and role='owner')
 then raise exception using errcode='42501',message='Only owner may grant nutrition capability';end if;
 if p_enabled is null or p_write is null or not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_user)
 then raise exception using errcode='22023',message='Invalid capability';end if;
 if p_enabled then insert into public.nutrition_capabilities values(p_org,p_user,p_write)
 on conflict(organization_id,user_id) do update set can_write=excluded.can_write;
 else delete from public.nutrition_capabilities where organization_id=p_org and user_id=p_user;end if;
 insert into app_private.foundation_events(organization_id,actor_id,subject_id,action)
 values(p_org,auth.uid(),p_user,case when p_enabled then 'nutrition_capability_granted' else 'nutrition_capability_revoked' end);
end;$$;


-- RN-06/RN-07: client_users has PK (organization_id,client_id). Exactly one
-- account, or none. Identity and link epoch remain in the command, not visible.
create or replace function app_private.nutrition_offer_recipients_v1(p_org uuid,p_client uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare a uuid:=app_private.nutrition_offer_actor_v1(p_org,p_client,p_actor,true);result jsonb;
begin
 select jsonb_build_object('recipientId',l.user_id,'linkedAt',l.linked_at,'clientName',c.full_name)
 into result from public.client_users l
 join auth.users u on u.id=l.user_id
 join public.clients c on c.organization_id=l.organization_id and c.id=l.client_id
 where l.organization_id=p_org and l.client_id=p_client and l.user_id<>a and l.revoked_at is null
 and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp());
 return jsonb_build_object('recipient',result);
end;$fn$;
