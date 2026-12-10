-- REVIEW ONLY. Assisted requests for a verified current/former participant.
-- Separate from legacy client-scoped privacy_requests: no automatic migration or erasure.
create table app_private.privacy_cases_v1(
 id uuid primary key,organization_id uuid not null references public.organizations(id),
 subject_id uuid not null references auth.users(id),kind text not null check(kind in ('export','erasure')),
 status text not null check(status in ('requested','in_review','blocked','responded','withdrawn')),
 revision integer not null check(revision between 1 and 201),
 block_reason text check(block_reason in ('identity','scope','retention','technical','other')),
 outcome text check(outcome in ('provided','partial','declined')),
 reference text check(reference ~ '^[A-Za-z0-9][A-Za-z0-9_-]{4,79}$'),
 created_at timestamptz not null default statement_timestamp(),updated_at timestamptz not null default statement_timestamp(),
 check((status='blocked')=(block_reason is not null)),
 check((status='responded')=(outcome is not null and reference is not null)),
 check(status='responded' or (outcome is null and reference is null))
);
create unique index privacy_cases_open_v1 on app_private.privacy_cases_v1(organization_id,subject_id,kind) where status in ('requested','in_review','blocked');
create index privacy_cases_subject_v1 on app_private.privacy_cases_v1(subject_id,id);
create index privacy_cases_org_v1 on app_private.privacy_cases_v1(organization_id,id);
create table app_private.privacy_case_events_v1(
 case_id uuid not null references app_private.privacy_cases_v1(id),revision integer not null check(revision between 1 and 201),
 actor_id uuid not null references auth.users(id),operation text not null check(operation in ('create','review','block','respond','withdraw')),
 recorded_at timestamptz not null default statement_timestamp(),primary key(case_id,revision)
);
create table app_private.privacy_case_receipts_v1(
 request_id uuid primary key,case_id uuid not null references app_private.privacy_cases_v1(id),
 actor_id uuid not null references auth.users(id),digest text not null,revision integer not null
);
alter table app_private.privacy_cases_v1 enable row level security;
alter table app_private.privacy_case_events_v1 enable row level security;
alter table app_private.privacy_case_receipts_v1 enable row level security;
revoke all on app_private.privacy_cases_v1,app_private.privacy_case_events_v1,app_private.privacy_case_receipts_v1 from public,anon,authenticated;
-- Only verified participant associations; not legacy staff-created requests.
create function app_private.privacy_case_orgs_v1(a uuid) returns table(org_id uuid)
language sql stable security invoker set search_path='' as $f$
 select organization_id from public.client_users where user_id=a
 union select organization_id from public.nutrition_meals where personal_user_id=a
 union select organization_id from app_private.recovery_days_v1 where personal_user_id=a
 union select organization_id from app_private.training_executions_v1 where student_user_id=a
 union select organization_id from app_private.connect_threads_v1 where student_id=a
 union select organization_id from app_private.checkins_v1 where student_id=a
 union select organization_id from app_private.progress_photos_v1 where owner_id=a
 union select organization_id from app_private.privacy_cases_v1 where subject_id=a;
$f$;
create function app_private.privacy_case_view_v1(p app_private.privacy_cases_v1,manager boolean) returns jsonb
language sql stable security invoker set search_path='' as $f$
 select jsonb_build_object('id',p.id,'organizationId',p.organization_id,'kind',p.kind,'status',p.status,'revision',p.revision,
 'blockReason',p.block_reason,'outcome',p.outcome,'createdAt',p.created_at,'updatedAt',p.updated_at,
 'subjectId',case when manager then p.subject_id else null end,'reference',case when manager then p.reference else null end);
