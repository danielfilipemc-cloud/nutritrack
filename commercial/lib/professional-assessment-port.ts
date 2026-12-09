import {nutritionRequest} from './nutrition-request';
import {parseAssessmentContextRead} from './assessment-context';
import {AssessmentContextError,type AssessmentContextTransport} from './assessment-context-session';
import type {TrainingScope} from './training-contract';
import type {Objective} from './objectives';
import type {StudentModuleRpcClient} from './student-module-transports';
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const obj=(x:unknown,keys:string[])=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
type Goal=Pick<Objective,'id'|'organization_id'|'client_id'|'state'|'revision'|'title'>;
export function parseProfessionalAssessmentList(raw:unknown,scope:TrainingScope,today:string){
 if(!obj(raw,['items','hasMore','canWrite','goals']))throw Error('Avaliações inválidas.');
 const r=raw as Record<string,unknown>;
 if(!Array.isArray(r.items)||r.items.length>25||typeof r.hasMore!=='boolean'||r.hasMore&&r.items.length!==25||typeof r.canWrite!=='boolean')throw Error('Avaliações inválidas.');
 const seen=new Set<string>();
 const items=r.items.map((v,i)=>{
  if(!uuid(v?.parent?.id)||seen.has(v.parent.id))throw Error('Avaliação inválida.');
  seen.add(v.parent.id);
  const x=parseAssessmentContextRead(v,scope,today,v.parent.id);
  if(i>0){const prev=r.items as {parent:{assessed_on:string;id:string}}[];const a=prev[i-1].parent;if(a.assessed_on<x.parent.assessed_on||a.assessed_on===x.parent.assessed_on&&a.id<=x.parent.id)throw Error('Ordem inválida.');}
  return x;
 });
 let goals:Goal[]|undefined;
 if(r.goals!==null){
  if(!Array.isArray(r.goals)||r.goals.length>25)throw Error('Objetivos inválidos.');
  const ids=new Set<string>();
  goals=r.goals.map(g=>{
   if(!obj(g,['id','organization_id','client_id','title','state','revision'])||!uuid(g.id)||ids.has(g.id)||g.organization_id!==scope.organizationId||g.client_id!==scope.clientId||g.state!=='active'||typeof g.title!=='string'||g.title.trim().length<1||g.title.length>160||!Number.isSafeInteger(g.revision)||g.revision<1)throw Error('Objetivo inválido.');
   ids.add(g.id);return g as Goal;
  });
 }
 return {items,hasMore:r.hasMore,canWrite:r.canWrite,goals};
}
export function createProfessionalAssessmentPort(client:StudentModuleRpcClient,scope:TrainingScope,userId:string,today:string){
 if(!uuid(scope.organizationId)||!uuid(scope.clientId)||!uuid(userId))throw Error('Contexto inválido.');
 const base={p_org:scope.organizationId,p_client:scope.clientId,p_expected_user:userId};
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal,write=false){
  if(signal.aborted)throw new AssessmentContextError('stale');
  let r;
  try{r=await nutritionRequest(signal,s=>client.rpc(name,{...base,...args}).abortSignal(s));}catch{throw new AssessmentContextError(write?'uncertain':'unavailable');}
  if(signal.aborted)throw new AssessmentContextError('stale');
  if(r.error){const c=r.error.code;throw new AssessmentContextError(c==='PT409'?'conflict':c==='22023'||c==='42501'||c==='PT403'?'rejected':write?'uncertain':'unavailable');}
  return r.data;
 }
 return {async list(signal:AbortSignal){return parseProfessionalAssessmentList(await call('aura_professional_assessment_list_v1',{},signal),scope,today);},
  assessment(id:string):AssessmentContextTransport{
   if(!uuid(id))throw Error('Avaliação inválida.');
   return {read:signal=>call('aura_professional_assessment_read_v1',{p_assessment:id},signal),
    write:(c,signal)=>{if(c.context.assessmentId!==id)throw new AssessmentContextError('rejected');
     return call('aura_professional_assessment_save_v1',{p_assessment:id,p_request:c.requestId,p_expected:c.expectedRevision,p_body:c.context},signal,true);}};
  }};
}
