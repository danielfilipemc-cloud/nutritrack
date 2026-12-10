import {nutritionRequest} from './nutrition-request';
import {validDate} from './validation';
import type {StudentModuleRpcClient} from './student-module-transports';
// Commercial contract, independent of clinical records and payment processing.
export const businessPeriods={1:'Mensal',3:'Trimestral',6:'Semestral',12:'Anual'} as const;
export type Period=1|3|6|12;
export type Service={id:string;name:string;priceCents:number;months:Period;active:boolean;revision:number};
export type Agreement={id:string;clientId:string;serviceId:string;serviceName:string;priceCents:number;months:Period;startsOn:string;endsBefore:string;cancelled:boolean;revision:number};
export function commercialStatus(a:Agreement,day:string){return a.cancelled?'cancelled':day<a.startsOn?'scheduled':day>=a.endsBefore?'expired':'active';}
export function commercialSummary(rows:Agreement[],day:string){const active=rows.filter(a=>commercialStatus(a,day)==='active');return {active:active.length,scheduled:rows.filter(a=>commercialStatus(a,day)==='scheduled').length,expired:rows.filter(a=>commercialStatus(a,day)==='expired').length,cancelled:rows.filter(a=>a.cancelled).length,contractedCents:active.reduce((s,a)=>s+a.priceCents,0)};}
export function priceCents(raw:string){if(!/^\d{1,5}(?:[.,]\d{1,2})?$/.test(raw))throw Error('Preço inválido');const [w,f='']=raw.replace(',','.').split('.');return Number(w)*100+Number(f.padEnd(2,'0'));}
export const euros=(n:number)=>new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'}).format(n/100);

