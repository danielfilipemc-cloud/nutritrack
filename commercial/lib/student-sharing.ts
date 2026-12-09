import {nutritionRequest} from './nutrition-request';
import {validDate} from './validation';
import type {StudentModuleRpcClient} from './student-module-transports';
import type {TrainingScope} from './training-contract';
export const compositionFields={bodyFatPct:'Gordura corporal (%)',fatMassKg:'Massa gorda (kg)',fatFreeMassKg:'Massa isenta de gordura (kg)',leanSoftTissueKg:'Massa magra de tecidos moles (kg)'} as const;
export type ShareKind='goal'|'composition';
export type ShareField='due_on'|keyof typeof compositionFields;
export type ShareStatus={sourceId:string;revision:number;sourceRevision:number;contextRevision:number|null;fields:ShareField[];active:boolean;visible:boolean};
export type ShareRecipient={userId:string;linkedAt:string};
export type ShareCommand={recipient:ShareRecipient|null;sourceId:string;expected:number;sourceRevision:number;contextRevision:number|null;fields:ShareField[];active:boolean;requestId:string};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,keys:string[]):x is Record<string,unknown>=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const recipient=(x:unknown):x is ShareRecipient=>exact(x,['userId','linkedAt'])&&uuid(x.userId)&&typeof x.linkedAt==='string'&&Number.isFinite(Date.parse(x.linkedAt));
const rev=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=1&&x<=1000000;
const date=(x:unknown):x is string=>typeof x==='string'&&validDate(x)&&x>='2000-01-01'&&x<='2100-12-31';
const fail=():never=>{throw Error('Partilha inválida.');};
const allowed=(k:ShareKind,f:unknown):f is ShareField=>typeof f==='string'&&(k==='goal'?f==='due_on':Object.hasOwn(compositionFields,f));
function fields(k:ShareKind,v:unknown):ShareField[]{if(!Array.isArray(v)||v.length>4||v.some(x=>!allowed(k,x))||new Set(v).size!==v.length)return fail();return v;}
export function parseShareStatus(raw:unknown,kind:ShareKind){
 if(!exact(raw,['items','hasMore','canWrite','recipient'])||!Array.isArray(raw.items)||raw.items.length>100||typeof raw.hasMore!=='boolean'||raw.hasMore&&raw.items.length!==100||typeof raw.canWrite!=='boolean'||(raw.recipient!==null&&(!raw.canWrite||!recipient(raw.recipient))))return fail();
 const seen=new Set<string>();
 const items:ShareStatus[]=raw.items.map(x=>{
  if(!exact(x,['sourceId','revision','sourceRevision','contextRevision','fields','active','visible'])||!uuid(x.sourceId)||seen.has(x.sourceId)||!rev(x.revision)||!rev(x.sourceRevision)||(kind==='goal'?x.contextRevision!==null:!rev(x.contextRevision))||typeof x.active!=='boolean'||typeof x.visible!=='boolean'||x.visible&&!x.active)return fail();
  const f=fields(kind,x.fields);if(!x.active&&f.length||x.active&&kind==='composition'&&!f.length)return fail();
  seen.add(x.sourceId);return {...x,fields:f} as ShareStatus;
 });
 return {items,hasMore:raw.hasMore,canWrite:raw.canWrite,recipient:raw.recipient as ShareRecipient|null};
}
export type SharedGoal={kind:'goal';sourceId:string;revision:number;data:{title:string;state:'active'|'completed'|'cancelled';due_on?:string|null}};
export type SharedComposition={kind:'composition';sourceId:string;revision:number;data:{day:string;method:'bia'|'dxa'}&Partial<Record<keyof typeof compositionFields,number>>};
export function parseSharedResults(raw:unknown,today:string):(SharedGoal|SharedComposition)[]{
 if(!date(today)||!Array.isArray(raw)||raw.length>100)return fail();
 const seen=new Set<string>();
 return raw.map(x=>{
  if(!exact(x,['kind','sourceId','revision','data'])||!uuid(x.sourceId)||!rev(x.revision)||!object(x.data)||(x.kind!=='goal'&&x.kind!=='composition'))return fail();
  const key=x.kind+':'+x.sourceId;if(seen.has(key))return fail();seen.add(key);const d=x.data;
  if(x.kind==='goal'){
   if(!exact(d,Object.hasOwn(d,'due_on')?['title','state','due_on']:['title','state'])||typeof d.title!=='string'||!d.title.trim()||d.title.length>160||!['active','completed','cancelled'].includes(String(d.state))||Object.hasOwn(d,'due_on')&&d.due_on!==null&&!date(d.due_on))return fail();
   return x as SharedGoal;
  }
  if(!date(d.day)||d.day>today||(d.method!=='bia'&&d.method!=='dxa'))return fail();
  const ks=Object.keys(d).filter(k=>k!=='day'&&k!=='method');
  if(!ks.length||ks.some(k=>!allowed('composition',k)||typeof d[k]!=='number'||!Number.isFinite(d[k])||Number(d[k])<=0||Number(d[k])>(k==='bodyFatPct'?99.99:500)||Math.round(Number(d[k])*100)/100!==d[k])||d.method==='bia'&&Object.hasOwn(d,'leanSoftTissueKg')||d.method==='dxa'&&Object.hasOwn(d,'fatFreeMassKg'))return fail();
  return x as SharedComposition;
 });
}
export function createSharingPort(client:StudentModuleRpcClient,scope:TrainingScope,user:string,today:string){
 if(!uuid(scope.organizationId)||!uuid(scope.clientId)||!uuid(user))return fail();
 const base={p_org:scope.organizationId,p_client:scope.clientId,p_user:user};
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal){
  const r=await nutritionRequest(signal,s=>client.rpc(name,{...base,...args}).abortSignal(s));
  if(signal.aborted||r.error)return fail();return r.data;
 }
 return {
  async student(signal:AbortSignal){return parseSharedResults(await call('aura_student_shared_results_v1',{},signal),today);},
  async list(kind:ShareKind,signal:AbortSignal){return parseShareStatus(await call('aura_share_staff_list_v1',{p_kind:kind},signal),kind);},
  async save(kind:ShareKind,c:ShareCommand,signal:AbortSignal){
   if(!uuid(c.requestId)||!uuid(c.sourceId)||!rev(c.sourceRevision)||!(c.expected===0||rev(c.expected))||(kind==='goal'?c.contextRevision!==null:!rev(c.contextRevision))||typeof c.active!=='boolean'||(c.active?!recipient(c.recipient):c.recipient!==null))return fail();
   fields(kind,c.fields);
   const v=await call('aura_share_staff_save_v1',{p_kind:kind,p_source:c.sourceId,p_expected:c.expected,p_source_revision:c.sourceRevision,p_context_revision:c.contextRevision,p_fields:c.fields,p_active:c.active,p_request:c.requestId,p_recipient:c.recipient?.userId??null,p_linked_at:c.recipient?.linkedAt??null},signal);
   if(!exact(v,['requestId','revision','replayed'])||v.requestId!==c.requestId||v.revision!==c.expected+1||typeof v.replayed!=='boolean')return fail();return v;
  }
 };
}
