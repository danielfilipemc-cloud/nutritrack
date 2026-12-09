-- REVIEW ONLY. Disposable DB after professional-assessment-rpc-v1 and student modules.
-- Store explicit permissions, never a duplicate clinical snapshot or staff notes.
create table app_private.student_share_events_v1(
 organization_id uuid not null,client_id uuid not null,kind text not null check(kind in ('goal','composition')),
 source_id uuid not null,revision integer not null check(revision between 1 and 1000000),
 source_revision bigint not null check(source_revision>0),context_revision integer,
 recipient uuid not null references auth.users(id),linked_at timestamptz not null,
 fields text[] not null,active boolean not null,actor uuid not null references auth.users(id),
 request_id uuid not null unique,digest text not null,created_at timestamptz not null default statement_timestamp(),
 primary key(organization_id,client_id,kind,source_id,revision),
 foreign key(client_id,organization_id) references public.clients(id,organization_id)
);
alter table app_private.student_share_events_v1 enable row level security;
revoke all on app_private.student_share_events_v1 from public,anon,authenticated;
create trigger student_share_immutable before update or delete on app_private.student_share_events_v1 for each row execute function app_private.assessment_context_immutable_v1();
create function app_private.share_staff_actor_v1(p_org uuid,p_client uuid,p_user uuid,p_kind text,p_write boolean)
returns uuid language plpgsql security invoker set search_path='' as $fn$
declare actor uuid:=auth.uid();claims jsonb:=coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
begin
 if p_kind='composition' then return app_private.professional_assessment_actor_v1(p_org,p_client,p_user,p_write);end if;
 if p_kind is distinct from 'goal' or actor is null or actor is distinct from p_user or p_write is null
 or coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$'
 or not exists(select 1 from public.client_assignments a join public.staff_capabilities s using(organization_id,user_id)
 join public.organization_members m using(organization_id,user_id) join public.clients c on (c.organization_id,c.id)=(a.organization_id,a.client_id)
 join auth.users u on u.id=a.user_id where a.organization_id=p_org and a.client_id=p_client and a.user_id=actor and s.module='followup'
 and (not p_write or (s.can_write and c.archived_at is null)) and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp()))
 then raise exception using errcode='42501',message='Sharing denied';end if;
 if (claims->>'exp')::bigint<=extract(epoch from statement_timestamp()) then raise exception using errcode='42501',message='Sharing denied';end if;
 perform app_private.require_aal2_session();return actor;
end;$fn$;
-- Resolve from CURRENT source only; an edit, supersession, basic withdrawal,
-- or changed context revision hides a previous permission without copying data.
create function app_private.share_projection_v1(e app_private.student_share_events_v1)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare g public.client_objectives%rowtype;a public.assessments%rowtype;b jsonb;c jsonb;v jsonb:='{}'::jsonb;k text;
begin
 if not e.active or not exists(select 1 from public.client_users l where l.organization_id=e.organization_id and l.client_id=e.client_id and l.user_id=e.recipient and l.linked_at=e.linked_at and l.revoked_at is null) then return null;end if;
 if e.kind='goal' then
 select * into g from public.client_objectives where organization_id=e.organization_id and client_id=e.client_id and id=e.source_id and revision=e.source_revision;
 if not found then return null;end if;
 v:=jsonb_build_object('title',g.title,'state',g.state);
 if 'due_on'=any(e.fields) then v:=v||jsonb_build_object('due_on',g.due_on);end if;
 else
 select * into a from public.assessments where organization_id=e.organization_id and client_id=e.client_id and id=e.source_id and revision=e.source_revision and student_visible and superseded_at is null and assessed_on<=app_private.business_today();
 if not found then return null;end if;
 select body into b from app_private.assessment_context_versions_v1 where organization_id=e.organization_id and client_id=e.client_id and assessment_id=e.source_id order by revision desc limit 1;
 if b is null or b->'revision' is distinct from to_jsonb(e.context_revision) or app_private.assessment_context_parent_matches_v1(b,a,false) is distinct from true then return null;end if;
 c:=b->'composition';if jsonb_typeof(c) is distinct from 'object' then return null;end if;
 v:=jsonb_build_object('day',a.assessed_on,'method',c->>'method');
 foreach k in array e.fields loop
 if c->k is null or c->k='null'::jsonb then return null;end if;
 v:=v||jsonb_build_object(k,c->k);
 end loop;
 end if;
 return jsonb_build_object('kind',e.kind,'sourceId',e.source_id,'revision',e.revision,'data',v);
