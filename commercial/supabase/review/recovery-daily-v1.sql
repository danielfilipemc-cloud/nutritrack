-- REVIEW ONLY: independent optional personal recovery journal, no hosted change.
-- Trusted service must resolve actor and enforce live authentication/MFA/consent.
create table app_private.recovery_capabilities_v1(
 organization_id uuid not null,user_id uuid not null,
 primary key(organization_id,user_id),
 foreign key(organization_id,user_id) references public.organization_members(organization_id,user_id) on delete cascade
);
create function app_private.recovery_answers_valid_v1(a jsonb)
returns boolean language sql immutable security invoker set search_path='' as $fn$
 select coalesce(jsonb_typeof(a)='object' and a ?& array['sleepMinutes','sleepQuality','fatigue','soreness','stress']
 and a-array['sleepMinutes','sleepQuality','fatigue','soreness','stress']='{}'::jsonb
 and case when a->'sleepMinutes'='null'::jsonb then true when jsonb_typeof(a->'sleepMinutes')='number' then (a->>'sleepMinutes')::numeric between 0 and 1440 and (a->>'sleepMinutes')::numeric=trunc((a->>'sleepMinutes')::numeric) else false end
 and (a->'sleepQuality'='null'::jsonb or a->>'sleepQuality' in ('poor','fair','good'))
 and (a->'fatigue'='null'::jsonb or a->>'fatigue' in ('low','medium','high'))
 and (a->'soreness'='null'::jsonb or a->>'soreness' in ('low','medium','high'))
 and (a->'stress'='null'::jsonb or a->>'stress' in ('low','medium','high')),false);
$fn$;
create table app_private.recovery_versions_v1(
 organization_id uuid not null,client_id uuid not null,student_user_id uuid not null references auth.users(id),
 day date not null check(day between date '2000-01-01' and date '2100-12-31'),revision integer not null check(revision between 1 and 1000000),
 shared_with uuid references auth.users(id),answers jsonb not null check(app_private.recovery_answers_valid_v1(answers)),
 request_id uuid not null unique,command_sha text not null check(command_sha ~ '^[0-9a-f]{64}$'),recorded_at timestamptz not null default statement_timestamp(),
 primary key(organization_id,client_id,student_user_id,day,revision),
 foreign key(client_id,organization_id) references public.clients(id,organization_id),
 check(shared_with is null or (shared_with<>student_user_id and answers<>'{"sleepMinutes":null,"sleepQuality":null,"fatigue":null,"soreness":null,"stress":null}'::jsonb))
);
alter table app_private.recovery_capabilities_v1 enable row level security;
alter table app_private.recovery_versions_v1 enable row level security;
revoke all on app_private.recovery_capabilities_v1,app_private.recovery_versions_v1 from public,anon,authenticated;
create function app_private.recovery_immutable_v1() returns trigger language plpgsql security invoker set search_path='' as $fn$begin
 raise exception using errcode='55000',message='Recovery history is append-only';
end;$fn$;
create trigger recovery_immutable before update or delete on app_private.recovery_versions_v1 for each row execute function app_private.recovery_immutable_v1();
create function app_private.recovery_student_allowed_v1(p_org uuid,p_client uuid,p_student uuid)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select exists(select 1 from public.client_users l join public.clients c on (c.organization_id,c.id)=(l.organization_id,l.client_id) join auth.users u on u.id=l.user_id
 where l.organization_id=p_org and l.client_id=p_client and l.user_id=p_student and l.revoked_at is null and c.archived_at is null and u.email_confirmed_at is not null);
$fn$;
create function app_private.recovery_professional_allowed_v1(p_org uuid,p_client uuid,p_actor uuid)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select exists(select 1 from app_private.recovery_capabilities_v1 r join public.client_assignments a using(organization_id,user_id) join public.organization_members m using(organization_id,user_id) join auth.users u on u.id=r.user_id
 where r.organization_id=p_org and a.client_id=p_client and r.user_id=p_actor and u.email_confirmed_at is not null);
