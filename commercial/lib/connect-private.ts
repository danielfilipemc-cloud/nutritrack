import {nutritionRequest} from './nutrition-request';
import type {StudentModuleRpcClient} from './student-module-transports';
import type {TrainingScope} from './training-contract';
export type ConnectAudience='student'|'staff';
export type ConnectTopic='general'|'training'|'nutrition'|'assessment';
export const connectTopics:Record<ConnectTopic,string>={general:'Geral',training:'Treino',nutrition:'Nutrição',assessment:'Avaliação'};
export type ConnectThread={id:string;label:string;closed:boolean;started:boolean};
export type ConnectRecipient={userId:string;linkedAt:string};
export type ConnectMessage={seq:number;sender:ConnectAudience;topic:ConnectTopic;body:string;sentAt:string};
export type ConnectPage={threadId:string;closed:boolean;started:boolean;items:ConnectMessage[];nextBefore:number|null};
export type ConnectCommand={kind:'open';threadId:string;recipient:ConnectRecipient;label:string}|{kind:'send';threadId:string;requestId:string;topic:ConnectTopic;body:string}|{kind:'close';threadId:string};
const fail=():never=>{throw Error('Connect indisponível.');};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const exact=(x:unknown,keys:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const stamp=(x:unknown):x is string=>typeof x==='string'&&x.length<=40&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(x)&&Number.isFinite(Date.parse(x));
const seq=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=1&&x<=1000000;
const topic=(x:unknown):x is ConnectTopic=>typeof x==='string'&&Object.hasOwn(connectTopics,x);
const label=(x:unknown):x is string=>typeof x==='string'&&x.trim()===x&&x.length>=2&&x.length<=80&&!/[\x00-\x1f\x7f]/.test(x);
const message=(x:unknown):x is string=>typeof x==='string'&&x.trim()===x&&x.length>=1&&x.length<=2000&&new TextEncoder().encode(x).length<=8000;
const recipient=(x:unknown):x is ConnectRecipient=>exact(x,['userId','linkedAt'])&&uuid(x.userId)&&stamp(x.linkedAt);
export function parseConnectList(raw:unknown,audience:ConnectAudience){
 if(!exact(raw,['items','recipient'])||!Array.isArray(raw.items)||raw.items.length>20||(audience==='student'?raw.recipient!==null:raw.recipient!==null&&!recipient(raw.recipient)))return fail();
 let previous='';
 const items:ConnectThread[]=raw.items.map(v=>{
  if(!exact(v,['id','label','closed','started'])||!uuid(v.id)||!label(v.label)||typeof v.closed!=='boolean'||typeof v.started!=='boolean'||v.id<=previous)return fail();
  previous=v.id;return v as ConnectThread;
 });
 return {items,recipient:raw.recipient as ConnectRecipient|null};
}
export function parseConnectPage(raw:unknown,threadId:string,before:number|null):ConnectPage{
 if(!uuid(threadId)||before!==null&&!seq(before)||!exact(raw,['threadId','closed','started','items','nextBefore'])||raw.threadId!==threadId||typeof raw.closed!=='boolean'||typeof raw.started!=='boolean'||!Array.isArray(raw.items)||raw.items.length>25)return fail();
 let previous=before??1000001;
 const items=raw.items.map(v=>{
  if(!exact(v,['seq','sender','topic','body','sentAt'])||!seq(v.seq)||v.seq>=previous||(v.sender!=='student'&&v.sender!=='staff')||!topic(v.topic)||!message(v.body)||!stamp(v.sentAt)||!raw.started)return fail();
  previous=v.seq;return v as ConnectMessage;
 });
 if(raw.nextBefore!==null&&(!seq(raw.nextBefore)||items.length!==25||raw.nextBefore!==items.at(-1)?.seq))return fail();
 return {threadId,closed:raw.closed,started:raw.started,items,nextBefore:raw.nextBefore};
}
export function createConnectPort(client:StudentModuleRpcClient,scope:TrainingScope,user:string,audience:ConnectAudience){
 if(!uuid(scope.organizationId)||!uuid(scope.clientId)||!uuid(user)||(audience!=='student'&&audience!=='staff'))return fail();
 const base={o:scope.organizationId,c:scope.clientId,u:user};
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal){
  const r=await nutritionRequest(signal,s=>client.rpc(name,{...base,...args}).abortSignal(s));
  if(signal.aborted||r.error)return fail();return r.data;
 }
 return {
  async list(signal:AbortSignal){return parseConnectList(await call('aura_connect_list_v1',{audience},signal),audience);},
  async read(id:string,before:number|null,signal:AbortSignal){if(!uuid(id)||before!==null&&!seq(before))return fail();return parseConnectPage(await call('aura_connect_read_v1',{audience,tid:id,before_seq:before},signal),id,before);},
  async mutate(c:ConnectCommand,signal:AbortSignal){
   if(!uuid(c.threadId))return fail();
   if(c.kind==='open'){
    if(audience!=='staff'||!recipient(c.recipient)||!label(c.label))return fail();
    const r=await call('aura_connect_open_v1',{tid:c.threadId,recipient:c.recipient.userId,link_time:c.recipient.linkedAt,public_label:c.label},signal);
    if(!exact(r,['threadId','replayed'])||r.threadId!==c.threadId||typeof r.replayed!=='boolean')return fail();return r;
   }
   if(c.kind==='send'){
    if(!uuid(c.requestId)||!topic(c.topic)||!message(c.body))return fail();
    const r=await call('aura_connect_send_v1',{audience,tid:c.threadId,rid:c.requestId,category:c.topic,message:c.body},signal);
    if(!exact(r,['requestId','threadId','seq','replayed'])||r.requestId!==c.requestId||r.threadId!==c.threadId||!seq(r.seq)||typeof r.replayed!=='boolean')return fail();return r;
   }
   const r=await call('aura_connect_close_v1',{audience,tid:c.threadId},signal);
   if(!exact(r,['threadId','closed'])||r.threadId!==c.threadId||r.closed!==true)return fail();return r;
  }
 };
}
