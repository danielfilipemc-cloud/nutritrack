-- REVIEW ONLY. Read-only lifecycle inventory. Not a deletion plan or consent grant.
-- After the 19 integrated candidates. No new tables, no mutation.
create function app_private.privacy_erasure_preview_v1(o uuid,u uuid,cid uuid,expected integer)
returns jsonb language plpgsql stable security definer set search_path='' as $f$
declare a uuid:=app_private.business_manager_v1(o,u,true);p app_private.privacy_cases_v1%rowtype;v jsonb;
begin
 select * into p from app_private.privacy_cases_v1 x where x.id=cid and x.organization_id=o and x.kind='erasure' and x.status='in_review';
 if not found then raise exception using errcode='42501',message='Erasure review unavailable';end if;
 if expected is null or p.revision<>expected then raise exception using errcode='PT409',message='Case changed';end if;
 -- Direct account attribution, separate from client-profile-linked candidates.
 -- A retained client link does not prove that every record on that profile belongs to this subject.
 with current_links as materialized (
  select l.client_id,l.revoked_at from public.client_users l where l.organization_id=o and l.user_id=p.subject_id
 ), agreements as materialized (
  select b.id from app_private.business_agreements_v1 b join current_links l on l.client_id=b.client_id where b.organization_id=o
 ), threads as materialized (
  select t.id from app_private.connect_threads_v1 t where t.organization_id=o and t.student_id=p.subject_id
 ), own as (
  select jsonb_build_object(
   'links',(select count(*) from current_links),
   'personalMeals',(select count(*) from public.nutrition_meals m where m.organization_id=o and m.personal_user_id=p.subject_id),
   'recoveryValues',(select count(*) from app_private.recovery_days_v1 r where r.organization_id=o and r.personal_user_id=p.subject_id and r.body is not null),
   'recoveryTombstones',(select count(*) from app_private.recovery_days_v1 r where r.organization_id=o and r.personal_user_id=p.subject_id and r.body is null),
   'trainingPublications',(select count(*) from app_private.training_publications_v1 t where t.organization_id=o and t.recipient_user_id=p.subject_id),
   'trainingExecutions',(select count(*) from app_private.training_executions_v1 t where t.organization_id=o and t.student_user_id=p.subject_id),
   'trainingReviews',(select count(*) from app_private.training_reviews_v1 r join app_private.training_executions_v1 e on e.request_id=r.execution_id where r.organization_id=o and e.organization_id=o and e.student_user_id=p.subject_id),
   'threads',(select count(*) from threads),
   'messagesSent',(select count(*) from app_private.connect_messages_v1 m join threads t on t.id=m.thread_id where m.sender_id=p.subject_id and m.sender_role='student'),
   'messagesReceived',(select count(*) from app_private.connect_messages_v1 m join threads t on t.id=m.thread_id where m.sender_role='staff'),
   'checkins',(select count(*) from app_private.checkins_v1 c where c.organization_id=o and c.student_id=p.subject_id),
   'photos',(select count(*) from app_private.progress_photos_v1 f where f.organization_id=o and f.owner_id=p.subject_id and not f.deleted),
   'photoTombstones',(select count(*) from app_private.progress_photos_v1 f where f.organization_id=o and f.owner_id=p.subject_id and f.deleted),
   'photoShareAssociations',(select count(*) from app_private.progress_photos_v1 f where f.organization_id=o and f.owner_id=p.subject_id and not f.deleted and f.thread_id is not null),
   'resultShareEvents',(select count(*) from app_private.student_share_events_v1 s where s.organization_id=o and s.recipient=p.subject_id),
   'legacyConsentEvents',(select count(*) from app_private.consent_records c where c.organization_id=o and c.actor_id=p.subject_id),
   'legacyPrivacyRequests',(select count(*) from app_private.privacy_requests r where r.organization_id=o and r.requested_by=p.subject_id),
   'assistedCases',(select count(*) from app_private.privacy_cases_v1 c where c.organization_id=o and c.subject_id=p.subject_id)
  ) as data
 ), linked as (
  select jsonb_build_object(
   'profiles',(select count(*) from public.clients c join current_links l on l.client_id=c.id where c.organization_id=o),
   'assessments',(select count(*) from public.assessments c join current_links l on l.client_id=c.client_id where c.organization_id=o),
   'assessmentVersions',(select count(*) from app_private.assessment_context_versions_v1 c join current_links l on l.client_id=c.client_id where c.organization_id=o),
   'objectives',(select count(*) from public.client_objectives c join current_links l on l.client_id=c.client_id where c.organization_id=o),
   'agreements',(select count(*) from agreements),
   'financeObligations',(select count(*) from app_private.finance_obligations_v1 f join agreements b on b.id=f.agreement_id),
   'financeEntries',(select count(*) from app_private.finance_entries_v1 f join agreements b on b.id=f.agreement_id),
   'convertedCrmLeads',(select count(*) from app_private.crm_leads_v1 c join agreements b on b.id=c.agreement_id where c.organization_id=o)
  ) as data
 )
 select jsonb_build_object('format','aura.erasure-preview.v1','organizationId',o,'caseId',cid,'caseRevision',p.revision,'generatedAt',statement_timestamp(),
 'complete',false,'executionAllowed',false,'own',own.data,'linkedCandidates',linked.data,
 'staffMembership',exists(select 1 from public.organization_members m where m.organization_id=o and m.user_id=p.subject_id),
 'legacyRetentionConfigured',exists(select 1 from app_private.retention_policies r where r.organization_id=o)) into v from own cross join linked;
 perform app_private.business_manager_v1(o,u,true);return v;
end;$f$;
create function public.aura_privacy_erasure_preview_v1(o uuid,u uuid,cid uuid,expected integer) returns jsonb language sql stable security invoker set search_path='' as $f$select app_private.privacy_erasure_preview_v1(o,u,cid,expected);$f$;
-- Historical self-recorded declarations, not the current permissions of any module.
create function app_private.privacy_consent_history_v1(u uuid,after_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $f$
declare a uuid:=app_private.progress_account_v1(u);items jsonb;cursor_id uuid;
begin
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'organizationId',q.organization_id,'purpose',q.purpose,'documentVersion',q.document_version,'accepted',q.accepted,'recordedAt',q.created_at) order by q.id),'[]'::jsonb) into items
 from (select c.id,c.organization_id,c.purpose,c.document_version,c.accepted,c.created_at from app_private.consent_records c where c.actor_id=a and (after_id is null or c.id>after_id) order by c.id limit 26) q;
 if jsonb_array_length(items)>25 then items:=items-25;cursor_id:=(items->24->>'id')::uuid;end if;
 perform app_private.progress_account_v1(u);
 return jsonb_build_object('userId',a,'historicalOnly',true,'items',items,'nextCursor',cursor_id);
end;$f$;
create function public.aura_privacy_consent_history_v1(u uuid,after_id uuid) returns jsonb language sql stable security invoker set search_path='' as $f$select app_private.privacy_consent_history_v1(u,after_id);$f$;
revoke all on function app_private.privacy_erasure_preview_v1(uuid,uuid,uuid,integer),public.aura_privacy_erasure_preview_v1(uuid,uuid,uuid,integer),app_private.privacy_consent_history_v1(uuid,uuid),public.aura_privacy_consent_history_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.privacy_erasure_preview_v1(uuid,uuid,uuid,integer),public.aura_privacy_erasure_preview_v1(uuid,uuid,uuid,integer),app_private.privacy_consent_history_v1(uuid,uuid),public.aura_privacy_consent_history_v1(uuid,uuid) to authenticated;