$fn$;
create function app_private.recovery_save_v1(p_org uuid,p_client uuid,p_student uuid,p_request uuid,p_day date,p_expected integer,p_shared uuid,p_answers jsonb)
returns jsonb language plpgsql security invoker set search_path='' set lock_timeout='5s' as $fn$
declare prior app_private.recovery_versions_v1%rowtype;head integer;digest text;
begin
 if p_org is null or p_client is null or p_student is null or p_request is null or p_day is null or p_day<date '2000-01-01' or p_day>date '2100-12-31'
 or p_day>(statement_timestamp() at time zone 'Europe/Lisbon')::date or p_expected is null or p_expected not between 0 and 999999 or not app_private.recovery_answers_valid_v1(p_answers)
 or p_shared=p_student or (p_shared is not null and p_answers='{"sleepMinutes":null,"sleepQuality":null,"fatigue":null,"soreness":null,"stress":null}'::jsonb)
 then raise exception using errcode='22023',message='Invalid recovery command';end if;
 perform 1 from public.organizations where id=p_org for update;
 perform 1 from public.clients where id=p_client and organization_id=p_org and archived_at is null for share;
 perform 1 from public.client_users where organization_id=p_org and client_id=p_client and user_id=p_student and revoked_at is null for share;
 perform 1 from auth.users where id=p_student and email_confirmed_at is not null for share;
 if not app_private.recovery_student_allowed_v1(p_org,p_client,p_student) then raise exception using errcode='42501',message='Recovery access denied';end if;
 perform pg_advisory_xact_lock(hashtextextended('recovery-request:'||p_request::text,0));
 digest:=encode(sha256(convert_to(jsonb_build_array(p_org,p_client,p_student,p_request,p_day,p_expected,p_shared,p_answers)::text,'UTF8')),'hex');
 select * into prior from app_private.recovery_versions_v1 where request_id=p_request;
 if found then
  if prior.command_sha<>digest then raise exception using errcode='PT409',message='Recovery request conflict';end if;
  return jsonb_build_object('requestId',p_request,'revision',prior.revision,'replayed',true);
 end if;
 if p_shared is not null then
  perform 1 from public.organization_members where organization_id=p_org and user_id=p_shared for share;
  perform 1 from public.client_assignments where organization_id=p_org and client_id=p_client and user_id=p_shared for share;
  perform 1 from app_private.recovery_capabilities_v1 where organization_id=p_org and user_id=p_shared for share;
  perform 1 from auth.users where id=p_shared and email_confirmed_at is not null for share;
  if not app_private.recovery_professional_allowed_v1(p_org,p_client,p_shared) then raise exception using errcode='42501',message='Recovery recipient unavailable';end if;
 end if;
 select coalesce(max(revision),0) into head from app_private.recovery_versions_v1 where organization_id=p_org and client_id=p_client and student_user_id=p_student and day=p_day;
 if head<>p_expected then raise exception using errcode='PT409',message='Recovery revision conflict';end if;
 insert into app_private.recovery_versions_v1(organization_id,client_id,student_user_id,day,revision,shared_with,answers,request_id,command_sha)
 values(p_org,p_client,p_student,p_day,head+1,p_shared,p_answers,p_request,digest);
 return jsonb_build_object('requestId',p_request,'revision',head+1,'replayed',false);
exception when unique_violation then raise exception using errcode='PT409',message='Recovery conflict';
end;$fn$;
-- Only latest version; filtering by shared_with AFTER selecting latest prevents
-- old shared answers from resurfacing after a private revision.
create function app_private.recovery_read_day_v1(p_org uuid,p_client uuid,p_student uuid,p_actor uuid,p_student_view boolean,p_day date)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare v app_private.recovery_versions_v1%rowtype;
begin
 if p_student_view is null or p_actor is null or p_day is null or p_day>(statement_timestamp() at time zone 'Europe/Lisbon')::date or not app_private.recovery_student_allowed_v1(p_org,p_client,p_student)
 or (p_student_view and p_actor is distinct from p_student) or (not p_student_view and not app_private.recovery_professional_allowed_v1(p_org,p_client,p_actor))
 then raise exception using errcode='42501',message='Recovery access denied';end if;
 select * into v from app_private.recovery_versions_v1 where organization_id=p_org and client_id=p_client and student_user_id=p_student and day=p_day order by revision desc limit 1;
 if not found or (not p_student_view and v.shared_with is distinct from p_actor) then return null;end if;
 return jsonb_build_object('contractVersion',1,'scope',jsonb_build_object('organizationId',v.organization_id,'clientId',v.client_id),'studentUserId',v.student_user_id,'day',v.day,'revision',v.revision,'sharedWith',v.shared_with,'answers',v.answers);
end;$fn$;
revoke all on function app_private.recovery_answers_valid_v1(jsonb),app_private.recovery_immutable_v1(),app_private.recovery_student_allowed_v1(uuid,uuid,uuid),app_private.recovery_professional_allowed_v1(uuid,uuid,uuid),app_private.recovery_save_v1(uuid,uuid,uuid,uuid,date,integer,uuid,jsonb),app_private.recovery_read_day_v1(uuid,uuid,uuid,uuid,boolean,date) from public,anon,authenticated;
-- No public wrappers or grants. No automatic competence, sharing or data copying.
