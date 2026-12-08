/** Offline-prepared fingerprints of selected AURA definitions, not an authorization check.
 * No application data, credentials, function invocation or schema change. */
import {privatePilotTableNames} from './pilot-private-security';
const list=privatePilotTableNames.map(n=>"'"+n+"'").join(',');
export const definitionSelect=`with objects as (
 select 'table:'||n.nspname||'.'||c.relname as name,
 jsonb_build_object('kind',c.relkind,'rls',c.relrowsecurity,'forceRls',c.relforcerowsecurity) as definition
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname||'.'||c.relname in (${list})
 union all
 select 'policy:'||n.nspname||'.'||c.relname||':'||p.polname,
 jsonb_build_object('command',p.polcmd,'permissive',p.polpermissive,
 'roles',(select jsonb_agg(case when x=0 then 'PUBLIC' else pg_get_userbyid(x)::text end order by (case when x=0 then 'PUBLIC' else pg_get_userbyid(x)::text end) collate "C") from unnest(p.polroles) x),
 'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid))
 from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace
 where n.nspname||'.'||c.relname in (${list})
 union all
 select 'trigger:'||n.nspname||'.'||c.relname||':'||t.tgname,
 jsonb_build_object('definition',pg_get_triggerdef(t.oid,false),'enabled',t.tgenabled)
 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
 where not t.tgisinternal and n.nspname||'.'||c.relname in (${list})
 union all
 select 'routine:'||p.oid::regprocedure::text,
 jsonb_build_object('definition',pg_get_functiondef(p.oid),'configuration',p.proconfig,'kind',p.prokind)
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','app_private') and p.prokind in ('f','p')
 and p.proname ~ '^(aura_student_nutrition_|aura_student_session_|aura_nutrition_|nutrition_|student_nutrition_|student_session_|participant_)'
 )
 select jsonb_build_object('format','aura.private-definitions.v1','postgresMajor',current_setting('server_version_num')::integer/10000,
 'fingerprints',coalesce(jsonb_object_agg(name,encode(sha256(convert_to(definition::text,'UTF8')),'hex')),'{}'::jsonb)) as inventory from objects`;
export const definitionSql='begin transaction read only;\nset local search_path=pg_catalog;\n'+definitionSelect+';\nrollback;\n';
type DefinitionInventory={format:'aura.private-definitions.v1';postgresMajor:number;fingerprints:Record<string,string>};
function valid(v:unknown):v is DefinitionInventory{
 if(!v||typeof v!=='object'||Array.isArray(v))return false;
 const a=v as Partial<DefinitionInventory>,f=a.fingerprints;
 return a.format==='aura.private-definitions.v1'&&Number.isInteger(a.postgresMajor)&&!!f&&typeof f==='object'&&!Array.isArray(f)&&Object.keys(f).length>0&&Object.entries(f).every(([k,h])=>/^(table|policy|trigger|routine):/.test(k)&&typeof h==='string'&&/^[a-f0-9]{64}$/.test(h))&&privatePilotTableNames.every(n=>Object.hasOwn(f,'table:'+n));
}
export function assessDefinitions(expected:unknown,observed:unknown){
 if(!valid(expected)||!valid(observed))return {status:'STOP_INVALID_DEFINITION_INVENTORY',missing:[],extra:[],changed:[]};
 if(expected.postgresMajor!==observed.postgresMajor)return {status:'STOP_POSTGRES_MAJOR_MISMATCH',missing:[],extra:[],changed:[]};
 const a=expected.fingerprints,b=observed.fingerprints,missing=Object.keys(a).filter(k=>!Object.hasOwn(b,k)).sort(),extra=Object.keys(b).filter(k=>!Object.hasOwn(a,k)).sort(),changed=Object.keys(a).filter(k=>Object.hasOwn(b,k)&&a[k]!==b[k]).sort();
 return {status:missing.length||extra.length||changed.length?'STOP_DEFINITION_DRIFT':'DEFINITIONS_MATCH_NOT_RELEASE_APPROVAL',missing,extra,changed};
}
