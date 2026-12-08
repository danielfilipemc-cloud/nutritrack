/** Offline preparation of READ ONLY inspection. Never connects, installs or enables features. */
import {isDeepStrictEqual} from 'node:util';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {privateDailySessionActivation} from './private-daily-session-activation';
import {securitySql} from './pilot-private-security';
import {definitionSql} from './pilot-private-definitions';

const registries=['app_private.aura_migrations','app_private.aura_private_activation','app_private.aura_private_plan_activation','app_private.aura_private_daily_session_activation'] as const;
const reviewedTables=['app_private.nutrition_assisted_delivery_receipts','app_private.nutrition_food_snapshot_v2','app_private.nutrition_recipe_snapshot_v2','app_private.nutrition_recipe_food_snapshot_v2','app_private.nutrition_plan_snapshot_v2','app_private.nutrition_plan_option_snapshot_v2','app_private.nutrition_plan_consumption_snapshot_v2','app_private.nutrition_snapshot_receipt_v2'] as const;
const reviewedFunctions=['app_private.nutrition_new_meal_items_plausible','app_private.nutrition_review_document_mass','app_private.nutrition_assisted_delivery_v1','app_private.nutrition_snapshot_commit_v2'] as const;
const literal=(s:string)=>"'"+s.replaceAll("'","''")+"'";
const list=(s:readonly string[])=>s.map(literal).join(',');
const readonly=(s:string)=>'begin transaction read only;\n'+s+';\nrollback;\n';
type Catalog={registries:Record<string,boolean>;reviewTables:Record<string,boolean>;reviewFunctions:string[]};
type MarkerResults={canonical:unknown;initial:unknown;plan:unknown;session:unknown;markerCounts:unknown};
export async function pilotPrivateInventory(){
 const {manifest}=await privateDailySessionActivation();
 const expected={canonical:manifest.canonicalChecksums,initial:manifest.previousSources,plan:manifest.previousPlanSources,session:manifest.sources,markerCounts:[1,1,1]};
 const catalogSelect=`select jsonb_build_object(
 'registries',(select jsonb_object_agg(n,to_regclass(n) is not null) from unnest(array[${list(registries)}]) n),
 'reviewTables',(select jsonb_object_agg(n,to_regclass(n) is not null) from unnest(array[${list(reviewedTables)}]) n),
 'reviewFunctions',coalesce((select jsonb_agg(distinct ns.nspname||'.'||p.proname) from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname||'.'||p.proname in (${list(reviewedFunctions)})),'[]'::jsonb)
 ) as inventory`;
 // This second query is only allowed after catalog phase found ALL registries.
 // No application rows, account identities, credentials, or personal data.
 const markerSelect=`select jsonb_build_object(
 'canonical',(select jsonb_object_agg(name,checksum) from app_private.aura_migrations),
 'initial',(select sources from app_private.aura_private_activation where id),
 'plan',(select sources from app_private.aura_private_plan_activation where id),
 'session',(select sources from app_private.aura_private_daily_session_activation where id),
 'markerCounts',jsonb_build_array((select count(*) from app_private.aura_private_activation),(select count(*) from app_private.aura_private_plan_activation),(select count(*) from app_private.aura_private_daily_session_activation))
 ) as inventory`;
 return {target:manifest.target,expected,catalogSelect,markerSelect,catalogSql:readonly(catalogSelect),markerSql:readonly(markerSelect),securitySql,definitionSql,status:'NOT_OBSERVED' as const};
}
function exactBooleanInventory(value:unknown,keys:readonly string[]):value is Record<string,boolean>{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const obj=value as Record<string,unknown>;
 return Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k)&&typeof obj[k]==='boolean');
}
export function assessCatalog(observed:unknown){
 const c=observed as Catalog|null;
 if(!c||!exactBooleanInventory(c.registries,registries)||!exactBooleanInventory(c.reviewTables,reviewedTables)||!Array.isArray(c.reviewFunctions)||!c.reviewFunctions.every(f=>typeof f==='string'&&(reviewedFunctions as readonly string[]).includes(f)))return 'STOP_INVALID_INVENTORY';
 if(Object.values(c.reviewTables).some(Boolean)||c.reviewFunctions.length)return 'STOP_REVIEW_OBJECTS_PRESENT';
 if(!Object.values(c.registries).every(Boolean))return 'STOP_MISSING_OR_PARTIAL_REGISTRY';
 return 'COMPARE_MARKERS_ONLY';
}
export async function assessMarkers(observed:unknown){
 const {expected}=await pilotPrivateInventory();
 return isDeepStrictEqual(observed,expected)?'SOURCE_MARKERS_MATCH_NOT_RELEASE_APPROVAL':'STOP_MARKER_MISMATCH';
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 void pilotPrivateInventory().then(v=>console.log(JSON.stringify({target:v.target,expected:v.expected,catalogSql:v.catalogSql,markerSql:v.markerSql,securitySql:v.securitySql,definitionSql:v.definitionSql,status:v.status},null,2))).catch(()=>{console.error('Offline inventory preparation failed. No remote action attempted.');process.exitCode=1;});
}
