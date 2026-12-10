import {nutritionRequest} from './nutrition-request';
import type {StudentModuleRpcClient} from './student-module-transports';
export const kinds={export:'Acesso aos dados',erasure:'Eliminação de dados'} as const;
export const statuses={requested:'Recebido',in_review:'Em análise',blocked:'A aguardar resolução',responded:'Resposta registada',withdrawn:'Retirado'} as const;
export const reasons={identity:'Verificação de identidade',scope:'Âmbito do pedido',retention:'Revisão de conservação',technical:'Impedimento técnico',other:'Outro impedimento'} as const;
export const outcomes={provided:'Pedido satisfeito (declaração manual)',partial:'Resposta parcial',declined:'Pedido recusado'} as const;
export const operations={create:'Pedido criado',review:'Análise iniciada',block:'Impedimento registado',respond:'Resposta registada',withdraw:'Pedido retirado'} as const;
export type Kind=keyof typeof kinds;export type Reason=keyof typeof reasons;export type Outcome=keyof typeof outcomes;export type Operation=keyof typeof operations;
export type PrivacyCase={id:string;organizationId:string;kind:Kind;status:keyof typeof statuses;revision:number;blockReason:Reason|null;outcome:Outcome|null;createdAt:string;updatedAt:string;subjectId:string|null;reference:string|null};
export type PrivacyCases={organizationId:string|null;organizations:{id:string;name:string}[];items:PrivacyCase[];nextCursor:string|null;selected:PrivacyCase|null;events:{revision:number;operation:Operation;recordedAt:string}[]};
export type CaseCommand={organizationId:string;id:string;requestId:string;expected:number;op:Operation;body:unknown};
const exact=(x:unknown,k:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const key=<T extends object>(x:unknown,o:T):x is keyof T=>typeof x==='string'&&Object.hasOwn(o,x);
const count=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const stamp=(x:unknown):x is string=>typeof x==='string'&&x.length<=40&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(x)&&Number.isFinite(Date.parse(x));
export const validReference=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{4,79}$/.test(x);
const fail=():never=>{throw Error('Pedidos de privacidade indisponíveis.');};
export function openCase(p:PrivacyCase){return p.status!=='responded'&&p.status!=='withdrawn';}
function parseCase(x:unknown,org:string|null,orgs:string[]):PrivacyCase{
 if(!exact(x,['id','organizationId','kind','status','revision','blockReason','outcome','createdAt','updatedAt','subjectId','reference'])||!uuid(x.id)||!uuid(x.organizationId)||(org?x.organizationId!==org:!orgs.includes(x.organizationId))||!key(x.kind,kinds)||!key(x.status,statuses)||!count(x.revision,1,201)||!stamp(x.createdAt)||!stamp(x.updatedAt)||Date.parse(x.updatedAt)<Date.parse(x.createdAt))return fail();
 if(x.status==='blocked'?!key(x.blockReason,reasons):x.blockReason!==null)return fail();
 if(x.status==='responded'?!key(x.outcome,outcomes):x.outcome!==null)return fail();
 if(org?(!uuid(x.subjectId)||(x.status==='responded'?!validReference(x.reference):x.reference!==null)):(x.subjectId!==null||x.reference!==null))return fail();
 return x as PrivacyCase;
}
export function parsePrivacyCases(raw:unknown,org:string|null,after:string|null,selected:string|null):PrivacyCases{
 if(!exact(raw,['organizationId','organizations','items','nextCursor','selected','events'])||raw.organizationId!==org||!Array.isArray(raw.organizations)||raw.organizations.length>100||org&&raw.organizations.length||!Array.isArray(raw.items)||raw.items.length>25||!Array.isArray(raw.events)||raw.events.length>201)return fail();
 let prev='';const organizations=raw.organizations.map(x=>{if(!exact(x,['id','name'])||!uuid(x.id)||x.id<=prev||typeof x.name!=='string'||!x.name.trim()||x.name.length>200)return fail();prev=x.id;return {id:x.id,name:x.name};});
 const orgs=organizations.map(x=>x.id);prev=after??'';
 const items=raw.items.map(x=>{const p=parseCase(x,org,orgs);if(p.id<=prev)return fail();prev=p.id;return p;});
 if(raw.nextCursor!==null&&(!uuid(raw.nextCursor)||items.length!==25||raw.nextCursor!==items.at(-1)?.id))return fail();
 const detail=raw.selected===null?null:parseCase(raw.selected,org,orgs);
 if((detail?.id??null)!==selected||raw.events.length!==(detail?.revision??0))return fail();
 let state='';const events=raw.events.map((x,i)=>{
  if(!exact(x,['revision','operation','recordedAt'])||x.revision!==i+1||!key(x.operation,operations)||!stamp(x.recordedAt))return fail();
  if(i===0&&x.operation==='create')state='requested';
  else if(x.operation==='review'&&['requested','blocked'].includes(state))state='in_review';
  else if(x.operation==='block'&&state==='in_review')state='blocked';
  else if(x.operation==='respond'&&state==='in_review')state='responded';
  else if(x.operation==='withdraw'&&['requested','blocked','in_review'].includes(state))state='withdrawn';
  else return fail();
  return x as PrivacyCases['events'][number];
 });
 if(detail&&state!==detail.status)return fail();
 return {organizationId:org,organizations,items,nextCursor:raw.nextCursor,selected:detail,events};
}
export function createPrivacyCasesPort(client:StudentModuleRpcClient,user:string,org:string|null){
 if(!uuid(user)||org!==null&&!uuid(org))return fail();
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal){const r=await nutritionRequest(signal,s=>client.rpc(name,{u:user,...args}).abortSignal(s));if(signal.aborted||r.error)return fail();return r.data;}
 return {
 async read(after:string|null,selected:string|null,signal:AbortSignal){if([after,selected].some(x=>x!==null&&!uuid(x)))return fail();return parsePrivacyCases(await call('aura_privacy_cases_read_v1',{o:org,after_id:after,selected},signal),org,after,selected);},
 async action(c:CaseCommand,signal:AbortSignal){
  if(!uuid(c.organizationId)||org&&c.organizationId!==org||!uuid(c.id)||!uuid(c.requestId)||!count(c.expected,0,200)||!key(c.op,operations)||(org?!['review','block','respond'].includes(c.op):!['create','withdraw'].includes(c.op))||(c.op==='create'?c.expected!==0:c.expected===0))return fail();
  const b=c.body;
  if(c.op==='create'){if(!exact(b,['kind'])||!key(b.kind,kinds))return fail();}
  else if(c.op==='block'){if(!exact(b,['reason'])||!key(b.reason,reasons))return fail();}
  else if(c.op==='respond'){if(!exact(b,['outcome','reference'])||!key(b.outcome,outcomes)||!validReference(b.reference))return fail();}
  else if(!exact(b,[]))return fail();
  const r=await call('aura_privacy_case_action_v1',{o:c.organizationId,manager:!!org,cid:c.id,rid:c.requestId,expected:c.expected,op:c.op,b:c.body},signal);
  if(!exact(r,['id','requestId','revision','replayed'])||r.id!==c.id||r.requestId!==c.requestId||r.revision!==c.expected+1||typeof r.replayed!=='boolean')return fail();return r;
 }
 };
}
