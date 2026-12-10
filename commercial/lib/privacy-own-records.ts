import {nutritionRequest} from './nutrition-request';
import {validDate} from './validation';
import type {StudentModuleRpcClient} from './student-module-transports';
export const sections={recovery:'Recuperação pessoal (registos atuais)',training:'Sessões de treino registadas por mim',messages:'Mensagens enviadas por mim como aluno',checkins:'Respostas aos check-ins'} as const;
type Section=keyof typeof sections;
type Row=Record<string,unknown>;
export type OwnRecords={format:'aura.own-authored-records.v1';completeAccountExport:false;generatedAt:string;userId:string;counts:Record<Section,number>;data:Record<Section,Row[]>};
const exact=(x:unknown,k:string[]):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const count=(x:unknown,min=0,max=2000):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const stamp=(x:unknown):x is string=>typeof x==='string'&&x.length<=40&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(x)&&Number.isFinite(Date.parse(x));
const day=(x:unknown):x is string=>typeof x==='string'&&validDate(x)&&x>='2000-01-01'&&x<='2100-12-31';
const fail=():never=>{throw Error('Exportação de registos indisponível.');};
const keys=Object.keys(sections) as Section[];
const rowKeys:Record<Section,string[]>={recovery:['organizationId','clientId','day','revision','body'],training:['organizationId','clientId','requestId','recordedAt','body'],messages:['organizationId','clientId','threadId','seq','topic','body','sentAt'],checkins:['organizationId','clientId','id','submittedAt','answers']};
function scope(x:Row,b:Row){return exact(b.scope,['organizationId','clientId'])&&b.scope.organizationId===x.organizationId&&b.scope.clientId===x.clientId;}
export function parseOwnRecords(raw:unknown,user:string):OwnRecords{
 if(!uuid(user)||!exact(raw,['format','completeAccountExport','generatedAt','userId','counts','data'])||raw.format!=='aura.own-authored-records.v1'||raw.completeAccountExport!==false||raw.userId!==user||!stamp(raw.generatedAt)||!exact(raw.counts,keys)||!exact(raw.data,keys))return fail();
 const counts=raw.counts,data=raw.data;let total=0;
 for(const k of keys){
  const n=counts[k],rows=data[k];if(!count(n)||!Array.isArray(rows)||rows.length!==n)return fail();total+=n;if(total>2000)return fail();
  const ids=new Set<string>();
  for(const x of rows){
   if(!exact(x,rowKeys[k])||!uuid(x.organizationId)||!uuid(x.clientId))return fail();
   let id:string;
   if(k==='recovery'){
    if(!day(x.day)||!count(x.revision,1,1000000)||!exact(x.body,['contractVersion','scaleVersion','scope','day','sleepMinutes','napMinutes','sleepQuality','fatigue','soreness','recovery'])||x.body.contractVersion!==1||x.body.day!==x.day||!scope(x,x.body))return fail();
    id=x.organizationId+':'+x.clientId+':'+x.day;
   }else if(k==='training'){
    if(!uuid(x.requestId)||!stamp(x.recordedAt)||!exact(x.body,['contractVersion','scope','requestId','planId','planRevision','sessionId','performedOn','outcome','note','results'])||x.body.contractVersion!==1||x.body.requestId!==x.requestId||!scope(x,x.body)||!Array.isArray(x.body.results))return fail();
    id=x.requestId;
   }else if(k==='messages'){
    if(!uuid(x.threadId)||!count(x.seq,1,1000000)||typeof x.topic!=='string'||!['general','training','nutrition','assessment'].includes(x.topic)||typeof x.body!=='string'||!x.body.length||x.body.length>4000||!stamp(x.sentAt))return fail();
    id=x.threadId+':'+x.seq;
   }else{
    if(!uuid(x.id)||!stamp(x.submittedAt)||!exact(x.answers,['training','nutrition','energy','satisfaction','note']))return fail();id=x.id;
   }
   if(ids.has(id))return fail();ids.add(id);
  }
 }
 if(new TextEncoder().encode(JSON.stringify(raw)).length>8388608)return fail();
 return raw as OwnRecords;
}
export async function readOwnRecords(client:StudentModuleRpcClient,user:string,signal:AbortSignal){
 if(!uuid(user))return fail();
 const r=await nutritionRequest(signal,s=>client.rpc('aura_privacy_own_records_v1',{u:user}).abortSignal(s));
 if(signal.aborted||r.error)return fail();return parseOwnRecords(r.data,user);
}