end;$fn$;
create function app_private.share_staff_list_v1(p_org uuid,p_client uuid,p_user uuid,p_kind text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=app_private.share_staff_actor_v1(p_org,p_client,p_user,p_kind,false);result jsonb;writable boolean:=false;recipient jsonb;
begin
 begin perform app_private.share_staff_actor_v1(p_org,p_client,p_user,p_kind,true);writable:=true;exception when insufficient_privilege then writable:=false;end;
 if writable then select jsonb_build_object('userId',l.user_id,'linkedAt',l.linked_at) into recipient from public.client_users l join auth.users u on u.id=l.user_id where l.organization_id=p_org and l.client_id=p_client and l.revoked_at is null and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp());end if;
 select coalesce(jsonb_agg(jsonb_build_object('sourceId',e.source_id,'revision',e.revision,'sourceRevision',e.source_revision,'contextRevision',e.context_revision,'fields',e.fields,'active',e.active,'visible',app_private.share_projection_v1(e.event) is not null) order by e.source_id),'[]'::jsonb) into result
 from (select distinct on(source_id) s.*,s as event from app_private.student_share_events_v1 s where organization_id=p_org and client_id=p_client and kind=p_kind order by source_id,revision desc limit 101) e;
 return jsonb_build_object('items',case when jsonb_array_length(result)>100 then result-100 else result end,'hasMore',jsonb_array_length(result)>100,'canWrite',writable,'recipient',recipient);
end;$fn$;
create function app_private.share_staff_save_v1(p_org uuid,p_client uuid,p_user uuid,p_kind text,p_source uuid,p_expected integer,p_source_revision bigint,p_context_revision integer,p_fields text[],p_active boolean,p_request uuid,p_recipient uuid,p_linked_at timestamptz)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $fn$
declare actor uuid;old app_private.student_share_events_v1%rowtype;e app_private.student_share_events_v1%rowtype;link public.client_users%rowtype;fingerprint text;
begin
 perform 1 from public.organizations where id=p_org for update;
 actor:=app_private.share_staff_actor_v1(p_org,p_client,p_user,p_kind,true);
 if p_source is null or p_request is null or p_request='00000000-0000-0000-0000-000000000000'::uuid or p_expected is null or p_expected not between 0 and 999999 or p_source_revision is null or p_source_revision<1 or p_active is null or p_fields is null or cardinality(p_fields)>4 or array_position(p_fields,null) is not null or cardinality(p_fields)<>(select count(distinct x) from unnest(p_fields) x)
 or (p_kind='goal' and (p_context_revision is not null or not p_fields <@ array['due_on']))
 or (p_kind='composition' and (p_context_revision is null or p_context_revision<1 or not p_fields <@ array['bodyFatPct','fatMassKg','fatFreeMassKg','leanSoftTissueKg']))
 or (p_active and p_kind='composition' and cardinality(p_fields)=0) or (p_active and (p_recipient is null or p_linked_at is null)) or (not p_active and (cardinality(p_fields)<>0 or p_recipient is not null or p_linked_at is not null)) then raise exception using errcode='22023',message='Invalid share command';end if;
 perform pg_advisory_xact_lock(hashtextextended('student-share:'||p_request::text,0));
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(p_org,p_client,actor,p_kind,p_source,p_expected,p_source_revision,p_context_revision,p_fields,p_active,p_recipient,p_linked_at)::text,'UTF8')),'hex');
 select * into old from app_private.student_share_events_v1 where request_id=p_request;
 if found then
 if old.digest<>fingerprint then raise exception using errcode='PT409',message='Request conflict';end if;
 return jsonb_build_object('requestId',p_request,'revision',old.revision,'replayed',true);
 end if;
 select * into old from app_private.student_share_events_v1 where organization_id=p_org and client_id=p_client and kind=p_kind and source_id=p_source order by revision desc limit 1;
 if coalesce(old.revision,0)<>p_expected then raise exception using errcode='PT409',message='Share revision conflict';end if;
 if p_active then
 select l.* into link from public.client_users l join auth.users u on u.id=l.user_id where l.organization_id=p_org and l.client_id=p_client and l.revoked_at is null and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp());
 if not found or link.user_id is distinct from p_recipient or link.linked_at is distinct from p_linked_at then raise exception using errcode='PT409',message='Recipient changed';end if;
 else
 if old.revision is null or not old.active or old.source_revision<>p_source_revision or old.context_revision is distinct from p_context_revision then raise exception using errcode='PT409',message='Share unavailable';end if;
 link.user_id:=old.recipient;link.linked_at:=old.linked_at;
 end if;
 e.organization_id:=p_org;e.client_id:=p_client;e.kind:=p_kind;e.source_id:=p_source;e.revision:=p_expected+1;e.source_revision:=p_source_revision;e.context_revision:=p_context_revision;e.recipient:=link.user_id;e.linked_at:=link.linked_at;e.fields:=p_fields;e.active:=p_active;e.actor:=actor;e.request_id:=p_request;e.digest:=fingerprint;e.created_at:=statement_timestamp();
 if p_active and app_private.share_projection_v1(e) is null then raise exception using errcode='PT409',message='Source not currently shareable';end if;
 insert into app_private.student_share_events_v1 select e.*;
 perform app_private.share_staff_actor_v1(p_org,p_client,p_user,p_kind,true);
 return jsonb_build_object('requestId',p_request,'revision',e.revision,'replayed',false);
