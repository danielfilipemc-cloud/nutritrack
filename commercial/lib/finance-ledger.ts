import {nutritionRequest} from './nutrition-request';
import {validDate} from './validation';
import {parseBusinessPage,type BusinessPage} from './business-management';
import type {StudentModuleRpcClient} from './student-module-transports';
export const methods={cash:'Numerário',transfer:'Transferência',mbway:'MB WAY',card:'Cartão',other:'Outro'} as const;
export type Method=keyof typeof methods;
export type Obligation={agreementId:string;amountCents:number;dueOn:string;revision:number;voided:boolean;receivedCents:number};
export type Entry={id:string;seq:number;kind:'receipt'|'reverse'|'void';amountCents:number;receivedOn:string|null;method:Method|null;reverses:string|null;reason:string|null;recordedAt:string};
export type FinanceSummary={assessedCents:number;receivedCents:number;outstandingCents:number;overdueCents:number;unassessed:number};
export type FinancePage={business:BusinessPage;obligations:Obligation[];selectedAgreement:string|null;entries:Entry[];summary:FinanceSummary};
export type FinanceCommand={agreementId:string;requestId:string;expected:number;op:'open'|'receipt'|'reverse'|'void';body:unknown};
const exact=(x:unknown,keys:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const count=(x:unknown,min=0,max=Number.MAX_SAFE_INTEGER):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const day=(x:unknown):x is string=>typeof x==='string'&&validDate(x)&&x>='2000-01-01'&&x<='2100-12-31';
const method=(x:unknown):x is Method=>typeof x==='string'&&Object.hasOwn(methods,x);
const reason=(x:unknown):x is string=>typeof x==='string'&&x.trim()===x&&x.length>=2&&x.length<=240&&!/[\x00-\x1f\x7f]/.test(x);
const stamp=(x:unknown):x is string=>typeof x==='string'&&x.length<=40&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(x)&&Number.isFinite(Date.parse(x));
const fail=():never=>{throw Error('Registos financeiros indisponíveis.');};
export function balance(o:Obligation){return o.voided?0:o.amountCents-o.receivedCents;}
export function financeStatus(o:Obligation,day:string){return o.voided?'Anulado':balance(o)===0?'Liquidado':o.dueOn<day?'Em atraso':o.receivedCents>0?'Parcial':'Por receber';}
export function parseFinancePage(raw:unknown,org:string,client:string|null,after:string|null,selected:string|null):FinancePage{
 if(!exact(raw,['business','obligations','selectedAgreement','entries','summary'])||raw.selectedAgreement!==selected||!Array.isArray(raw.obligations)||raw.obligations.length>100||!Array.isArray(raw.entries)||raw.entries.length>201)return fail();
 const business=parseBusinessPage(raw.business,org,client,after);
 if(selected!==null&&(!uuid(selected)||!business.agreements.some(a=>a.id===selected)))return fail();
 let prev='';
 const obligations:Obligation[]=raw.obligations.map(x=>{
  if(!exact(x,['agreementId','amountCents','dueOn','revision','voided','receivedCents'])||!uuid(x.agreementId)||x.agreementId<=prev||!count(x.amountCents,1,9999999)||!business.agreements.some(a=>a.id===x.agreementId&&a.priceCents===x.amountCents)||!day(x.dueOn)||!count(x.revision,1,202)||typeof x.voided!=='boolean'||!count(x.receivedCents,0,x.amountCents)||x.voided&&x.receivedCents!==0)return fail();
  prev=x.agreementId;return x as Obligation;
 });
 const obligation=obligations.find(o=>o.agreementId===selected),seen=new Map<string,Entry>(),reversed=new Set<string>();let net=0,voided=false;
 const entries:Entry[]=raw.entries.map((x,i)=>{
  if(!obligation||voided||!exact(x,['id','seq','kind','amountCents','receivedOn','method','reverses','reason','recordedAt'])||!uuid(x.id)||seen.has(x.id)||x.seq!==i+2||!stamp(x.recordedAt))return fail();
  if(x.kind==='receipt'){if(!count(x.amountCents,1,9999999)||!day(x.receivedOn)||x.receivedOn>business.day||!method(x.method)||x.reverses!==null||x.reason!==null)return fail();}
  else if(x.kind==='reverse'){if(!uuid(x.reverses)||reversed.has(x.reverses)||!reason(x.reason)||x.receivedOn!==null||x.method!==null)return fail();const e=seen.get(x.reverses);if(!e||e.kind!=='receipt'||x.amountCents!==-e.amountCents)return fail();reversed.add(x.reverses);}
  else if(x.kind==='void'){if(x.amountCents!==0||net!==0||x.reverses!==null||x.receivedOn!==null||x.method!==null||!reason(x.reason))return fail();voided=true;}
  else return fail();
  net+=Number(x.amountCents);if(net<0||net>obligation.amountCents)return fail();
  const e=x as Entry;seen.set(e.id,e);return e;
 });
 if(obligation&&(net!==obligation.receivedCents||voided!==obligation.voided||entries.length+1!==obligation.revision)||!obligation&&entries.length)return fail();
 const s=raw.summary;
 if(!exact(s,['assessedCents','receivedCents','outstandingCents','overdueCents','unassessed'])||!count(s.assessedCents)||!count(s.receivedCents)||!count(s.outstandingCents)||!count(s.overdueCents)||!count(s.unassessed)||s.assessedCents-s.receivedCents!==s.outstandingCents||s.overdueCents>s.outstandingCents)return fail();
 return {business,obligations,selectedAgreement:selected,entries,summary:s as FinanceSummary};
}
export function createFinancePort(client:StudentModuleRpcClient,org:string,userId:string){
 if(!uuid(org)||!uuid(userId))return fail();
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal){const r=await nutritionRequest(signal,s=>client.rpc(name,{o:org,u:userId,...args}).abortSignal(s));if(signal.aborted||r.error)return fail();return r.data;}
 return {
  async read(search:string,selected:string|null,after:string|null,agreement:string|null,signal:AbortSignal){
   if(search.length>160||/[\x00-\x1f\x7f]/.test(search)||[selected,after,agreement].some(x=>x!==null&&!uuid(x)))return fail();
   return parseFinancePage(await call('aura_finance_read_v1',{search_text:search,client:selected,after_client:after,agreement},signal),org,selected,after,agreement);
  },
  async action(c:FinanceCommand,signal:AbortSignal){
   if(!uuid(c.agreementId)||!uuid(c.requestId)||!count(c.expected,0,201))return fail();
   const b=c.body;
   if(c.op==='open'){if(c.expected!==0||!exact(b,['dueOn'])||!day(b.dueOn))return fail();}
   else if(c.op==='receipt'){if(c.expected===0||!exact(b,['amountCents','receivedOn','method'])||!count(b.amountCents,1,9999999)||!day(b.receivedOn)||!method(b.method))return fail();}
   else if(c.op==='reverse'){if(c.expected===0||!exact(b,['entryId','reason'])||!uuid(b.entryId)||!reason(b.reason))return fail();}
   else if(c.op!=='void'||c.expected===0||!exact(b,['reason'])||!reason(b.reason))return fail();
   const r=await call('aura_finance_action_v1',{aid:c.agreementId,rid:c.requestId,op:c.op,expected:c.expected,b:c.body},signal);
   if(!exact(r,['agreementId','requestId','revision','replayed'])||r.agreementId!==c.agreementId||r.requestId!==c.requestId||r.revision!==c.expected+1||typeof r.replayed!=='boolean')return fail();return r;
  }
 };
}
