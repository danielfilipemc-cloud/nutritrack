-- REVIEW ONLY. Add narrow indexes after all 21 review sources, before statistics rehearsal.
-- No grants, no new tables/functions, no changes to RLS or query results.
-- Do not apply to a live database without measured plans, index-size and lock review.
create index aura_perf_crm_retained_created_v1 on app_private.crm_leads_v1(organization_id,created_at) where not erased;
create index aura_perf_recovery_owner_v1 on app_private.recovery_days_v1(personal_user_id,organization_id,client_id,reported_on);
create index aura_perf_training_student_v1 on app_private.training_executions_v1(student_user_id,organization_id,recorded_at,request_id);
create index aura_perf_publication_recipient_v1 on app_private.training_publications_v1(recipient_user_id,organization_id);
create index aura_perf_checkin_student_v1 on app_private.checkins_v1(student_id,organization_id,id);
create index aura_perf_thread_student_v1 on app_private.connect_threads_v1(student_id,organization_id,id);
create index aura_perf_photo_owner_history_v1 on app_private.progress_photos_v1(owner_id,organization_id,id);
