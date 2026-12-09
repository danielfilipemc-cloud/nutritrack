import {parseRecoveryCommand,parseRecoveryDay,type RecoveryCommand,type RecoveryEntry} from './recovery-contract';
import type {TrainingScope} from './training-contract';
export type RecoveryTransport={read(signal:AbortSignal):Promise<unknown>;write(command:RecoveryCommand,signal:AbortSignal):Promise<unknown>};
export type RecoveryReceipt={requestId:string;revision:number;replayed:boolean};
type Context={scope:TrainingScope;studentUserId:string;day:string;today:()=>string};
export class RecoverySessionError extends Error{
 constructor(readonly kind:'stale'|'unavailable'|'uncertain'|'conflict'|'rejected'){super({stale:'O contexto deixou de estar disponível.',unavailable:'Registo indisponível.',uncertain:'Resultado por confirmar. Não inicies outro pedido.',conflict:'O registo mudou; atualiza antes de guardar.',rejected:'O registo foi recusado.'}[kind]);}
}
const fail=(kind:RecoverySessionError['kind']):never=>{throw new RecoverySessionError(kind);};
/** One day and one authenticated student. In memory only. Transport must derive
 * actual actor and scope from Auth, and independently enforce session/consent. */
export function createRecoverySession(port:RecoveryTransport,c:Context){
 const scope={...c.scope},studentUserId=c.studentUserId,day=c.day,controller=new AbortController();
 let current:RecoveryEntry|null=null,ready=false,busy=false,pending:RecoveryCommand|null=null;
 const check=()=>{if(controller.signal.aborted)fail('stale');};
 const enter=()=>{check();if(busy)fail('conflict');busy=true;};
 const context=()=>({scope,studentUserId,today:c.today(),day,audience:'student' as const,actorId:studentUserId});
 async function read(){enter();ready=false;current=null;try{const raw=await port.read(controller.signal);check();current=parseRecoveryDay(raw,context());ready=true;return structuredClone(current);}catch{check();return fail('unavailable');}finally{busy=false;}}
 async function transmit(retry:boolean){
  if(!pending)return fail('rejected');
  const command=pending;
  try{
   const raw=await port.write(structuredClone(command),controller.signal);check();
   if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('uncertain');
   const r=raw as Record<string,unknown>;
   if(Object.keys(r).length!==3||r.requestId!==command.requestId||r.revision!==command.entry.revision||typeof r.replayed!=='boolean')return fail('uncertain');
   pending=null;ready=false;current=null;return {requestId:command.requestId,revision:command.entry.revision,replayed:r.replayed};
  }catch(e){check();ready=false;current=null;
   // A definite first-attempt transaction rejection is not an ambiguous write;
   // an error during replay cannot disprove the first attempt having committed.
   if(!retry&&e instanceof RecoverySessionError&&(e.kind==='conflict'||e.kind==='rejected')){pending=null;throw e;}return fail('uncertain');
  }
 }
 return {
  get state(){return {ready,busy,uncertain:pending!==null,pendingRequestId:pending?.requestId??null};},
  get entry(){return structuredClone(current);},read,
  async submit(raw:unknown){enter();try{if(pending)return fail('uncertain');if(!ready)return fail('unavailable');const command=parseRecoveryCommand(raw,context());if(command.entry.day!==day||command.expectedRevision!==(current?.revision??0))return fail('conflict');pending=structuredClone(command);return await transmit(false);}finally{busy=false;}},
  async retryExact(){enter();try{return await transmit(true);}finally{busy=false;}},
  dispose(){controller.abort();ready=false;current=null;},
 };
}
