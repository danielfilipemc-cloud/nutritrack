import {parseRecoveryDay,recoveryWindow,type RecoveryDay} from './recovery-contract';
import {validDate} from './validation';
import type {TrainingScope} from './training-contract';
export type RecoveryCommand={day:string;expectedRevision:number;requestId:string;body:RecoveryDay|null};
type DayProjection={day:string;revision:number;body:RecoveryDay|null};
export type RecoveryReceipt={day:string;revision:number;requestId:string;removed:boolean;replayed:boolean};
export interface RecoveryTransport{
 readDay(day:string,signal:AbortSignal):Promise<unknown>;
 readWindow(end:string,days:7|28,signal:AbortSignal):Promise<unknown>;
 write(command:RecoveryCommand,signal:AbortSignal):Promise<unknown>;
}
export class RecoverySessionError extends Error{
 constructor(readonly kind:'denied'|'conflict'|'rejected'|'unavailable'|'uncertain'|'stale'){
  super({denied:'Sem acesso ao registo pessoal.',conflict:'O registo mudou; atualiza antes de editar.',rejected:'O registo foi recusado.',unavailable:'Registo pessoal indisponível.',uncertain:'Resultado por confirmar. Não cries outro pedido.',stale:'O contexto deixou de estar disponível.'}[kind]);
 }
}
const fail=(kind:RecoverySessionError['kind']):never=>{throw new RecoverySessionError(kind);};
const uuid=(x:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
function object(x:unknown,keys:string[]){if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))return fail('unavailable');return x as Record<string,unknown>;}
/** In-memory, single personal identity/scope. Host must independently authorize
 * each operation, preserve the session while a write is uncertain, and bind
 * Auth/MFA on the server. No browser storage or automatic retries. */
export function createRecoverySession(port:RecoveryTransport,context:{scope:TrainingScope;today:()=>string}){
 const scope={organizationId:context.scope.organizationId,clientId:context.scope.clientId},controller=new AbortController();
 let selected:DayProjection|null=null,pending:RecoveryCommand|null=null,busy=false;
 const active=()=>{if(controller.signal.aborted)fail('stale');};
 const enter=()=>{active();if(busy)fail('conflict');busy=true;};
 const kind=(e:unknown)=>e instanceof RecoverySessionError?e.kind:null;
 const checkDay=(day:string)=>{if(!validDate(day)||day<'2000-01-01'||day>'2100-12-31'||day>context.today())return fail('rejected');};
 async function readDay(day:string){
  enter();try{
   checkDay(day);if(pending&&pending.day!==day)return fail('uncertain');selected=null;
   try{const raw=await port.readDay(day,controller.signal);active();const r=object(raw,['revision','body']);
    if(typeof r.revision!=='number'||!Number.isSafeInteger(r.revision)||r.revision<0||r.revision>1000000||r.revision===0&&r.body!==null)return fail('unavailable');
    const body=r.body===null?null:parseRecoveryDay(r.body,scope,context.today());if(body&&body.day!==day)return fail('unavailable');
    selected={day,revision:r.revision,body};return structuredClone(selected);
   }catch(e){active();return fail(kind(e)==='denied'?'denied':'unavailable');}
  }finally{busy=false;}
 }
 async function transmit(retry:boolean){
  if(!pending)return fail('rejected');const command=pending;
  try{
   const r=object(await port.write(structuredClone(command),controller.signal),['day','revision','requestId','removed','replayed']);active();
   if(r.day!==command.day||r.revision!==command.expectedRevision+1||r.requestId!==command.requestId||r.removed!==(command.body===null)||typeof r.replayed!=='boolean')return fail('uncertain');
   const result:RecoveryReceipt={day:command.day,revision:command.expectedRevision+1,requestId:command.requestId,removed:command.body===null,replayed:r.replayed};
   pending=null;selected=null;return result;
  }catch(e){active();selected=null;const k=kind(e);if(!retry&&(k==='denied'||k==='conflict'||k==='rejected')){pending=null;throw e;}return fail('uncertain');}
 }
 async function submit(raw:unknown,requestId:string,remove:boolean){
  enter();try{
   if(pending)return fail('uncertain');if(!selected)return fail('unavailable');if(!uuid(requestId)||selected.revision>=1000000)return fail('rejected');
   const body=remove?null:parseRecoveryDay(raw,scope,context.today());if(remove&&!selected.body||body&&body.day!==selected.day)return fail('rejected');
   pending={day:selected.day,expectedRevision:selected.revision,requestId,body};return await transmit(false);
  }finally{busy=false;}
 }
 return {
  get state(){return {busy,ready:!!selected,uncertain:pending!==null,pendingDay:pending?.day??null,disposed:controller.signal.aborted};},
  get projection(){return selected?structuredClone(selected):null;},
  readDay,
  async readWindow(end:string,days:7|28){enter();try{checkDay(end);if(days!==7&&days!==28)return fail('rejected');try{const raw=await port.readWindow(end,days,controller.signal);active();return recoveryWindow(raw,scope,context.today(),end,days);}catch(e){active();return fail(kind(e)==='denied'?'denied':'unavailable');}}finally{busy=false;}},
  save(raw:unknown,requestId:string){return submit(raw,requestId,false);},
  remove(requestId:string){return submit(null,requestId,true);},
  async retryExact(){enter();try{return await transmit(true);}finally{busy=false;}},
  dispose(){controller.abort();selected=null;pending=null;},
 };
}
