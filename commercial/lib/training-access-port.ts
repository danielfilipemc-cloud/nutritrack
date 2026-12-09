import {nutritionRequest} from './nutrition-request';
import type {StudentModuleRpcClient} from './student-module-transports';
export type TrainingAccessMode='none'|'read'|'write';
export type TrainingAccess={organizationId:string;staffId:string;mode:TrainingAccessMode;canManage:boolean};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const mode=(x:unknown):x is TrainingAccessMode=>x==='none'||x==='read'||x==='write';
export function parseTrainingAccess(raw:unknown,org:string,staff:string):TrainingAccess{
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==4||!['organizationId','staffId','mode','canManage'].every(k=>Object.hasOwn(raw,k)))throw Error('Competência inválida.');
 const r=raw as Record<string,unknown>;
 if(!uuid(org)||!uuid(staff)||r.organizationId!==org||r.staffId!==staff||!mode(r.mode)||typeof r.canManage!=='boolean')throw Error('Competência inválida.');
 return {organizationId:org,staffId:staff,mode:r.mode,canManage:r.canManage};
}
export class TrainingAccessError extends Error{
 constructor(readonly kind:'denied'|'conflict'|'rejected'|'unavailable'|'uncertain'){super(kind);}
}
export function createTrainingAccessPort(client:StudentModuleRpcClient,org:string,actor:string,staff:string){
 if(!uuid(org)||!uuid(actor)||!uuid(staff))throw Error('Contexto inválido.');
 const base={p_org:org,p_expected_user:actor,p_staff:staff};
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal,write=false){
  let r;
  try{r=await nutritionRequest(signal,s=>client.rpc(name,{...base,...args}).abortSignal(s));}
  catch{throw new TrainingAccessError(write?'uncertain':'unavailable');}
  if(r.error){const c=r.error.code;throw new TrainingAccessError(c==='42501'||c==='PT403'?'denied':c==='PT409'?'conflict':c==='22023'?'rejected':write?'uncertain':'unavailable');}
  try{return parseTrainingAccess(r.data,org,staff);}catch{throw new TrainingAccessError(write?'uncertain':'unavailable');}
 }
 return {
  read:(signal:AbortSignal)=>call('aura_training_access_read_v1',{},signal),
  async save(current:TrainingAccess,next:TrainingAccessMode,signal:AbortSignal){
   if(current.organizationId!==org||current.staffId!==staff||!current.canManage||!mode(current.mode)||!mode(next))throw new TrainingAccessError('rejected');
   const result=await call('aura_training_access_save_v1',{p_expected:current.mode,p_mode:next},signal,true);
   if(result.mode!==next||!result.canManage)throw new TrainingAccessError('uncertain');
   return result;
  }
 };
}
