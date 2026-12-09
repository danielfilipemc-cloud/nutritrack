import {nutritionRequest} from './nutrition-request';
import {TrainingTransportError,type TrainingTransport} from './training-session';
import type {TrainingScope} from './training-contract';
import {parseStudentTrainingPlans,type StudentModuleRpcClient} from './student-module-transports';

const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
export function parseProfessionalTrainingContext(raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==4||!['planIds','hasMore','canWrite','recipientUserId'].every(k=>Object.hasOwn(raw,k)))throw Error('Contexto de treino inválido.');
 const r=raw as Record<string,unknown>,plans=parseStudentTrainingPlans({planIds:r.planIds,hasMore:r.hasMore});
 if(typeof r.canWrite!=='boolean'||(r.recipientUserId!==null&&!uuid(r.recipientUserId))||(!r.canWrite&&r.recipientUserId!==null))throw Error('Contexto de treino inválido.');
 return {...plans,canWrite:r.canWrite,recipientUserId:r.recipientUserId as string|null};
}
export function createProfessionalTrainingPort(client:StudentModuleRpcClient,scope:TrainingScope,userId:string){
 if(!uuid(scope.organizationId)||!uuid(scope.clientId)||!uuid(userId))throw Error('Contexto inválido.');
 const base={p_org:scope.organizationId,p_client:scope.clientId,p_expected_user:userId};
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal,write=false){
  if(signal.aborted)throw new TrainingTransportError('stale');
  let r:Awaited<ReturnType<ReturnType<StudentModuleRpcClient['rpc']>['abortSignal']>>;
  try{r=await nutritionRequest(signal,s=>client.rpc(name,{...base,...args}).abortSignal(s));}
  catch{throw new TrainingTransportError(signal.aborted?'stale':write?'uncertain':'unavailable');}
  if(signal.aborted)throw new TrainingTransportError('stale');
  if(!r||!Object.hasOwn(r,'data')||!Object.hasOwn(r,'error'))throw new TrainingTransportError(write?'uncertain':'unavailable');
  if(r.error){const c=r.error.code;throw new TrainingTransportError(c==='42501'||c==='PT403'?'denied':c==='PT409'?'conflict':c==='22023'?'rejected':write?'uncertain':'unavailable');}
  return r.data;
 }
 return {
  async context(signal:AbortSignal){return parseProfessionalTrainingContext(await call('aura_professional_training_context_v1',{},signal));},
  training(planId:string):TrainingTransport{
   if(!uuid(planId))throw Error('Plano inválido.');
   return {read:signal=>call('aura_professional_training_read_v1',{p_plan:planId},signal),
    write:(c,signal)=>{
     if(c.planId!==planId||c.operation==='record')throw new TrainingTransportError('rejected');
     return call('aura_professional_training_write_v1',{p_plan:planId,p_request:c.requestId,p_op:c.operation,p_expected:c.expected,p_body:c.body},signal,true);
    }};
  }
 };
}
