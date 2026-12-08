/** Narrow, offline preparation of catalog security inspection.
 * No connection, credentials, personal rows, function execution or remediation. */
const publicTables=['nutrition_capabilities','nutrition_meals','nutrition_meal_versions','nutrition_meal_items','nutrition_personal_targets','nutrition_personal_target_versions'].map(n=>'public.'+n);
const privateTables=['nutrition_requests','nutrition_events','nutrition_personal_target_requests','nutrition_personal_plan_versions','nutrition_personal_plan_entries','participant_session_policy','participant_session_policy_versions','aura_migrations','aura_private_activation','aura_private_plan_activation','aura_private_daily_session_activation'].map(n=>'app_private.'+n);
const signatures=[
 'student_nutrition_context(uuid,uuid)','student_nutrition_meal_save(uuid,uuid,jsonb)','student_nutrition_diary(uuid,uuid,date,uuid)','student_nutrition_history(uuid,uuid,uuid,bigint)','student_nutrition_request_status(uuid,uuid,uuid)',
 'student_nutrition_targets_save(uuid,uuid,jsonb)','student_nutrition_targets_read(uuid,uuid,date)','student_nutrition_targets_request_status(uuid,uuid,uuid)','student_nutrition_targets_history(uuid,uuid,date,bigint)',
 'student_nutrition_export(uuid,uuid)','student_nutrition_plan_read(uuid,uuid)','student_nutrition_plan_export(uuid,uuid)','student_nutrition_plan_change(uuid,uuid,jsonb)','student_nutrition_plan_change_status(uuid,uuid,uuid)','student_nutrition_plan_feedback_export(uuid,uuid)','student_nutrition_plan_feedback_history(uuid,uuid,bigint)','student_session_requirement(uuid,uuid)'
];
const publicFunctions=signatures.map(n=>'public.aura_'+n),privateFunctions=signatures.map(n=>'app_private.'+n);
const literal=(s:string)=>"'"+s.replaceAll("'","''")+"'";
const list=(s:readonly string[])=>s.map(literal).join(',');
export const privatePilotTableNames=[...publicTables,...privateTables];
const tableNames=privatePilotTableNames,functionNames=[...publicFunctions,...privateFunctions];
// Table-level privileges and column-level grants are separate. A deny on
// table INSERT/UPDATE does not prove that no writable column grants exist.
export const securitySelect=`with expected_tables as (
 select name, name like 'public.%' as readable from unnest(array[${list(tableNames)}]) name
), expected_functions as (
 select name, name like 'public.%' as wrapper from unnest(array[${list(functionNames)}]) name
), tables as (
 select e.name, coalesce(c.relkind in ('r','p') and (c.relrowsecurity or e.name='app_private.aura_migrations')
 and not has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 and not has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
 and not has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 and not has_any_column_privilege('authenticated',c.oid,'INSERT,UPDATE,REFERENCES')
 and case when e.readable then has_table_privilege('authenticated',c.oid,'SELECT') and exists(select 1 from pg_policy p where p.polrelid=c.oid and p.polcmd in ('r','*'))
 else not has_table_privilege('authenticated',c.oid,'SELECT') and not has_any_column_privilege('authenticated',c.oid,'SELECT') end,false) as ok
 from expected_tables e left join pg_class c on c.oid=to_regclass(e.name)
), functions as (
 select e.name,coalesce(p.prokind='f' and (not e.wrapper or not p.prosecdef)
 and not has_function_privilege('anon',p.oid,'EXECUTE')
 and has_function_privilege('authenticated',p.oid,'EXECUTE')
 and coalesce(p.proconfig @> array['search_path=""'],false),false) as ok
 from expected_functions e left join pg_proc p on p.oid=to_regprocedure(e.name)
)
select jsonb_build_object(
 'tables',(select jsonb_object_agg(name,ok) from tables),
 'functions',(select jsonb_object_agg(name,ok) from functions),
 'unexpectedPublicRpcCount',(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and (p.proname like 'aura_student_nutrition_%' or p.proname='aura_student_session_requirement')
 and not exists(select 1 from expected_functions e where e.wrapper and to_regprocedure(e.name)=p.oid))
) as inventory`;
export const securitySql='begin transaction read only;\n'+securitySelect+';\nrollback;\n';
function exact(value:unknown,keys:readonly string[]):value is Record<string,boolean>{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const r=value as Record<string,unknown>;
 return Object.keys(r).length===keys.length&&keys.every(k=>Object.hasOwn(r,k)&&typeof r[k]==='boolean');
}
export function assessSecurity(observed:unknown){
 const r=observed as {tables?:unknown;functions?:unknown;unexpectedPublicRpcCount?:unknown}|null;
 if(!r||!exact(r.tables,tableNames)||!exact(r.functions,functionNames)||typeof r.unexpectedPublicRpcCount!=='number'||!Number.isSafeInteger(r.unexpectedPublicRpcCount)||r.unexpectedPublicRpcCount<0)return {status:'STOP_INVALID_SECURITY_INVENTORY',failures:[] as string[]};
 const failures=[...Object.entries(r.tables),...Object.entries(r.functions)].filter(([,ok])=>!ok).map(([name])=>name);
 if(r.unexpectedPublicRpcCount)failures.push('unexpected public student nutrition RPC signatures');
 return {status:failures.length?'STOP_SECURITY_DRIFT':'CATALOG_CHECKS_MATCH_NOT_RELEASE_APPROVAL',failures};
}
