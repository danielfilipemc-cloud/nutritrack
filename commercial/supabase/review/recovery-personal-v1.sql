-- REVIEW ONLY: personal Recovery, disposable database rehearsal.
-- Trusted owner-side operation; no public RPC or browser actor binding.
-- Current-value storage, deliberately not an append-only health-data history.
create table app_private.recovery_days_v1(
 organization_id uuid not null,client_id uuid not null,personal_user_id uuid not null references auth.users(id),
 reported_on date not null check(reported_on between date '2000-01-01' and date '2100-12-31'),
 revision integer not null check(revision between 1 and 1000000),
 last_request uuid not null unique,body jsonb,
 primary key(organization_id,client_id,personal_user_id,reported_on),
 foreign key(client_id,organization_id) references public.clients(id,organization_id)
);
alter table app_private.recovery_days_v1 enable row level security;
revoke all on app_private.recovery_days_v1 from public,anon,authenticated;
create function app_private.recovery_body_valid_v1(p jsonb,p_org uuid,p_client uuid,p_day date)
returns boolean language plpgsql immutable security invoker set search_path='' as $fn$
declare k text;n numeric;any_value boolean:=false;
begin
 if jsonb_typeof(p) is distinct from 'object' or not p ?& array['contractVersion','scaleVersion','scope','day','sleepMinutes','napMinutes','sleepQuality','fatigue','soreness','recovery']
 or p-array['contractVersion','scaleVersion','scope','day','sleepMinutes','napMinutes','sleepQuality','fatigue','soreness','recovery']<>'{}'::jsonb
 or p->'contractVersion' is distinct from '1'::jsonb or p->>'scaleVersion' is distinct from 'aura-recovery-2026-12-09-v1'
 or p->'scope' is distinct from jsonb_build_object('organizationId',p_org,'clientId',p_client)
 or p->>'day' is distinct from to_char(p_day,'YYYY-MM-DD') then return false;end if;
 foreach k in array array['sleepMinutes','napMinutes','sleepQuality','fatigue','soreness','recovery'] loop
  if p->k='null'::jsonb then continue;end if;
  if jsonb_typeof(p->k) is distinct from 'number' then return false;end if;
  n:=(p->>k)::numeric;
  if n<>trunc(n) or (case when k in ('sleepMinutes','napMinutes') then n<0 or n>1440 else n<1 or n>5 end) then return false;end if;
  any_value:=true;
 end loop;
 return any_value;
exception when data_exception then return false;
end;$fn$;
alter table app_private.recovery_days_v1 add check(body is null or app_private.recovery_body_valid_v1(body,organization_id,client_id,reported_on));
create function app_private.recovery_own_allowed_v1(p_org uuid,p_client uuid,p_actor uuid)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select exists(select 1 from public.clients c where c.id=p_client and c.organization_id=p_org and c.archived_at is null)
 and exists(select 1 from auth.users u where u.id=p_actor and u.email_confirmed_at is not null)
 and exists(select 1 from public.client_users u where u.organization_id=p_org and u.client_id=p_client and u.user_id=p_actor and u.revoked_at is null);
