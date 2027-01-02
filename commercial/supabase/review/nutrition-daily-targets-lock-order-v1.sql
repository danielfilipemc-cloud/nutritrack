-- REVIEW ONLY. Install after nutrition-daily-meal-lock-order-v1.sql. No new grants, tables or data.
-- 1. The first daily reference saved by a student under the daily session checked access, waited on the
-- client row (foreign key) while staff archived the record, and was then stored in the archived record.
-- Take the weak organization lock at the same gate, as meals do: access and archive are checked after it.
-- Every other path, check and text of the function stays the same.
-- 2. Meals, daily references and personal plan changes give up on any single lock after 5 seconds, like the
-- newer functions; several waits in one request can add up. The professional meal path shares this limit.
-- Fail closed if an installed function is not the reviewed one.
do $lock_order$
declare target constant regprocedure:='app_private.student_nutrition_targets_save(uuid,uuid,jsonb)'::regprocedure;source text;f regprocedure;
 needle constant text:='if not app_private.participant_daily_allowed(p_org,p_client) then perform app_private.require_sensitive_session(p_org);end if;';
 replacement constant text:='if app_private.participant_daily_allowed(p_org,p_client) then perform 1 from public.organizations where id=p_org for key share;else perform app_private.require_sensitive_session(p_org);end if;';
begin
 source:=pg_get_functiondef(target);
 if (length(source)-length(replace(source,needle,'')))/length(needle)<>1
 or strpos(source,'if not app_private.nutrition_self_allowed(p_org,p_client,true)')<=strpos(source,needle)
 or strpos(source,'insert into public.nutrition_personal_targets(')<=strpos(source,needle)
 then raise exception 'Unexpected target write gate: review required';end if;
 execute replace(source,needle,replacement);
 if strpos((select prosrc from pg_proc where oid='app_private.nutrition_meal_save_scoped(uuid,uuid,jsonb,boolean)'::regprocedure),'if p_personal and app_private.participant_daily_allowed(p_org,p_client) then perform 1 from public.organizations where id=p_org for key share;')=0
 or strpos((select prosrc from pg_proc where oid='app_private.student_nutrition_plan_change(uuid,uuid,jsonb)'::regprocedure),'perform 1 from public.organizations where id=p_org for key share;')=0
 then raise exception 'Earlier lock order corrections missing: review required';end if;
 foreach f in array array[target,'app_private.nutrition_meal_save_scoped(uuid,uuid,jsonb,boolean)'::regprocedure,'app_private.student_nutrition_plan_change(uuid,uuid,jsonb)'::regprocedure] loop
  if (select proconfig from pg_proc where oid=f) is distinct from array['search_path=""'] then raise exception 'Unexpected function settings: review required';end if;
  execute format('alter function %s set lock_timeout=%L',f,'5s');
 end loop;
end;$lock_order$;
