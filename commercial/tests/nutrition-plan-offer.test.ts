import test from 'node:test';
import assert from 'node:assert/strict';
import {createNutritionPlanOfferPort} from '../lib/nutrition-plan-offer';
import {NutritionPersistenceError,type NutritionRpcClient} from '../lib/nutrition-persistence';
import {id} from './foundation-fixture';
import {planBody,recipeBody} from './native-document-fixture';
import {projectPublishedPlanForReview} from '../lib/nutrition-plan-handoff';

const scope={organizationId:id(10),clientId:id(100),userId:id(4)};
const actor={...scope,userId:id(2)},offerId=id(16001),documentId=id(16002),sourceHash='a'.repeat(64),requestId=id(16003);
const base={offerId,documentId,documentRevision:2,sourceHash};
const plan=planBody();
const source={...plan,meals:[{...plan.meals[0],primary:{source:'recipe',recipeId:id(16004),revision:2,snapshot:recipeBody()}}]};
const projection=projectPublishedPlanForReview({documentId,revision:2,kind:'plan',status:'published',body:source},{documentId,revision:2});
const preview={...base,source,personalBody:projection.body};
const decision={offerId,requestId,sourceHash,expectedRevision:0,operation:'accept' as const};
const kind=(v:string)=>(error:unknown)=>error instanceof NutritionPersistenceError&&error.kind===v;
test('offer transport binds actor and scope, verifies both plan projections and checks decision receipt',async()=>{
 const calls:{name:string;args:Record<string,unknown>}[]=[];
 let reply:unknown=preview;
 const client:NutritionRpcClient={rpc(name,args){calls.push({name,args});return {abortSignal:async()=>({data:reply,error:null})};}};
 const student=createNutritionPlanOfferPort(client,scope,'student');
 const pending=await student.pending();
 assert.deepEqual(pending?.personalBody,projection.body);
 assert.deepEqual(pending?.projected.recipeReferences,projection.recipeReferences);
 assert.deepEqual(calls[0],{name:'aura_nutrition_offer_read_v1',args:{p_org:scope.organizationId,p_client:scope.clientId,p_actor:scope.userId}});
 reply={...base,source,acceptedRevision:1,isCurrent:true,sourceAvailable:false};
 assert.equal((await student.accepted())?.sourceAvailable,false);
 reply={offerId,operation:'accept',personalRevision:1,replayed:false};
 assert.deepEqual(await student.decide(decision),reply);
 assert.deepEqual(calls.at(-1)?.args,{p_org:scope.organizationId,p_client:scope.clientId,p_actor:scope.userId,p_offer:offerId,p_request:requestId,p_operation:'accept',p_expected:0,p_source_hash:sourceHash});
 reply={offerId,operation:'accept',personalRevision:1,replayed:true};assert.equal((await student.decide(decision)).replayed,true);
 const staff=createNutritionPlanOfferPort(client,actor,'staff');
 reply={offerId,replayed:false};assert.deepEqual(await staff.offer({recipientId:scope.userId,documentId,documentRevision:2,requestId}),reply);
 assert.equal(calls.at(-1)?.args.p_actor,actor.userId);
 reply={offerId,cancelled:true};assert.deepEqual(await staff.cancel(offerId),reply);
 const count=calls.length;
 await assert.rejects(staff.pending(),kind('denied'));
 await assert.rejects(student.cancel(offerId),kind('denied'));
 assert.equal(calls.length,count);
});
test('offer transport fails closed on malformed preview, wrong receipt, denied scope and lost acknowledgement',async()=>{
 let reply:unknown=preview,error:{code:string}|null=null,calls=0;
 const client:NutritionRpcClient={rpc(){calls++;return {abortSignal:async()=>({data:reply,error})};}};
 const student=createNutritionPlanOfferPort(client,scope,'student');
 for(const bad of [{...preview,sourceHash:'bad'},{...preview,personalBody:{...projection.body,title:'Different plan'}},{...preview,extra:'private'},{...preview,documentRevision:0}]){
  reply=bad;await assert.rejects(student.pending(),kind('invalid-response'));
 }
 reply={offerId:id(16009),operation:'accept',personalRevision:1,replayed:false};await assert.rejects(student.decide(decision),kind('uncertain'));
 reply={offerId,operation:'accept',personalRevision:2,replayed:false};await assert.rejects(student.decide(decision),kind('uncertain'));
 error={code:'PT409'};await assert.rejects(student.decide(decision),kind('conflict'));
 error={code:'42501'};await assert.rejects(student.pending(),kind('denied'));
 error={code:'PGRST202'};await assert.rejects(student.pending(),kind('unavailable'));
 const count=calls;await assert.rejects(student.decide({...decision,sourceHash:'invalid'}),TypeError);assert.equal(calls,count);
 student.dispose();await assert.rejects(student.pending(),kind('stale'));assert.equal(calls,count);
 const lost:NutritionRpcClient={rpc(){return {abortSignal:async()=>{throw Error('lost acknowledgement');}};}};
 await assert.rejects(createNutritionPlanOfferPort(lost,scope,'student').decide(decision),kind('uncertain'));
});