$f$;
create function app_private.privacy_cases_read_v1(u uuid,o uuid,after_id uuid,selected uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $f$
declare a uuid;manager boolean:=o is not null;orgs jsonb;items jsonb;detail jsonb;events jsonb;cursor_id uuid;
begin
 if manager then a:=app_private.business_manager_v1(o,u,true);orgs:='[]'::jsonb;
 else
 a:=app_private.progress_account_v1(u);
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'name',q.name) order by q.id),'[]'::jsonb) into orgs
 from (select p.id,p.name from app_private.privacy_case_orgs_v1(a) s join public.organizations p on p.id=s.org_id order by p.id limit 101) q;
 if jsonb_array_length(orgs)>100 then raise exception using errcode='54000',message='Assisted scope limit';end if;
 end if;
 select coalesce(jsonb_agg(app_private.privacy_case_view_v1(q.p,manager) order by q.id),'[]'::jsonb) into items
 from (select p as p,p.id from app_private.privacy_cases_v1 p where (case when manager then p.organization_id=o else p.subject_id=a end) and (after_id is null or p.id>after_id) order by p.id limit 26) q;
 if jsonb_array_length(items)>25 then items:=items-25;cursor_id:=(items->24->>'id')::uuid;end if;
 if selected is not null then
 select app_private.privacy_case_view_v1(p,manager) into detail from app_private.privacy_cases_v1 p where p.id=selected and (case when manager then p.organization_id=o else p.subject_id=a end);
 if detail is null then raise exception using errcode='42501',message='Privacy case unavailable';end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('revision',e.revision,'operation',e.operation,'recordedAt',e.recorded_at) order by e.revision),'[]'::jsonb) into events from app_private.privacy_case_events_v1 e where e.case_id=selected;
 if manager then perform app_private.business_manager_v1(o,u,true);else perform app_private.progress_account_v1(u);end if;
 return jsonb_build_object('organizationId',o,'organizations',orgs,'items',items,'nextCursor',cursor_id,'selected',detail,'events',events);