end;$fn$;
create function app_private.student_shared_results_v1(p_org uuid,p_client uuid,p_user uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare verified_recipient uuid:=app_private.student_module_actor_v1(p_org,p_client,p_user,false);result jsonb;
begin
 select coalesce(jsonb_agg(x.item order by x.item->>'kind',x.item->>'sourceId'),'[]'::jsonb) into result from (
 select q.item from (select app_private.share_projection_v1(e.event) item from (select distinct on(kind,source_id) s.*,s as event from app_private.student_share_events_v1 s where organization_id=p_org and client_id=p_client order by kind,source_id,revision desc) e where e.recipient=verified_recipient) q where q.item is not null limit 101
 ) x;
 if jsonb_array_length(result)>100 then raise exception using errcode='54000',message='Share list exceeds review limit';end if;
 return result;
end;$fn$;
create function public.aura_share_staff_list_v1(p_org uuid,p_client uuid,p_user uuid,p_kind text) returns jsonb language sql security invoker set search_path='' as $fn$select app_private.share_staff_list_v1(p_org,p_client,p_user,p_kind);$fn$;
create function public.aura_share_staff_save_v1(p_org uuid,p_client uuid,p_user uuid,p_kind text,p_source uuid,p_expected integer,p_source_revision bigint,p_context_revision integer,p_fields text[],p_active boolean,p_request uuid,p_recipient uuid,p_linked_at timestamptz) returns jsonb language sql security invoker set search_path='' as $fn$select app_private.share_staff_save_v1(p_org,p_client,p_user,p_kind,p_source,p_expected,p_source_revision,p_context_revision,p_fields,p_active,p_request,p_recipient,p_linked_at);$fn$;
create function public.aura_student_shared_results_v1(p_org uuid,p_client uuid,p_user uuid) returns jsonb language sql stable security invoker set search_path='' as $fn$select app_private.student_shared_results_v1(p_org,p_client,p_user);$fn$;
revoke all on function app_private.share_staff_actor_v1(uuid,uuid,uuid,text,boolean),app_private.share_projection_v1(app_private.student_share_events_v1) from public,anon,authenticated;
revoke all on function app_private.share_staff_list_v1(uuid,uuid,uuid,text),
 public.aura_share_staff_list_v1(uuid,uuid,uuid,text),
 app_private.share_staff_save_v1(uuid,uuid,uuid,text,uuid,integer,bigint,integer,text[],boolean,uuid,uuid,timestamptz),
 public.aura_share_staff_save_v1(uuid,uuid,uuid,text,uuid,integer,bigint,integer,text[],boolean,uuid,uuid,timestamptz),
 app_private.student_shared_results_v1(uuid,uuid,uuid),
 public.aura_student_shared_results_v1(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.share_staff_list_v1(uuid,uuid,uuid,text),
 public.aura_share_staff_list_v1(uuid,uuid,uuid,text),
 app_private.share_staff_save_v1(uuid,uuid,uuid,text,uuid,integer,bigint,integer,text[],boolean,uuid,uuid,timestamptz),
 public.aura_share_staff_save_v1(uuid,uuid,uuid,text,uuid,integer,bigint,integer,text[],boolean,uuid,uuid,timestamptz),
 app_private.student_shared_results_v1(uuid,uuid,uuid),
 public.aura_student_shared_results_v1(uuid,uuid,uuid) to authenticated;
