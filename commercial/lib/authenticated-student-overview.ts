import {personalNutritionOverview} from './personal-overview';
import {personalAssessmentOverview} from './personal-assessment-overview';
import {validDate} from './validation';

export type StudentScope={organizationId:string;clientId:string};
export type StudentOverviewPort={
 identity(signal:AbortSignal):Promise<string|null>;
 links(userId:string,signal:AbortSignal):Promise<unknown>;
 requirement(scope:StudentScope,signal:AbortSignal):Promise<unknown>;
 nutrition(scope:StudentScope,day:string,signal:AbortSignal):Promise<unknown>;
 assessment(scope:StudentScope,signal:AbortSignal):Promise<unknown>;
};
type Source<T>={status:'ready';value:T}|{status:'unavailable'};
const deny=():never=>{throw Error('Acesso ao acompanhamento indisponível.');};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const object=(x:unknown,keys:string[])=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const active=(signal:AbortSignal)=>{if(signal.aborted)deny();};
export const studentScopeKey=(s:StudentScope)=>s.organizationId+':'+s.clientId;
export function parseStudentOverviewLinks(raw:unknown){
 if(!Array.isArray(raw)||raw.length>100)return deny();
 const seen=new Set<string>();
 return raw.map(r=>{
  if(!object(r,['organization_id','client_id','user_id','revoked_at'])||!uuid(r.organization_id)||!uuid(r.client_id)||!uuid(r.user_id)||r.revoked_at!==null)return deny();
  const scope={organizationId:r.organization_id,clientId:r.client_id},key=studentScopeKey(scope);
  if(seen.has(key))return deny();seen.add(key);
  return {...scope,userId:r.user_id as string};
 });
}
export function requireStudentOverviewSession(raw:unknown,now: number){
 if(!object(raw,['mode','satisfied','sessionExpiresAt','reason','maximumDays']))return deny();
 const r=raw as Record<string,unknown>;
 if(!Number.isFinite(now)||r.satisfied!==true||r.reason!=='none')return deny();
 if(r.mode==='daily'){
  if(![7,30].includes(r.maximumDays as number)||typeof r.sessionExpiresAt!=='string'||!Number.isFinite(Date.parse(r.sessionExpiresAt))||Date.parse(r.sessionExpiresAt)<=now)return deny();
 }else if(r.mode!=='recent'||r.maximumDays!==null||r.sessionExpiresAt!==null)return deny();
}
/** Server-verified account discovery; no local cache or role inference. */
export async function discoverStudentOverviewScopes(port:StudentOverviewPort,signal:AbortSignal){
 active(signal);const userId=await port.identity(signal);active(signal);if(!uuid(userId))return deny();
 const links=parseStudentOverviewLinks(await port.links(userId,signal));active(signal);
 if(links.some(l=>l.userId!==userId)||await port.identity(signal)!==userId)return deny();
 active(signal);return {userId,scopes:links.map(({organizationId,clientId})=>({organizationId,clientId}))};
}
async function independent<T>(read:()=>Promise<T>):Promise<Source<T>>{
 try{return {status:'ready',value:await read()};}catch{return {status:'unavailable'};}
}
/** Before and after reads, recheck verified identity, exact active link and
 * server-side private session. Each RPC is independently authoritative.
 * Never publish partially successful results if the shared gate changed. */
export async function loadStudentOverview(port:StudentOverviewPort,userId:string,scope:StudentScope,day:string,signal:AbortSignal,now=()=>Date.now()){
 if(!uuid(userId)||!uuid(scope.organizationId)||!uuid(scope.clientId)||!validDate(day))return deny();
 async function gate(){
  active(signal);const discovered=await discoverStudentOverviewScopes(port,signal);
  if(discovered.userId!==userId||!discovered.scopes.some(s=>studentScopeKey(s)===studentScopeKey(scope)))return deny();
  requireStudentOverviewSession(await port.requirement(scope,signal),now());active(signal);
 }
 await gate();
 const [nutrition,assessment]=await Promise.all([
  independent(async()=>personalNutritionOverview(await port.nutrition(scope,day,signal),day)),
  independent(async()=>personalAssessmentOverview(await port.assessment(scope,signal),day))
 ]);
 await gate();active(signal);
 return {nutrition,assessment};
}