$fn$;
create function app_private.recovery_write_v1(p_org uuid,p_client uuid,p_actor uuid,p_day date,p_expected integer,p_request uuid,p_body jsonb)
returns jsonb language plpgsql security invoker set search_path='' set lock_timeout='5s' as $fn$
declare old app_private.recovery_days_v1%rowtype;next_revision integer;
begin
 if p_org is null or p_client is null or p_actor is null or p_day is null or p_request is null
 or p_request='00000000-0000-0000-0000-000000000000'::uuid or p_expected is null or p_expected not between 0 and 999999
 or p_day not between date '2000-01-01' and (statement_timestamp() at time zone 'Europe/Lisbon')::date
 or (p_body is not null and not app_private.recovery_body_valid_v1(p_body,p_org,p_client,p_day)) then
 raise exception using errcode='22023',message='Invalid recovery command';end if;
 perform 1 from public.organizations where id=p_org for update;
 perform 1 from public.clients where id=p_client and organization_id=p_org and archived_at is null for share;
 perform 1 from auth.users where id=p_actor and email_confirmed_at is not null for share;
 perform 1 from public.client_users where organization_id=p_org and client_id=p_client and user_id=p_actor and revoked_at is null for share;
 if not app_private.recovery_own_allowed_v1(p_org,p_client,p_actor) then raise exception using errcode='42501',message='Recovery access denied';end if;
 select * into old from app_private.recovery_days_v1 where organization_id=p_org and client_id=p_client and personal_user_id=p_actor and reported_on=p_day for update;
 -- Only the latest command for a day can replay. No old health body or digest.
 if old.last_request=p_request then
  if old.revision<>p_expected+1 or old.body is distinct from p_body then raise exception using errcode='PT409',message='Recovery request conflict';end if;
  return jsonb_build_object('requestId',p_request,'day',p_day,'revision',old.revision,'removed',old.body is null,'replayed',true);
 end if;
 if coalesce(old.revision,0)<>p_expected or (p_body is null and old.body is null) then raise exception using errcode='PT409',message='Recovery revision conflict';end if;
 next_revision:=p_expected+1;
 insert into app_private.recovery_days_v1(organization_id,client_id,personal_user_id,reported_on,revision,last_request,body)
 values(p_org,p_client,p_actor,p_day,next_revision,p_request,p_body)
 on conflict(organization_id,client_id,personal_user_id,reported_on) do update set revision=excluded.revision,last_request=excluded.last_request,body=excluded.body;
 return jsonb_build_object('requestId',p_request,'day',p_day,'revision',next_revision,'removed',p_body is null,'replayed',false);
exception when unique_violation then raise exception using errcode='PT409',message='Recovery request conflict';
end;$fn$;
-- Exact own day (including removal tombstone) for compare-and-swap editing.
create function app_private.recovery_read_day_v1(p_org uuid,p_client uuid,p_actor uuid,p_day date)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare result jsonb;
begin
 if not app_private.recovery_own_allowed_v1(p_org,p_client,p_actor) then raise exception using errcode='42501',message='Recovery access denied';end if;
 if p_day is null or p_day not between date '2000-01-01' and (statement_timestamp() at time zone 'Europe/Lisbon')::date then raise exception using errcode='22023',message='Invalid day';end if;
 select jsonb_build_object('revision',revision,'body',body) into result from app_private.recovery_days_v1 where organization_id=p_org and client_id=p_client and personal_user_id=p_actor and reported_on=p_day;
 return coalesce(result,jsonb_build_object('revision',0,'body',null));
end;$fn$;
create function app_private.recovery_read_window_v1(p_org uuid,p_client uuid,p_actor uuid,p_end date,p_days integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare result jsonb;
begin
 if not app_private.recovery_own_allowed_v1(p_org,p_client,p_actor) then raise exception using errcode='42501',message='Recovery access denied';end if;
 if p_end is null or p_days is null or p_days not in (7,28) or p_end not between date '2000-01-01' and (statement_timestamp() at time zone 'Europe/Lisbon')::date then raise exception using errcode='22023',message='Invalid window';end if;
 select coalesce(jsonb_agg(jsonb_build_object('revision',revision,'body',body) order by reported_on desc),'[]'::jsonb) into result
 from app_private.recovery_days_v1 where organization_id=p_org and client_id=p_client and personal_user_id=p_actor and reported_on between p_end-(p_days-1) and p_end and body is not null;
 return result;
end;$fn$;
revoke all on function app_private.recovery_body_valid_v1(jsonb,uuid,uuid,date),app_private.recovery_own_allowed_v1(uuid,uuid,uuid),app_private.recovery_write_v1(uuid,uuid,uuid,date,integer,uuid,jsonb),app_private.recovery_read_day_v1(uuid,uuid,uuid,date),app_private.recovery_read_window_v1(uuid,uuid,uuid,date,integer) from public,anon,authenticated;
-- No role grants. Real identity/session binding, explicit legal/consent policy,
-- retention, backups/WAL removal schedule and account erasure still required.
