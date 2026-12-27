// Transport used only behind NEXT_PUBLIC_AURA_PLAN_OFFERS (off by default). All authority
// remains in the reviewed SQL candidate. Preserve exact request IDs on retry.
import {NutritionPersistenceError,undoneWrite,type NutritionRpcClient} from './nutrition-persistence';
import {nutritionRequest} from './nutrition-request';
import {waterObject as object,waterId as uuid,waterRevision as revision} from './nutrition-water-command';
import {projectFrozenPlanForReview} from './nutrition-plan-handoff';
import {parseDocumentBody,documentText,type FrozenDish,type PlanBody} from './nutrition-document-command';
type Scope={organizationId:string;clientId:string;userId:string};
const invalid=()=>new NutritionPersistenceError('invalid-response');
const hash=(v:unknown)=>{if(typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))throw new TypeError('Invalid source hash');return v;};
const identity=(v:unknown)=>{const s=uuid(v);if(s==='00000000-0000-0000-0000-000000000000')throw new TypeError('Invalid identity');return s;};
const timestamp=(v:unknown)=>{if(typeof v!=='string'||v.length>48||!Number.isFinite(Date.parse(v)))throw new TypeError('Invalid timestamp');return v;};
const sourceInfo=(v:Record<string,unknown>)=>({offerId:identity(v.offerId),documentId:identity(v.documentId),documentRevision:revision(v.documentRevision),sourceHash:hash(v.sourceHash)});
function projection(v:Record<string,unknown>){
 const info=sourceInfo(v);
 const source=parseDocumentBody('plan',v.source,true) as PlanBody<FrozenDish>;
 const projected=projectFrozenPlanForReview({documentId:info.documentId,revision:info.documentRevision,kind:'plan',status:'published',body:source},{documentId:info.documentId,revision:info.documentRevision});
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
  if(result.error)throw new NutritionPersistenceError(['42501','PT403'].includes(result.error.code||'')?'denied':result.error.code==='PT409'?'conflict':['42883','PGRST202'].includes(result.error.code||'')?'unavailable':write?undoneWrite(result.error.code)||'uncertain':'unavailable');
  return result.data;
 }
 return {
  dispose(){controller.abort();},
  async recipient(){
   const raw=await call('staff','aura_nutrition_offer_recipients_v1',{});
   try{
    const v=object(raw,['recipient']);if(v.recipient===null)return null;
    const x=object(v.recipient,['recipientId','linkedAt','clientName']),recipientId=identity(x.recipientId);
    if(recipientId===ctx.p_actor)throw invalid();
    return {recipientId,linkedAt:timestamp(x.linkedAt),clientName:documentText(x.clientName,160)};
   }catch{throw invalid();}
  },
  async staffOffers(after:string|null=null){
   const cursor=after===null?null:identity(after);
   const raw=await call('staff','aura_nutrition_offer_staff_list_v1',{p_after:cursor});
   try{
    const v=object(raw,['offers','nextCursor']);if(!Array.isArray(v.offers)||v.offers.length>20)throw invalid();
    const offers=v.offers.map(raw=>{
     const x=object(raw,['offerId','recipientId','documentId','documentRevision','documentTitle','requestId','createdAt','cancelled','sourceAvailable']);
     if(typeof x.cancelled!=='boolean'||typeof x.sourceAvailable!=='boolean')throw invalid();
     return {offerId:identity(x.offerId),recipientId:identity(x.recipientId),documentId:identity(x.documentId),documentRevision:revision(x.documentRevision),documentTitle:documentText(x.documentTitle,120),requestId:identity(x.requestId),createdAt:timestamp(x.createdAt),cancelled:x.cancelled,sourceAvailable:x.sourceAvailable};
    });
    const nextCursor=v.nextCursor===null?null:identity(v.nextCursor);
    // Cursor identity is opaque: SQL resolves its exact timestamp within the staff scope.
    // JS Date has only millisecond precision, so use the UUID tie-break only for
    // equal timestamp strings; SQL orders at full PostgreSQL precision.
    if(new Set(offers.map(o=>o.offerId)).size!==offers.length||offers.some((o,i)=>o.offerId===cursor||i>0&&(Date.parse(offers[i-1].createdAt)<Date.parse(o.createdAt)||offers[i-1].createdAt===o.createdAt&&offers[i-1].offerId<=o.offerId))||nextCursor!==null&&(offers.length!==20||offers.at(-1)?.offerId!==nextCursor))throw invalid();
    return {offers,nextCursor};
   }catch{throw invalid();}
  },
  async offerStatus(requestId:string){
   const raw=await call('staff','aura_nutrition_offer_request_status_v1',{p_request:identity(requestId)});
   if(raw===null)return null;
   try{const x=object(raw,['offerId','recipientId','documentId','documentRevision']);return {offerId:identity(x.offerId),recipientId:identity(x.recipientId),documentId:identity(x.documentId),documentRevision:revision(x.documentRevision)};}catch{throw invalid();}
  },
  async decisionStatus(requestId:string){
   const raw=await call('student','aura_nutrition_offer_decision_status_v1',{p_request:identity(requestId)});
   if(raw===null)return null;
   try{const x=object(raw,['offerId','operation','personalRevision','expectedRevision']);const expectedRevision=revision(x.expectedRevision,0),personalRevision=revision(x.personalRevision);
    if(personalRevision!==expectedRevision+1||!['accept','withdraw'].includes(x.operation as string))throw invalid();
    return {offerId:identity(x.offerId),operation:x.operation as 'accept'|'withdraw',expectedRevision,personalRevision};
   }catch{throw invalid();}
  },
  async offer(input:{recipientId:string;linkedAt:string;documentId:string;documentRevision:number;requestId:string}){
   active('staff');
   const raw=await call('staff','aura_nutrition_offer_create_v1',{p_recipient:identity(input.recipientId),p_linked_at:timestamp(input.linkedAt),p_document:identity(input.documentId),p_revision:revision(input.documentRevision),p_request:identity(input.requestId)},true);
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
    const frozen=parseDocumentBody('plan',v.personalBody,true);
    if(JSON.stringify(frozen)!==JSON.stringify(p.projected.body))throw invalid();
    return {...p,personalBody:p.projected.body};
   }catch{throw invalid();}
  },
  async accepted(){
   const raw=await call('student','aura_nutrition_offer_accepted_v1',{});
   if(raw===null)return null;
   try{const v=object(raw,['offerId','documentId','documentRevision','sourceHash','source','acceptedRevision','isCurrent','sourceAvailable','sourceState']);
    const states=['available','withdrawn','superseded','authority_lost','cancelled'] as const;
    if(typeof v.isCurrent!=='boolean'||typeof v.sourceAvailable!=='boolean'||!states.includes(v.sourceState as typeof states[number])||v.sourceAvailable!==(v.sourceState==='available'))throw invalid();
    return {...projection(v),acceptedRevision:revision(v.acceptedRevision),isCurrent:v.isCurrent,sourceAvailable:v.sourceAvailable,sourceState:v.sourceState as typeof states[number]};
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
