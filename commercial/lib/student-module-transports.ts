import {nutritionRequest} from './nutrition-request';
import {TrainingTransportError,type TrainingTransport} from './training-session';
import {RecoverySessionError,type RecoveryTransport} from './recovery-session';
import type {TrainingScope} from './training-contract';

type RpcResult={data:unknown;error:null|{code?:string}};
export type StudentModuleRpcClient={rpc(name:string,args:Record<string,unknown>):{abortSignal(signal:AbortSignal):PromiseLike<RpcResult>}};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const fail=()=>new Error('Invalid authenticated module context');
export function parseStudentTrainingPlans(raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==2||!Object.hasOwn(raw,'planIds')||!Object.hasOwn(raw,'hasMore'))throw fail();
 const r=raw as Record<string,unknown>,ids=r.planIds;
 if(!Array.isArray(ids)||ids.length>25||typeof r.hasMore!=='boolean'||r.hasMore&&ids.length!==25||ids.some((v,i)=>!uuid(v)||i>0&&v<=ids[i-1]))throw fail();
 return {planIds:ids as string[],hasMore:r.hasMore};
}
type Failure='denied'|'conflict'|'rejected'|'unavailable'|'uncertain'|'stale';
function classify(code:string|undefined,write:boolean):Failure{
 if(code==='42501'||code==='PT403')return 'denied';
 if(code==='PT409')return 'conflict';
 if(code==='22023')return 'rejected';
 return write?'uncertain':'unavailable';
}
/** Bound once to the already verified account and link; server independently
 * derives the actor from auth.uid() and compares expected_user on every call.
 * No global plan ID, arbitrary RPC name, professional mutation or fallback. */
export function createStudentModuleTransports(client:StudentModuleRpcClient,scope:TrainingScope,userId:string){
 if(!uuid(scope.organizationId)||!uuid(scope.clientId)||!uuid(userId))throw fail();
 const base={p_org:scope.organizationId,p_client:scope.clientId,p_expected_user:userId};
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal,write:boolean,error:(k:Failure)=>Error){
  if(signal.aborted)throw error('stale');
  let r:RpcResult;
  try{r=await nutritionRequest(signal,s=>client.rpc(name,{...base,...args}).abortSignal(s));}
  catch{throw error(signal.aborted?'stale':write?'uncertain':'unavailable');}
  if(signal.aborted)throw error('stale');
  if(!r||typeof r!=='object'||!Object.hasOwn(r,'data')||!Object.hasOwn(r,'error'))throw error(write?'uncertain':'unavailable');
  if(r.error)throw error(classify(r.error.code,write));
  return r.data;
 }
 const te=(k:Failure)=>new TrainingTransportError(k),re=(k:Failure)=>new RecoverySessionError(k);
 return {
  async plans(signal:AbortSignal){return parseStudentTrainingPlans(await call('aura_student_training_plans_v1',{},signal,false,te));},
  training(planId:string):TrainingTransport{
   if(!uuid(planId))throw fail();
   return {
    read:signal=>call('aura_student_training_read_v1',{p_plan:planId},signal,false,te),
    write:(command,signal)=>{
     if(command.operation!=='record'||command.planId!==planId)throw te('rejected');
     return call('aura_student_training_record_v1',{p_plan:planId,p_request:command.requestId,p_expected:command.expected,p_body:command.body},signal,true,te);
    }
   };
  },
  nutritionRange:(end:string,days:7|30|90,signal:AbortSignal)=>call('aura_student_nutrition_range_v1',{p_end:end,p_days:days},signal,false,te),
  publishedAssessments:(signal:AbortSignal)=>call('aura_student_published_assessments_v1',{},signal,false,te),
  recovery:{
   readDay:(day,signal)=>call('aura_student_recovery_day_v1',{p_day:day},signal,false,re),
   readWindow:(end,days,signal)=>call('aura_student_recovery_window_v1',{p_end:end,p_days:days},signal,false,re),
   write:(command,signal)=>call('aura_student_recovery_write_v1',{p_day:command.day,p_expected:command.expectedRevision,p_request:command.requestId,p_body:command.body},signal,true,re),
  } satisfies RecoveryTransport
 };
}
