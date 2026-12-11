// Prepared transport only: not imported by the active app. All authority
// remains in the reviewed SQL candidate. Preserve exact request IDs on retry.
import {NutritionPersistenceError,type NutritionRpcClient} from './nutrition-persistence';
import {nutritionRequest} from './nutrition-request';
import {waterObject as object,waterId as uuid,waterRevision as revision} from './nutrition-water-command';
import {projectPublishedPlanForReview} from './nutrition-plan-handoff';
import {parseDocumentBody,type FrozenDish,type PlanBody} from './nutrition-document-command';
type Scope={organizationId:string;clientId:string;userId:string};
const invalid=()=>new NutritionPersistenceError('invalid-response');
const hash=(v:unknown)=>{if(typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))throw new TypeError('Invalid source hash');return v;};
const identity=(v:unknown)=>{const s=uuid(v);if(s==='00000000-0000-0000-0000-000000000000')throw new TypeError('Invalid identity');return s;};
const sourceInfo=(v:Record<string,unknown>)=>({offerId:identity(v.offerId),documentId:identity(v.documentId),documentRevision:revision(v.documentRevision),sourceHash:hash(v.sourceHash)});
function projection(v:Record<string,unknown>){
 const info=sourceInfo(v);
 const source=parseDocumentBody('plan',v.source,true) as PlanBody<FrozenDish>;
 const projected=projectPublishedPlanForReview({documentId:info.documentId,revision:info.documentRevision,kind:'plan',status:'published',body:source},{documentId:info.documentId,revision:info.documentRevision});
 return {...info,source,projected};
}
export function createNutritionPlanOfferPort(client:NutritionRpcClient,scope:Scope,audience:'staff'|'student'){
 const ctx={p_org:identity(scope.organizationId),p_client:identity(scope.clientId),p_actor:identity(scope.userId)};
 const controller=new AbortController();
 const active=(role:'staff'|'student')=>{if(controller.signal.aborted)throw new NutritionPersistenceError('stale');if(audience!==role)throw new NutritionPersistenceError('denied');};
 async function call(role:'staff'|'student',name:string,args:Record<string,unknown>,write=false){
  active(role);let result;
  try{result=await nutritionRequest(controller.signal,signal=>client.rpc(name,{...ctx,...args}).abortSignal(signal));}
  catch{active(role);throw new NutritionPersistenceError(write?'uncertain':'unavailable');}
  active(role);
  if(!result||typeof result!=='object'||!Object.hasOwn(result,'data')||!Object.hasOwn(result,'error'))throw new NutritionPersistenceError(write?'uncertain':'invalid-response');
  if(result.error)throw new NutritionPersistenceError(['42501','PT403'].includes(result.error.code||'')?'denied':result.error.code==='PT409'?'conflict':['42883','PGRST202'].includes(result.error.code||'')?'unavailable':write?'uncertain':'unavailable');
  return result.data;
 }
 return {
  dispose(){controller.abort();},
  async offer(input:{recipientId:string;documentId:string;documentRevision:number;requestId:string}){
   active('staff');
   const raw=await call('staff','aura_nutrition_offer_create_v1',{p_recipient:identity(input.recipientId),p_document:identity(input.documentId),p_revision:revision(input.documentRevision),p_request:identity(input.requestId)},true);
   try{const v=object(raw,['offerId','replayed']);if(typeof v.replayed!=='boolean')throw invalid();return {offerId:identity(v.offerId),replayed:v.replayed};}catch{throw new NutritionPersistenceError('uncertain');}
  },
  async cancel(offerId:string){
   active('staff');const id=identity(offerId);
   const raw=await call('staff','aura_nutrition_offer_cancel_v1',{p_offer:id},true);
   try{const v=object(raw,['offerId','cancelled']);if(identity(v.offerId)!==id||v.cancelled!==true)throw invalid();return {offerId:id,cancelled:true as const};}catch{throw new NutritionPersistenceError('uncertain');}
  },
  async pending(){
   const raw=await call('student','aura_nutrition_offer_read_v1',{});
   if(raw===null)return null;
   try{
    const v=object(raw,['offerId','documentId','documentRevision','sourceHash','source','personalBody']),p=projection(v);
    // Compare canonical parsed forms, not JSON object serialization order from SQL.
    const manual=parseDocumentBody('plan',v.personalBody,true);
    if(JSON.stringify(manual)!==JSON.stringify(p.projected.body))throw invalid();
    return {...p,personalBody:p.projected.body};
   }catch{throw invalid();}
  },
  async accepted(){
   const raw=await call('student','aura_nutrition_offer_accepted_v1',{});
   if(raw===null)return null;
   try{const v=object(raw,['offerId','documentId','documentRevision','sourceHash','source','acceptedRevision','isCurrent','sourceAvailable']);
    if(typeof v.isCurrent!=='boolean'||typeof v.sourceAvailable!=='boolean')throw invalid();
    return {...projection(v),acceptedRevision:revision(v.acceptedRevision),isCurrent:v.isCurrent,sourceAvailable:v.sourceAvailable};
   }catch{throw invalid();}
  },
  async decide(input:{offerId:string;requestId:string;operation:'accept'|'withdraw';expectedRevision:number;sourceHash:string}){
   active('student');const offerId=identity(input.offerId),expectedRevision=revision(input.expectedRevision,0);
   if(expectedRevision>=Number.MAX_SAFE_INTEGER||!['accept','withdraw'].includes(input.operation))throw new TypeError('Invalid decision');
   const raw=await call('student','aura_nutrition_offer_decide_v1',{p_offer:offerId,p_request:identity(input.requestId),p_operation:input.operation,p_expected:expectedRevision,p_source_hash:hash(input.sourceHash)},true);
   try{const v=object(raw,['offerId','operation','personalRevision','replayed']);if(identity(v.offerId)!==offerId||v.operation!==input.operation||revision(v.personalRevision)!==expectedRevision+1||typeof v.replayed!=='boolean')throw invalid();return {offerId,operation:input.operation,personalRevision:expectedRevision+1,replayed:v.replayed};}catch{throw new NutritionPersistenceError('uncertain');}
  }
 };
}
