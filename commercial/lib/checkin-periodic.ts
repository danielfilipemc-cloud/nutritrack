import {nutritionRequest} from './nutrition-request';
import {validDate} from './validation';
import type {StudentModuleRpcClient} from './student-module-transports';
import type {TrainingScope} from './training-contract';
import type {ConnectAudience,ConnectRecipient} from './connect-private';
export const questions={training:'Como correu o treino?',nutrition:'Como correu a alimentação?',energy:'Como avalias a tua energia?',satisfaction:'Como avalias o acompanhamento?'} as const;
export type RatingKey=keyof typeof questions;
export type CheckinAnswers=Record<RatingKey,number|null>&{note:string|null};
export const checkinStates={invited:'Por responder',submitted:'Por rever',reviewed:'Revisto',declined:'Recusado',cancelled:'Cancelado'} as const;
type State=keyof typeof checkinStates;
export type Checkin={id:string;professionalLabel:string;revision:number;state:State;opensOn:string;dueOn:string;answers:CheckinAnswers|null;feedback:string|null;submittedAt:string|null;reviewedAt:string|null};
export type CheckinCommand={id:string;requestId:string;expected:number;op:'invite'|'submit'|'review'|'decline'|'cancel';body:unknown};
export type CheckinCount={clientId:string;pendingReview:number;overdue:number};
const exact=(x:unknown,keys:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const day=(x:unknown):x is string=>typeof x==='string'&&validDate(x)&&x>='2000-01-01'&&x<='2100-12-31';
const stamp=(x:unknown):x is string=>typeof x==='string'&&x.length<=40&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(x)&&Number.isFinite(Date.parse(x));
const text=(x:unknown,max:number,min=1):x is string=>typeof x==='string'&&x.trim()===x&&x.length>=min&&x.length<=max&&new TextEncoder().encode(x).length<=max*4;
const state=(x:unknown):x is State=>typeof x==='string'&&Object.hasOwn(checkinStates,x);
const count=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const fail=():never=>{throw Error('Check-in indisponível.');};
const recipient=(x:unknown):x is ConnectRecipient=>exact(x,['userId','linkedAt'])&&uuid(x.userId)&&stamp(x.linkedAt);
export function parseCheckinAnswers(x:unknown):CheckinAnswers{
 if(!exact(x,[...Object.keys(questions),'note'])||Object.keys(questions).some(k=>x[k]!==null&&(!count(x[k])||Number(x[k])<1||Number(x[k])>5))||x.note!==null&&!text(x.note,1000)||Object.values(x).every(v=>v===null))return fail();
 return x as CheckinAnswers;
}
export function parseCheckinList(raw:unknown,audience:ConnectAudience,after:string|null){
 if(!exact(raw,['items','recipient','nextCursor','day'])||!day(raw.day)||!Array.isArray(raw.items)||raw.items.length>25||(audience==='student'?raw.recipient!==null:raw.recipient!==null&&!recipient(raw.recipient)))return fail();
 let previous=after??'';
 const items:Checkin[]=raw.items.map(x=>{
  if(!exact(x,['id','professionalLabel','revision','state','opensOn','dueOn','answers','feedback','submittedAt','reviewedAt'])||!uuid(x.id)||x.id<=previous||!text(x.professionalLabel,80,2)||/[\x00-\x1f\x7f]/.test(x.professionalLabel)||!state(x.state)||!day(x.opensOn)||!day(x.dueOn)||x.opensOn>x.dueOn||x.revision!==(x.state==='invited'?1:x.state==='reviewed'?3:2))return fail();
  const answered=x.state==='submitted'||x.state==='reviewed';
  if(answered){parseCheckinAnswers(x.answers);if(!stamp(x.submittedAt))return fail();}else if(x.answers!==null||x.submittedAt!==null)return fail();
  if(x.state==='reviewed'){if(!text(x.feedback,1000)||!stamp(x.reviewedAt)||Date.parse(x.reviewedAt)<Date.parse(x.submittedAt as string))return fail();}else if(x.feedback!==null||x.reviewedAt!==null)return fail();
  previous=x.id;return x as Checkin;
 });
 if(raw.nextCursor!==null&&(!uuid(raw.nextCursor)||items.length!==25||raw.nextCursor!==items.at(-1)?.id))return fail();
 return {items,recipient:raw.recipient as ConnectRecipient|null,nextCursor:raw.nextCursor,day:raw.day};
}
export function parseCheckinCounts(raw:unknown,ids:string[]):CheckinCount[]{
 if(!Array.isArray(raw)||raw.length>ids.length)return fail();
 let previous='';
 return raw.map(x=>{
  if(!exact(x,['clientId','pendingReview','overdue'])||!uuid(x.clientId)||!ids.includes(x.clientId)||x.clientId<=previous||!count(x.pendingReview)||!count(x.overdue))return fail();
  previous=x.clientId;return x as CheckinCount;
 });
}
export function createCheckinPort(client:StudentModuleRpcClient,scope:TrainingScope,user:string,audience:ConnectAudience){
 if(!uuid(scope.organizationId)||!uuid(scope.clientId)||!uuid(user)||(audience!=='student'&&audience!=='staff'))return fail();
 const base={o:scope.organizationId,c:scope.clientId,u:user,audience};
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal){
  const r=await nutritionRequest(signal,s=>client.rpc(name,{...base,...args}).abortSignal(s));
  if(signal.aborted||r.error)return fail();return r.data;
 }
 return {
  async list(after:string|null,signal:AbortSignal){if(after!==null&&!uuid(after))return fail();return parseCheckinList(await call('aura_checkin_list_v1',{after_id:after},signal),audience,after);},
  async action(c:CheckinCommand,signal:AbortSignal){
   if(!uuid(c.id)||!uuid(c.requestId)||!count(c.expected)||c.expected>2||!(audience==='staff'?['invite','review','cancel']:['submit','decline']).includes(c.op))return fail();
   if(c.op==='invite'){
    const b=c.body;if(c.expected!==0||!exact(b,['recipient','linkedAt','opensOn','dueOn','professionalLabel'])||!uuid(b.recipient)||!stamp(b.linkedAt)||!day(b.opensOn)||!day(b.dueOn)||b.opensOn>b.dueOn||!text(b.professionalLabel,80,2))return fail();
   }else if(c.op==='submit'){if(c.expected!==1)return fail();parseCheckinAnswers(c.body);}
   else if(c.op==='review'){if(c.expected!==2||!text(c.body,1000))return fail();}
   else if(c.expected!==1||!exact(c.body,[]))return fail();
   const r=await call('aura_checkin_action_v1',{tid:c.id,rid:c.requestId,op:c.op,expected:c.expected,b:c.body},signal);
   const target={invite:'invited',submit:'submitted',review:'reviewed',cancel:'cancelled',decline:'declined'}[c.op];
   if(!exact(r,['requestId','id','revision','state','replayed'])||r.requestId!==c.requestId||r.id!==c.id||r.revision!==c.expected+1||r.state!==target||typeof r.replayed!=='boolean')return fail();return r;
  }
 };
}
export async function readCheckinCounts(client:StudentModuleRpcClient,org:string,user:string,ids:string[],signal:AbortSignal){
 if(!uuid(org)||!uuid(user)||ids.length>25||new Set(ids).size!==ids.length||ids.some(x=>!uuid(x)))return fail();
 const r=await nutritionRequest(signal,s=>client.rpc('aura_checkin_counts_v1',{o:org,u:user,clients:ids}).abortSignal(s));
 if(signal.aborted||r.error)return fail();return parseCheckinCounts(r.data,ids);
}