export type CommercialClient={id:string;name:string;archived:boolean};
export type BusinessSummary={active:number;scheduled:number;expired:number;cancelled:number;contractedCents:number;renewals:number};
export type BusinessPage={organizationId:string;day:string;canManage:boolean;services:Service[];clients:CommercialClient[];nextClient:string|null;selectedClient:string|null;agreements:Agreement[];summary:BusinessSummary};
export type BusinessCommand={id:string;requestId:string;expected:number;op:'service'|'agreement'|'cancel';body:unknown};
const exact=(x:unknown,keys:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const count=(x:unknown,max=Number.MAX_SAFE_INTEGER):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=max;
const day=(x:unknown):x is string=>typeof x==='string'&&validDate(x)&&x>='2000-01-01'&&x<='2100-12-31';
const period=(x:unknown):x is Period=>typeof x==='number'&&[1,3,6,12].includes(x);
const label=(x:unknown,max:number,min=1):x is string=>typeof x==='string'&&x.trim()===x&&x.length>=min&&x.length<=max&&!/[\x00-\x1f\x7f]/.test(x);
const fail=():never=>{throw Error('Gestão comercial indisponível.');};
export function serviceEnd(start:string,months:Period){
 if(!day(start)||!period(months))return fail();
 const [y,m,d]=start.split('-').map(Number),last=new Date(Date.UTC(y,m-1+months+1,0)).getUTCDate();
 return new Date(Date.UTC(y,m-1+months,Math.min(d,last))).toISOString().slice(0,10);
}
export function parseBusinessPage(raw:unknown,org:string,selected:string|null,after:string|null):BusinessPage{
 if(!uuid(org)||selected!==null&&!uuid(selected)||after!==null&&!uuid(after)||!exact(raw,['organizationId','day','canManage','services','clients','nextClient','selectedClient','agreements','summary'])||raw.organizationId!==org||raw.selectedClient!==selected||!day(raw.day)||typeof raw.canManage!=='boolean'||!Array.isArray(raw.services)||raw.services.length>50||!Array.isArray(raw.clients)||raw.clients.length>25||!Array.isArray(raw.agreements)||raw.agreements.length>100)return fail();
 let prev='';
 const services:Service[]=raw.services.map(x=>{
  if(!exact(x,['id','name','priceCents','months','active','revision'])||!uuid(x.id)||x.id<=prev||!label(x.name,100,2)||!count(x.priceCents,9999999)||!period(x.months)||typeof x.active!=='boolean'||!count(x.revision,1000000)||x.revision<1)return fail();prev=x.id;return x as Service;
 });
 prev=after??'';
 const clients:CommercialClient[]=raw.clients.map(x=>{
  if(!exact(x,['id','name','archived'])||!uuid(x.id)||x.id<=prev||!label(x.name,160)||typeof x.archived!=='boolean')return fail();prev=x.id;return x as CommercialClient;
 });
 if(raw.nextClient!==null&&(!uuid(raw.nextClient)||clients.length!==25||raw.nextClient!==clients.at(-1)?.id))return fail();
 let lastDate='9999-12-31',lastId='';const ids=new Set<string>();
 const agreements:Agreement[]=raw.agreements.map(x=>{
  if(!exact(x,['id','clientId','serviceId','serviceName','priceCents','months','startsOn','endsBefore','cancelled','revision'])||!uuid(x.id)||ids.has(x.id)||selected===null||x.clientId!==selected||!uuid(x.serviceId)||!services.some(s=>s.id===x.serviceId)||!label(x.serviceName,100,2)||!count(x.priceCents,9999999)||!period(x.months)||!day(x.startsOn)||!day(x.endsBefore)||x.endsBefore!==serviceEnd(x.startsOn,x.months)||typeof x.cancelled!=='boolean'||x.revision!==(x.cancelled?2:1)||x.startsOn>lastDate||x.startsOn===lastDate&&x.id<=lastId)return fail();
  ids.add(x.id);lastDate=x.startsOn;lastId=x.id;return x as Agreement;
 });
 const s=raw.summary;
 if(!exact(s,['active','scheduled','expired','cancelled','contractedCents','renewals'])||Object.values(s).some(v=>!count(v))||Number(s.renewals)>Number(s.active))return fail();
 return {organizationId:org,day:raw.day,canManage:raw.canManage,services,clients,nextClient:raw.nextClient,selectedClient:selected,agreements,summary:s as BusinessSummary};
}
export function createBusinessPort(client:StudentModuleRpcClient,org:string,userId:string){
 if(!uuid(org)||!uuid(userId))return fail();
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal){
  const r=await nutritionRequest(signal,s=>client.rpc(name,{o:org,u:userId,...args}).abortSignal(s));
  if(signal.aborted||r.error)return fail();return r.data;
 }
 return {
  async read(search:string,selected:string|null,after:string|null,signal:AbortSignal){
   if(search.length>160||/[\x00-\x1f\x7f]/.test(search)||selected!==null&&!uuid(selected)||after!==null&&!uuid(after))return fail();
   return parseBusinessPage(await call('aura_business_read_v1',{search_text:search,client:selected,after_client:after},signal),org,selected,after);
  },
  async action(c:BusinessCommand,signal:AbortSignal){
   if(!uuid(c.id)||!uuid(c.requestId)||!count(c.expected,999999))return fail();
   const b=c.body;
   if(c.op==='service'){if(!exact(b,['name','priceCents','months','active'])||!label(b.name,100,2)||!count(b.priceCents,9999999)||!period(b.months)||typeof b.active!=='boolean')return fail();}
   else if(c.op==='agreement'){if(c.expected!==0||!exact(b,['clientId','serviceId','serviceRevision','startsOn'])||!uuid(b.clientId)||!uuid(b.serviceId)||!count(b.serviceRevision,999999)||b.serviceRevision<1||!day(b.startsOn))return fail();}
   else if(c.op!=='cancel'||c.expected!==1||!exact(b,[]))return fail();
   const r=await call('aura_business_action_v1',{eid:c.id,rid:c.requestId,op:c.op,expected:c.expected,b:c.body},signal);
   if(!exact(r,['id','requestId','revision','replayed'])||r.id!==c.id||r.requestId!==c.requestId||r.revision!==c.expected+1||typeof r.replayed!=='boolean')return fail();return r;
  }
 };
}
