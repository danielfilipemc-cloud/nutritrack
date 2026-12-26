-- REVIEW ONLY. Install after nutrition-personal-frozen-recipes-v2.sql. No new grants, tables or data.
-- Lock order correction. Accepting an offer and revoking a student lock the organization
-- first; a personal plan change locked the plan and the student link first and needed the
-- organization later (foundation_events foreign key), so PostgreSQL cancelled one of them
-- with a deadlock. Take that same weak organization lock before the others: one order for all.
-- The rest of the function is identical to 20261115004835_nutrition_personal_plan_changes.sql.
create or replace function app_private.student_nutrition_plan_change(p_org uuid,p_client uuid,p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$declare c jsonb;fingerprint text;r app_private.nutrition_personal_plan_entries%rowtype;head app_private.nutrition_personal_plan_versions%rowtype;next_entry bigint;next_plan bigint;begin
 if not app_private.nutrition_self_allowed(p_org,p_client,true) then raise exception using errcode='42501',message='Access denied';end if;
 c:=app_private.personal_plan_change_command(p_command);
 perform 1 from public.organizations where id=p_org for key share;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_client::text||':'||auth.uid()::text,0));
 -- Serialize writes with revocation/archive/session removal and MFA policy changes.
 perform 1 from public.client_users where organization_id=p_org and client_id=p_client and user_id=auth.uid() and revoked_at is null for share;
 if not found then raise exception using errcode='42501',message='Access denied';end if;
 perform 1 from public.clients where organization_id=p_org and id=p_client and archived_at is null for share;
 if not found then raise exception using errcode='42501',message='Access denied';end if;
 perform 1 from auth.sessions where id=(coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb->>'session_id')::uuid and user_id=auth.uid() and (not_after is null or not_after>statement_timestamp()) for share;
 if not found then raise exception using errcode='42501',message='Access denied';end if;
 perform 1 from auth.users where id=auth.uid() and email_confirmed_at is not null for share;
 if not found then raise exception using errcode='42501',message='Access denied';end if;
 perform 1 from app_private.organization_security where organization_id=p_org and require_sensitive_aal2 for share;
 if not found or not app_private.nutrition_self_allowed(p_org,p_client,true) then raise exception using errcode='42501',message='Access denied';end if;
 fingerprint:=encode(sha256(convert_to(c::text,'UTF8')),'hex');
 select * into r from app_private.nutrition_personal_plan_entries where organization_id=p_org and client_id=p_client and personal_user_id=auth.uid() and request_id=(c->>'requestId')::uuid;
 if found then
  if r.command_hash<>fingerprint then raise exception using errcode='PT409',message='Request identity conflict';end if;
  return jsonb_build_object('requestId',r.request_id,'kind',r.kind,'planRevision',r.plan_revision,'entryRevision',r.entry_revision,'replayed',true);
 end if;
 select * into head from app_private.nutrition_personal_plan_versions where organization_id=p_org and client_id=p_client and personal_user_id=auth.uid() order by revision desc limit 1;
 if not found or head.status<>'available' then raise exception using errcode='42501',message='No available own plan';end if;
 if head.revision<>(c->>'expectedRevision')::bigint then raise exception using errcode='PT409',message='Plan revision conflict';end if;
 next_plan:=head.revision;
 if c->>'operation'='revise' then
  next_plan:=next_plan+1;
  insert into app_private.nutrition_personal_plan_versions(organization_id,client_id,personal_user_id,revision,status,body,source_label,reason)
  values(p_org,p_client,auth.uid(),next_plan,'available',c->'body','Ajuste pessoal — não validado por profissional',c->>'comment');
 end if;
 select coalesce(max(entry_revision),0)+1 into next_entry from app_private.nutrition_personal_plan_entries where organization_id=p_org and client_id=p_client and personal_user_id=auth.uid();
 insert into app_private.nutrition_personal_plan_entries values(p_org,p_client,auth.uid(),next_entry,next_plan,(c->>'requestId')::uuid,fingerprint,c->>'operation',c->>'comment',statement_timestamp());
 insert into app_private.foundation_events(organization_id,client_id,actor_id,subject_id,action) values(p_org,p_client,auth.uid(),auth.uid(),case when c->>'operation'='revise' then 'private_plan_self_revised' else 'private_plan_feedback_recorded' end);
 return jsonb_build_object('requestId',c->'requestId','kind',c->'operation','planRevision',next_plan,'entryRevision',next_entry,'replayed',false);
end;$$;
