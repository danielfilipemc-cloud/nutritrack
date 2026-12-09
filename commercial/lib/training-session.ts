import {parseTrainingRead,type TrainingReadV1} from './training-read';
import {prepareTrainingWrite,type TrainingWriteV1} from './training-write';
import type {TrainingScope} from './training-contract';
export type TrainingAudience='student'|'professional';
/** The host binds the authenticated identity, scope, plan and audience.
 * No browser-provided actor, role, owner key, or direct database access. */
export interface TrainingTransport {
 read(signal:AbortSignal):Promise<unknown>;
 write(command:TrainingWriteV1,signal:AbortSignal):Promise<unknown>;
}
export type TrainingReceipt={requestId:string;operation:TrainingWriteV1['operation'];replayed:boolean};
export type TrainingFailure='denied'|'conflict'|'rejected'|'unavailable'|'uncertain'|'stale';
export class TrainingTransportError extends Error {
 constructor(readonly kind:TrainingFailure){super({denied:'Sem acesso ao treino.',conflict:'O treino mudou; atualiza e revê o rascunho.',rejected:'O comando foi recusado.',unavailable:'Treino indisponível.',uncertain:'Resultado por confirmar. Não cries outro pedido.',stale:'O contexto deixou de estar disponível.'}[kind]);}
}
const fail=(kind:TrainingFailure):never=>{throw new TrainingTransportError(kind);};
type Pending={command:TrainingWriteV1;expected:Record<string,unknown>};
function receipt(raw:unknown,p:Pending):TrainingReceipt{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('uncertain');
 const r=raw as Record<string,unknown>,expected=p.expected;
 if(Object.keys(r).length!==Object.keys(expected).length+1||Object.entries(expected).some(([k,v])=>!Object.hasOwn(r,k)||r[k]!==v)||typeof r.replayed!=='boolean')return fail('uncertain');
 return {requestId:p.command.requestId,operation:p.command.operation,replayed:r.replayed};
}
function prepare(raw:unknown,model:TrainingReadV1,scope:TrainingScope,planId:string,today:string):Pending{
 const c=prepareTrainingWrite(raw,scope,today,model.active?{eventRevision:model.active.publicationRevision,plan:model.active.plan}:undefined);
 if(c.planId!==planId)return fail('rejected');
 const expected:Record<string,unknown>={requestId:c.requestId,operation:c.operation};
 if(model.audience==='student'){
  if(c.operation!=='record'||!model.active)return fail('denied');
  Object.assign(expected,{executionId:c.requestId,publicationRevision:model.active.publicationRevision,planRevision:model.active.plan.revision});
 }else{
  if(!model.canWrite||c.operation==='record')return fail('denied');
  if(c.operation==='review'){
   const entry=model.executions.find(e=>e.execution.requestId===c.body.executionId);if(!entry||entry.review)return fail('conflict');
   Object.assign(expected,{executionId:c.body.executionId,reviewed:true});
  }else{
   if(c.expected!==model.stateRevision)return fail('conflict');
   const next=model.stateRevision+1,draftRevision=model.draft?.revision??0;
   if(c.operation==='save-draft'){
    if(c.body.revision!==draftRevision+1)return fail('conflict');
    Object.assign(expected,{stateRevision:next,draftRevision:draftRevision+1,activePublication:model.active?.publicationRevision??null});
   }else{
    if(!model.draft||c.operation==='withdraw'&&!model.active)return fail('conflict');
    Object.assign(expected,{stateRevision:next,draftRevision,activePublication:c.operation==='publish'?next:null});
   }
  }
 }
 return {command:structuredClone(c),expected};
}
/** A single-use, identity-bound session. An ambiguous write retains the exact
 * normalized command and receipt expectation; only explicit retry of that
 * command is permitted. No automatic replay, local storage or background write.
 * A host must keep this instance until reconciliation or deliberate abandonment,
 * and must not imply a discarded session means a write did not happen. */
export function createTrainingSession(transport:TrainingTransport,context:{scope:TrainingScope;planId:string;audience:TrainingAudience;today:()=>string}){
 const scope={...context.scope},planId=context.planId,audience=context.audience,controller=new AbortController();
 let model:TrainingReadV1|null=null,pending:Pending|null=null,busy=false;
 const active=()=>{if(controller.signal.aborted)fail('stale');};
 const enter=()=>{active();if(busy)fail('conflict');busy=true;};
 const kind=(e:unknown)=>e instanceof TrainingTransportError?e.kind:null;
 async function read(){
  enter();model=null;
  try{const raw=await transport.read(controller.signal);active();model=parseTrainingRead(raw,audience,scope,planId,context.today());return structuredClone(model);}
  catch(e){active();throw new TrainingTransportError(kind(e)==='denied'?'denied':'unavailable');}finally{busy=false;}
 }
 async function transmit(retry:boolean){
  if(!pending)return fail('rejected');
  const p=pending;
  try{
   const raw=await transport.write(structuredClone(p.command),controller.signal);active();
   const confirmed=receipt(raw,p);pending=null;model=null;return confirmed;
  }catch(e){
   active();model=null;
   // On the first attempt only, a trusted transport may establish a definite
   // transactional rejection. During retry, denial/conflict cannot establish
   // that the first attempt failed, so uncertainty survives.
   const k=kind(e);if(!retry&&(k==='denied'||k==='conflict'||k==='rejected')){pending=null;throw e;}
   return fail('uncertain');
  }
 }
 return {
  get state(){return {busy,ready:!!model,uncertain:pending!==null,pendingRequestId:pending?.command.requestId??null,disposed:controller.signal.aborted};},
  get projection(){return model?structuredClone(model):null;},
  read,
  async submit(raw:unknown){enter();try{if(pending)return fail('uncertain');if(!model)return fail('unavailable');pending=prepare(raw,model,scope,planId,context.today());return await transmit(false);}finally{busy=false;}},
  async retryExact(){enter();try{return await transmit(true);}finally{busy=false;}},
  dispose(){controller.abort();model=null;},
 };
}
