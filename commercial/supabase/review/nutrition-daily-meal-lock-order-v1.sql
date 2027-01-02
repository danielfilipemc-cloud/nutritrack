-- REVIEW ONLY. Install after nutrition-new-meal-mass.sql. No new grants, tables or data.
-- Lock order correction. Staff actions lock the organization first and then the client. A meal
-- saved by its own student under the daily session skipped require_sensitive_session, which takes
-- the organization lock, so it locked the client first (nutrition_meals foreign key) and needed the
-- organization later (nutrition_requests foreign key): PostgreSQL cancelled one of the two requests
-- with a deadlock. Take the weak organization lock at the same gate: one order for all, and students
-- still do not wait for each other. Access and archive are now checked after that wait, so a meal can no
-- longer enter a record archived meanwhile.
-- Every other path, check and text of the function stays the same.
-- Fail closed if the installed gate is not the reviewed one.
do $lock_order$
declare target constant regprocedure:='app_private.nutrition_meal_save_scoped(uuid,uuid,jsonb,boolean)'::regprocedure;source text;
 needle constant text:='if not (p_personal and app_private.participant_daily_allowed(p_org,p_client)) then perform app_private.require_sensitive_session(p_org);end if;';
 replacement constant text:='if p_personal and app_private.participant_daily_allowed(p_org,p_client) then perform 1 from public.organizations where id=p_org for key share;else perform app_private.require_sensitive_session(p_org);end if;';
begin
 source:=pg_get_functiondef(target);
 if (length(source)-length(replace(source,needle,'')))/length(needle)<>1
 or strpos(source,'nutrition_scope_allowed(p_org,p_client,p_personal,true)')<=strpos(source,needle)
 or strpos(source,'insert into public.nutrition_meals(')<=strpos(source,needle)
 then raise exception 'Unexpected meal write gate: review required';end if;
 execute replace(source,needle,replacement);
end;$lock_order$;
