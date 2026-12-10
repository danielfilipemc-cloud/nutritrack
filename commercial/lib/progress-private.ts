import {nutritionRequest} from './nutrition-request';
import {validDate} from './validation';
import type {StudentModuleRpcClient} from './student-module-transports';
import type {TrainingScope} from './training-contract';
export const photoLimit=153600;
export const photoLongSide=1024;
export const photoPoses={front:'Frente',side:'Perfil',back:'Costas',other:'Outra'} as const;
export type Pose=keyof typeof photoPoses;
export type ProgressAudience='student'|'staff'|'privacy';
export type PhotoMeta={id:string;day:string;pose:Pose;revision:number;bytes:number;shared:boolean;threadId:string|null};
export type ProgressCommand={id:string;requestId:string;expected:number;op:'create'|'share'|'withdraw'|'delete';body:unknown};
const exact=(x:unknown,keys:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const day=(x:unknown):x is string=>typeof x==='string'&&validDate(x)&&x>='2000-01-01'&&x<='2100-12-31';
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const pose=(x:unknown):x is Pose=>typeof x==='string'&&Object.hasOwn(photoPoses,x);
const fail=():never=>{throw Error('Fotografia ou contexto indisponível.');};
export function decodeProgressJpeg(raw:unknown):Uint8Array<ArrayBuffer>{
 if(typeof raw!=='string'||raw.length<8||raw.length>204800||raw.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(raw))return fail();
 let s:string;try{s=atob(raw);}catch{return fail();}
 if(btoa(s)!==raw||s.length<4||s.length>photoLimit||s.charCodeAt(0)!==255||s.charCodeAt(1)!==216||s.charCodeAt(s.length-2)!==255||s.charCodeAt(s.length-1)!==217)return fail();
 const bytes=new Uint8Array(s.length);for(let i=0;i<s.length;i++)bytes[i]=s.charCodeAt(i);return bytes;
}
export function parseProgressList(raw:unknown,audience:ProgressAudience){
 if(!exact(raw,['items','contacts','day'])||!day(raw.day)||!Array.isArray(raw.items)||raw.items.length>12||!Array.isArray(raw.contacts)||raw.contacts.length>20||audience!=='student'&&raw.contacts.length>0)return fail();
 const today=raw.day,ids=new Set<string>();let lastDay='',lastId='';
 const items:PhotoMeta[]=raw.items.map(x=>{
  if(!exact(x,['id','day','pose','revision','bytes','shared','threadId'])||!uuid(x.id)||ids.has(x.id)||!day(x.day)||x.day>today||!pose(x.pose)||!integer(x.revision,1,1000000)||!integer(x.bytes,4,photoLimit)||typeof x.shared!=='boolean'||x.threadId!==null&&!uuid(x.threadId)||audience==='staff'&&(x.threadId!==null||!x.shared)||audience!=='staff'&&x.shared&&x.threadId===null||lastDay&&(x.day>lastDay||x.day===lastDay&&x.id<=lastId))return fail();
  ids.add(x.id);lastDay=x.day;lastId=x.id;return x as PhotoMeta;
 });
 let previous='';
 const contacts=raw.contacts.map(x=>{
  if(!exact(x,['id','label'])||!uuid(x.id)||x.id<=previous||typeof x.label!=='string'||x.label.trim()!==x.label||x.label.length<2||x.label.length>80||/[\x00-\x1f\x7f]/.test(x.label))return fail();
  previous=x.id;return {id:x.id,label:x.label};
 });
 return {items,contacts,day:today};
}
export function createProgressPort(client:StudentModuleRpcClient,scope:TrainingScope|null,user:string,audience:ProgressAudience){
 if(!uuid(user)||!['student','staff','privacy'].includes(audience)||(audience==='privacy'?scope!==null:!scope||!uuid(scope.organizationId)||!uuid(scope.clientId)))return fail();
 const base={o:scope?.organizationId??null,c:scope?.clientId??null,u:user,audience};
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal){
  const r=await nutritionRequest(signal,s=>client.rpc(name,{...base,...args}).abortSignal(s));
  if(signal.aborted||r.error)return fail();return r.data;
 }
 return {
  async list(signal:AbortSignal){return parseProgressList(await call('aura_progress_list_v1',{},signal),audience);},
  async read(meta:PhotoMeta,signal:AbortSignal){
   if(!uuid(meta.id))return fail();const r=await call('aura_progress_read_v1',{pid:meta.id},signal);
   if(!exact(r,['id','revision','jpeg'])||r.id!==meta.id||r.revision!==meta.revision)return fail();
   const bytes=decodeProgressJpeg(r.jpeg);if(bytes.byteLength!==meta.bytes)return fail();return bytes;
  },
  async action(c:ProgressCommand,signal:AbortSignal){
   if(audience==='staff'||!uuid(c.id)||!uuid(c.requestId)||!integer(c.expected,0,999999)||!['create','share','withdraw','delete'].includes(c.op)||audience==='privacy'&&c.op!=='withdraw'&&c.op!=='delete')return fail();
   if(c.op==='create'){if(c.expected!==0||!exact(c.body,['day','pose','jpeg','adultConfirmed'])||!day(c.body.day)||!pose(c.body.pose)||c.body.adultConfirmed!==true)return fail();decodeProgressJpeg(c.body.jpeg);}
   else if(c.op==='share'){if(c.expected===0||!exact(c.body,['threadId'])||!uuid(c.body.threadId))return fail();}
   else if(c.expected===0||!exact(c.body,[]))return fail();
   const r=await call('aura_progress_action_v1',{pid:c.id,rid:c.requestId,op:c.op,expected:c.expected,b:c.body},signal);
   if(!exact(r,['id','requestId','revision','deleted','replayed'])||r.id!==c.id||r.requestId!==c.requestId||r.revision!==c.expected+1||r.deleted!==(c.op==='delete')||typeof r.replayed!=='boolean')return fail();return r;
  }
 };
}
// Browser-only normalization. No original file name, EXIF, location, original
// bytes or browser storage sent. A trusted server-side decoder remains a release gate.
export async function normalizeProgressPhoto(file:File,signal:AbortSignal){
 if(signal.aborted||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<1||file.size>8*1024*1024)return fail();
 const bitmap=await createImageBitmap(file);
 try{
  if(signal.aborted||bitmap.width<1||bitmap.height<1||bitmap.width*bitmap.height>24_000_000)return fail();
  const scale=Math.min(1,photoLongSide/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d');if(!ctx)return fail();
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  for(const quality of [.84,.72,.6,.48,.36]){
   if(signal.aborted)return fail();
   const data=canvas.toDataURL('image/jpeg',quality),jpeg=data.slice('data:image/jpeg;base64,'.length);
   if(data.startsWith('data:image/jpeg;base64,')&&jpeg.length<=204800){const bytes=decodeProgressJpeg(jpeg);if(!signal.aborted)return {jpeg,bytes:bytes.byteLength,width:canvas.width,height:canvas.height};}
  }
  return fail();
 }finally{bitmap.close();}
}
