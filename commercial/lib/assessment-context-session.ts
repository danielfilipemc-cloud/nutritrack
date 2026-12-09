import {parseAssessmentContextRead,prepareAssessmentContext,type AssessmentContextCommand} from './assessment-context';
import type {TrainingScope} from './training-contract';
export type AssessmentContextTransport={read(signal:AbortSignal):Promise<unknown>;write(command:AssessmentContextCommand,signal:AbortSignal):Promise<unknown>};
export class AssessmentContextError extends Error{
 constructor(readonly kind:'stale'|'unavailable'|'uncertain'|'conflict'|'rejected'){super({stale:'O contexto deixou de estar disponível.',unavailable:'Avaliação indisponível.',uncertain:'Resultado por confirmar. Não inicies outro pedido.',conflict:'A avaliação mudou; atualiza antes de guardar.',rejected:'O contexto foi recusado.'}[kind]);}
}
const fail=(kind:AssessmentContextError['kind']):never=>{throw new AssessmentContextError(kind);};
/** Memory-only candidate adapter. Host supplies a stable transport bound to
 * actual authenticated identity, capability, scope and assessment ID. */
export function createAssessmentContextSession(port:AssessmentContextTransport,c:{scope:TrainingScope;assessmentId:string;today:()=>string}){
 const scope={...c.scope},assessmentId=c.assessmentId,controller=new AbortController();
 let current:ReturnType<typeof parseAssessmentContextRead>|null=null,pending:AssessmentContextCommand|null=null,busy=false;
 const active=()=>{if(controller.signal.aborted)fail('stale');};
 const enter=()=>{active();if(busy)fail('conflict');busy=true;};
 async function read(){enter();current=null;try{const raw=await port.read(controller.signal);active();current=parseAssessmentContextRead(raw,scope,c.today(),assessmentId);return structuredClone(current);}catch{active();return fail('unavailable');}finally{busy=false;}}
 async function transmit(retry:boolean){
  if(!pending)return fail('rejected');const command=pending;
  try{
   const raw=await port.write(structuredClone(command),controller.signal);active();
   if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('uncertain');const r=raw as Record<string,unknown>;
   if(Object.keys(r).length!==3||r.requestId!==command.requestId||r.revision!==command.context.revision||typeof r.replayed!=='boolean')return fail('uncertain');
   current=null;pending=null;return {requestId:command.requestId,revision:command.context.revision,replayed:r.replayed};
  }catch(e){active();current=null;if(!retry&&e instanceof AssessmentContextError&&(e.kind==='conflict'||e.kind==='rejected')){pending=null;throw e;}return fail('uncertain');}
 }
 return {get projection(){return structuredClone(current);},get state(){return {ready:current!==null,busy,uncertain:pending!==null,pendingRequestId:pending?.requestId??null};},read,
 async submit(raw:unknown){enter();try{if(pending)return fail('uncertain');if(!current)return fail('unavailable');const command=prepareAssessmentContext(raw,current.parent,scope,c.today());if(command.expectedRevision!==(current.context?.revision??0))return fail('conflict');pending=structuredClone(command);return await transmit(false);}finally{busy=false;}},
 async retryExact(){enter();try{return await transmit(true);}finally{busy=false;}},
 dispose(){controller.abort();current=null;}
 };
}