end;$f$;
create function app_private.privacy_case_action_v1(u uuid,o uuid,manager boolean,cid uuid,rid uuid,expected integer,op text,b jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $f$
declare a uuid;p app_private.privacy_cases_v1%rowtype;r app_private.privacy_case_receipts_v1%rowtype;fp text;rev integer;next_status text;
begin
 if manager is null or o is null then raise exception using errcode='42501',message='Privacy case denied';end if;
 perform 1 from public.organizations where id=o for update;
 if manager then a:=app_private.business_manager_v1(o,u,true);else a:=app_private.progress_account_v1(u);end if;
 if cid is null or cid='00000000-0000-0000-0000-000000000000'::uuid or rid is null or rid='00000000-0000-0000-0000-000000000000'::uuid
 or expected is null or expected not between 0 and 200 or op is null or (manager and op not in ('review','block','respond')) or (not manager and op not in ('create','withdraw'))
 or b is null or jsonb_typeof(b)<>'object' or octet_length(b::text)>512 then raise exception using errcode='22023',message='Invalid privacy case command';end if;
 select * into p from app_private.privacy_cases_v1 x where x.id=cid;
 if p.id is not null and (p.organization_id<>o or not manager and p.subject_id<>a) then raise exception using errcode='42501',message='Privacy case denied';end if;
 if not manager and not exists(select 1 from app_private.privacy_case_orgs_v1(a) s where s.org_id=o) then raise exception using errcode='42501',message='Privacy case denied';end if;
 perform pg_advisory_xact_lock(hashtextextended('privacy-case:'||rid::text,0));
 fp:=encode(sha256(convert_to(jsonb_build_array(o,a,manager,cid,expected,op,b)::text,'UTF8')),'hex');
 select * into r from app_private.privacy_case_receipts_v1 where request_id=rid;
 if found then
 if p.id is null or r.case_id<>cid or r.actor_id<>a or r.digest<>fp then raise exception using errcode='PT409',message='Privacy request conflict';end if;
 return jsonb_build_object('id',cid,'requestId',rid,'revision',r.revision,'replayed',true);
 end if;
 if coalesce(p.revision,0)<>expected or p.status in ('responded','withdrawn') then raise exception using errcode='PT409',message='Privacy case conflict';end if;
 if (expected>=199 and op='block') or (expected=200 and op not in ('respond','withdraw')) then raise exception using errcode='54000',message='Privacy case revision limit';end if;
 rev:=expected+1;
 if op='create' then
 if p.id is not null or expected<>0 or not b ? 'kind' or b-'kind'<>'{}'::jsonb or jsonb_typeof(b->'kind') is distinct from 'string' or coalesce(b->>'kind','') not in ('export','erasure') then raise exception using errcode='22023',message='Invalid new case';end if;
 if exists(select 1 from app_private.privacy_cases_v1 x where x.organization_id=o and x.subject_id=a and x.kind=b->>'kind' and x.status in ('requested','in_review','blocked')) then raise exception using errcode='PT409',message='Open case exists';end if;
 if (select count(*) from app_private.privacy_cases_v1 x where x.organization_id=o and x.subject_id=a and x.created_at>statement_timestamp()-interval '24 hours')>=5 then raise exception using errcode='54000',message='Assisted case limit';end if;
 insert into app_private.privacy_cases_v1(id,organization_id,subject_id,kind,status,revision) values(cid,o,a,b->>'kind','requested',rev);
 else
 if p.id is null then raise exception using errcode='42501',message='Privacy case denied';end if;
 if op='review' and b='{}'::jsonb and p.status in ('requested','blocked') then next_status:='in_review';
 elsif op='block' and p.status='in_review' and b ? 'reason' and b-'reason'='{}'::jsonb and jsonb_typeof(b->'reason')='string' and b->>'reason' in ('identity','scope','retention','technical','other') then next_status:='blocked';
 elsif op='respond' and p.status='in_review' and b ?& array['outcome','reference'] and b-array['outcome','reference']='{}'::jsonb and jsonb_typeof(b->'outcome')='string' and jsonb_typeof(b->'reference')='string' and b->>'outcome' in ('provided','partial','declined') and coalesce(b->>'reference','') ~ '^[A-Za-z0-9][A-Za-z0-9_-]{4,79}$' then next_status:='responded';
 elsif op='withdraw' and b='{}'::jsonb then next_status:='withdrawn';
 else raise exception using errcode='22023',message='Invalid privacy case transition';end if;
 update app_private.privacy_cases_v1 set status=next_status,revision=rev,updated_at=statement_timestamp(),
 block_reason=case when next_status='blocked' then b->>'reason' end,
 outcome=case when next_status='responded' then b->>'outcome' end,reference=case when next_status='responded' then b->>'reference' end where id=cid;
 end if;
 if manager then perform app_private.business_manager_v1(o,u,true);else perform app_private.progress_account_v1(u);end if;
 insert into app_private.privacy_case_events_v1 values(cid,rev,a,op,statement_timestamp());
 insert into app_private.privacy_case_receipts_v1 values(rid,cid,a,fp,rev);
 return jsonb_build_object('id',cid,'requestId',rid,'revision',rev,'replayed',false);
end;$f$;
create function public.aura_privacy_cases_read_v1(u uuid,o uuid,after_id uuid,selected uuid) returns jsonb language sql stable security invoker set search_path='' as $f$select app_private.privacy_cases_read_v1(u,o,after_id,selected);$f$;
create function public.aura_privacy_case_action_v1(u uuid,o uuid,manager boolean,cid uuid,rid uuid,expected integer,op text,b jsonb) returns jsonb language sql security invoker set search_path='' as $f$select app_private.privacy_case_action_v1(u,o,manager,cid,rid,expected,op,b);$f$;
revoke all on function app_private.privacy_case_orgs_v1(uuid),app_private.privacy_case_view_v1(app_private.privacy_cases_v1,boolean),app_private.privacy_cases_read_v1(uuid,uuid,uuid,uuid),public.aura_privacy_cases_read_v1(uuid,uuid,uuid,uuid),app_private.privacy_case_action_v1(uuid,uuid,boolean,uuid,uuid,integer,text,jsonb),public.aura_privacy_case_action_v1(uuid,uuid,boolean,uuid,uuid,integer,text,jsonb) from public,anon,authenticated;
grant execute on function app_private.privacy_cases_read_v1(uuid,uuid,uuid,uuid),public.aura_privacy_cases_read_v1(uuid,uuid,uuid,uuid),app_private.privacy_case_action_v1(uuid,uuid,boolean,uuid,uuid,integer,text,jsonb),public.aura_privacy_case_action_v1(uuid,uuid,boolean,uuid,uuid,integer,text,jsonb) to authenticated;
