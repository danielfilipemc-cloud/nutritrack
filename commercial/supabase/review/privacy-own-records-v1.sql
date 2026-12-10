-- REVIEW ONLY. After the 17 integrated review sources. No erasure or hosted execution.
-- Account-owned authored records, including former associations. This is NOT a complete GDPR export.
create function app_private.privacy_own_records_v1(u uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $f$
declare a uuid:=app_private.progress_account_v1(u);result jsonb;n bigint;
begin
 with recovery as materialized (
  select r.organization_id,r.client_id,r.reported_on,r.revision,r.body from app_private.recovery_days_v1 r where r.personal_user_id=a and r.body is not null limit 2001
 ), training as materialized (
  select e.organization_id,e.client_id,e.request_id,e.recorded_at,e.body from app_private.training_executions_v1 e where e.student_user_id=a limit 2001
 ), messages as materialized (
  select t.organization_id,t.client_id,m.thread_id,m.seq,m.topic,m.body,m.sent_at from app_private.connect_messages_v1 m join app_private.connect_threads_v1 t on t.id=m.thread_id
  where m.sender_id=a and m.sender_role='student' and t.student_id=a limit 2001
 ), checkins as materialized (
  select c.organization_id,c.client_id,c.id,c.submitted_at,c.answers from app_private.checkins_v1 c where c.student_id=a and c.answers is not null limit 2001
 ), counts as (
 select jsonb_build_object('recovery',(select count(*) from recovery),'training',(select count(*) from training),'messages',(select count(*) from messages),'checkins',(select count(*) from checkins)) v
 )
 select (select sum(value::bigint) from jsonb_each_text(counts.v)),
 case when (select sum(value::bigint) from jsonb_each_text(counts.v))<=2000 and (
 coalesce((select sum(octet_length(r.body::text)) from recovery r),0)+
 coalesce((select sum(octet_length(e.body::text)) from training e),0)+
 coalesce((select sum(octet_length(m.body)) from messages m),0)+
 coalesce((select sum(octet_length(c.answers::text)) from checkins c),0))<=6291456 then jsonb_build_object(
 'format','aura.own-authored-records.v1','completeAccountExport',false,'generatedAt',statement_timestamp(),'userId',a,'counts',counts.v,
 'data',jsonb_build_object(
 'recovery',coalesce((select jsonb_agg(jsonb_build_object('organizationId',r.organization_id,'clientId',r.client_id,'day',r.reported_on,'revision',r.revision,'body',r.body) order by r.organization_id,r.client_id,r.reported_on) from recovery r),'[]'::jsonb),
 'training',coalesce((select jsonb_agg(jsonb_build_object('organizationId',e.organization_id,'clientId',e.client_id,'requestId',e.request_id,'recordedAt',e.recorded_at,'body',e.body) order by e.recorded_at,e.request_id) from training e),'[]'::jsonb),
 'messages',coalesce((select jsonb_agg(jsonb_build_object('organizationId',m.organization_id,'clientId',m.client_id,'threadId',m.thread_id,'seq',m.seq,'topic',m.topic,'body',m.body,'sentAt',m.sent_at) order by m.thread_id,m.seq) from messages m),'[]'::jsonb),
 'checkins',coalesce((select jsonb_agg(jsonb_build_object('organizationId',c.organization_id,'clientId',c.client_id,'id',c.id,'submittedAt',c.submitted_at,'answers',c.answers) order by c.submitted_at,c.id) from checkins c),'[]'::jsonb)))
 end into n,result from counts;
 if n>2000 or result is null or octet_length(result::text)>8388608 then raise exception using errcode='54000',message='Own records exceed interactive export limit; request assisted export';end if;
 perform app_private.progress_account_v1(u);
 return result;
end;$f$;
create function public.aura_privacy_own_records_v1(u uuid) returns jsonb language sql stable security invoker set search_path='' as $f$select app_private.privacy_own_records_v1(u);$f$;
revoke all on function app_private.privacy_own_records_v1(uuid),public.aura_privacy_own_records_v1(uuid) from public,anon,authenticated;
grant execute on function app_private.privacy_own_records_v1(uuid),public.aura_privacy_own_records_v1(uuid) to authenticated;
