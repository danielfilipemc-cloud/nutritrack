import test from 'node:test';
import assert from 'node:assert/strict';
import {createNutritionPlanOfferPort} from '../lib/nutrition-plan-offer';
import {NutritionPersistenceError,type NutritionRpcClient} from '../lib/nutrition-persistence';
import {createPersonalPlanChanges} from '../lib/nutrition-personal-plan-changes';
import {readPlanSourceWithdrawn} from '../lib/plan-source-alert';
import {id} from './foundation-fixture';
import {planBody,recipeBody} from './native-document-fixture';
import {projectFrozenPlanForReview} from '../lib/nutrition-plan-handoff';

const scope={organizationId:id(10),clientId:id(100),userId:id(4)};
const actor={...scope,userId:id(2)},offerId=id(16001),documentId=id(16002),sourceHash='a'.repeat(64),requestId=id(16003);
const base={offerId,documentId,documentRevision:2,sourceHash};
const plan=planBody();
const source={...plan,meals:[{...plan.meals[0],primary:{source:'recipe',recipeId:id(16004),revision:2,snapshot:recipeBody()}}]};
const projection=projectFrozenPlanForReview({documentId,revision:2,kind:'plan',status:'published',body:source},{documentId,revision:2});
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
 reply={...base,source,acceptedRevision:1,isCurrent:true,sourceAvailable:false,sourceState:'withdrawn'};
 assert.equal((await student.accepted())?.sourceAvailable,false);
 assert.equal((await student.accepted())?.sourceState,'withdrawn');
 reply={offerId,operation:'accept',personalRevision:1,replayed:false};
 assert.deepEqual(await student.decide(decision),reply);
 assert.deepEqual(calls.at(-1)?.args,{p_org:scope.organizationId,p_client:scope.clientId,p_actor:scope.userId,p_offer:offerId,p_request:requestId,p_operation:'accept',p_expected:0,p_source_hash:sourceHash});
 reply={offerId,operation:'accept',personalRevision:1,replayed:true};assert.equal((await student.decide(decision)).replayed,true);
 const staff=createNutritionPlanOfferPort(client,actor,'staff');
 reply={offerId,replayed:false};assert.deepEqual(await staff.offer({recipientId:scope.userId,linkedAt:'2026-01-01T00:00:00Z',documentId,documentRevision:2,requestId}),reply);
 assert.equal(calls.at(-1)?.args.p_actor,actor.userId);
 assert.equal(calls.at(-1)?.args.p_linked_at,'2026-01-01T00:00:00Z');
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


test('staff discovery verifies minimal projections, ordering and cursor and never accepts student fields',async()=>{
 const linkedAt='2026-01-01T00:00:00Z',recipient={recipientId:scope.userId,clientName:'Synthetic pupil A',linkedAt};
 const row={offerId,recipientId:scope.userId,documentId,documentRevision:2,documentTitle:'Synthetic plan',requestId,createdAt:linkedAt,cancelled:false,sourceAvailable:true};
 let reply:unknown={recipient};let calls=0;
 const client:NutritionRpcClient={rpc(){calls++;return {abortSignal:async()=>({data:reply,error:null})};}};
 const staff=createNutritionPlanOfferPort(client,actor,'staff');
 assert.deepEqual(await staff.recipient(),recipient);
 reply={recipient:null};assert.equal(await staff.recipient(),null);
 for(const bad of [{...recipient,emailHint:'student@example.invalid'},{...recipient,recipientId:actor.userId},{...recipient,linkedAt:'bad'},{...recipient,feedback:'private'},{...recipient,clientName:''}]){
  reply={recipient:bad};await assert.rejects(staff.recipient(),kind('invalid-response'));
 }
 reply={recipient:[recipient,recipient]};await assert.rejects(staff.recipient(),kind('invalid-response'));
 reply={offers:[row],nextCursor:null};assert.deepEqual(await staff.staffOffers(),reply);
 for(const bad of [{...row,accepted:true},{...row,personalRevision:1},{...row,cancelled:'false'}]){
  reply={offers:[bad],nextCursor:null};await assert.rejects(staff.staffOffers(),kind('invalid-response'));
 }
 reply={offers:[row],nextCursor:offerId};await assert.rejects(staff.staffOffers(),kind('invalid-response'));
 reply={offers:[row],nextCursor:null};await assert.rejects(staff.staffOffers(offerId),kind('invalid-response'));
 const count=calls;const student=createNutritionPlanOfferPort(client,scope,'student');
 await assert.rejects(student.recipient(),kind('denied'));await assert.rejects(student.staffOffers(),kind('denied'));
 assert.equal(calls,count);
});


test('read-only receipt recovery is scoped, validates the exact revision and never retries a write',async()=>{
 let reply:unknown=null;const calls:{name:string;args:Record<string,unknown>}[]=[];
 const client:NutritionRpcClient={rpc(name,args){calls.push({name,args});return {abortSignal:async()=>({data:reply,error:null})};}};
 const staff=createNutritionPlanOfferPort(client,actor,'staff'),student=createNutritionPlanOfferPort(client,scope,'student');
 assert.equal(await staff.offerStatus(requestId),null);
 reply={offerId,recipientId:scope.userId,documentId,documentRevision:2};
 assert.deepEqual(await staff.offerStatus(requestId),reply);
 reply={offerId,operation:'accept',expectedRevision:0,personalRevision:1};
 assert.deepEqual(await student.decisionStatus(requestId),reply);
 reply={offerId,operation:'accept',expectedRevision:0,personalRevision:2};await assert.rejects(student.decisionStatus(requestId),kind('invalid-response'));
 const count=calls.length;await assert.rejects(staff.decisionStatus(requestId),kind('denied'));await assert.rejects(student.offerStatus(requestId),kind('denied'));assert.equal(calls.length,count);
 assert.ok(calls.every(c=>c.name.endsWith('_status_v1')&&c.args.p_request===requestId));
});


test('accepted provenance requires an explicit consistent source lifecycle',async()=>{
 let reply:unknown=null;
 const client:NutritionRpcClient={rpc(){return {abortSignal:async()=>({data:reply,error:null})};}};
 const student=createNutritionPlanOfferPort(client,scope,'student');
 const common={...base,source,acceptedRevision:1,isCurrent:true};
 for(const sourceState of ['available','withdrawn','superseded','authority_lost','cancelled']){
  reply={...common,sourceState,sourceAvailable:sourceState==='available'};
  assert.equal((await student.accepted())?.sourceState,sourceState);
 }
 for(const bad of [{...common,sourceAvailable:true},{...common,sourceState:'unknown',sourceAvailable:false},{...common,sourceState:'withdrawn',sourceAvailable:true}]){
  reply=bad;await assert.rejects(student.accepted(),kind('invalid-response'));
 }
});

test('RN-10: newest-first delivery pages accept opaque UUID cursors and reject duplicates or reversed chronology',async()=>{
 const row={recipientId:scope.userId,documentId,documentRevision:2,documentTitle:'Synthetic plan',requestId,cancelled:false,sourceAvailable:true};
 const recent={...row,offerId:id(16001),createdAt:'2026-01-02T00:00:00.123456Z'};
 const earlier={...row,offerId:id(16009),createdAt:'2026-01-01T00:00:00Z'};
 const tie={...recent,offerId:id(16002)};
 let reply:unknown={offers:[tie,recent,earlier],nextCursor:null};
 const staff=createNutritionPlanOfferPort({rpc(){return {abortSignal:async()=>({data:reply,error:null})};}},actor,'staff');
 assert.deepEqual(await staff.staffOffers(id(16003)),reply);
 for(const offers of [[earlier,recent],[recent,tie],[recent,recent]]){reply={offers,nextCursor:null};await assert.rejects(staff.staffOffers(),kind('invalid-response'));}
});

test('a write the database says it undid is not reported as uncertain; unknown codes and lost answers still are',async()=>{
 let code='';const client:NutritionRpcClient={rpc(){return {abortSignal:async()=>({data:null,error:{code}})};}};
 const staff=createNutritionPlanOfferPort(client,actor,'staff'),student=createNutritionPlanOfferPort(client,scope,'student'),changes=createPersonalPlanChanges(client,scope);
 const writes=[()=>staff.offer({recipientId:scope.userId,linkedAt:'2026-01-01T00:00:00Z',documentId,documentRevision:2,requestId}),()=>staff.cancel(offerId),()=>student.decide(decision),()=>changes.save({contractVersion:1,requestId,expectedRevision:1,operation:'feedback',body:null,comment:'Synthetic feedback'})];
 for(const [c,expected] of [['22023','refused'],['23514','refused'],['55P03','busy'],['PT503','paused'],['XX000','uncertain'],['','uncertain'],['57014','uncertain']]){code=c;for(const w of writes)await assert.rejects(w(),kind(expected),c);}
 code='55P03';await assert.rejects(student.pending(),kind('unavailable'));
});
test('the withdrawn source warning is bound to its scope and never read as safe when it fails',async()=>{
 let data:unknown=null,error:{code:string}|null=null;const calls:{name:string;args:Record<string,unknown>}[]=[],signal=new AbortController().signal;
 const client:NutritionRpcClient={rpc(name,args){calls.push({name,args});return {abortSignal:async()=>({data,error})};}},read=()=>readPlanSourceWithdrawn(client,scope,signal);
 for(const sourceWithdrawn of [true,false]){data={scope,sourceWithdrawn};assert.equal(await read(),sourceWithdrawn);}
 assert.deepEqual(calls[0],{name:'aura_student_plan_source_alert_v1',args:{p_org:scope.organizationId,p_client:scope.clientId}});
 for(const bad of [null,{scope,sourceWithdrawn:'false'},{scope:{...scope,userId:id(9)},sourceWithdrawn:false},{scope,sourceWithdrawn:false,extra:1}]){data=bad;await assert.rejects(read(),kind('invalid-response'));}
 error={code:'42501'};await assert.rejects(read(),kind('denied'));error={code:'PGRST202'};await assert.rejects(read(),kind('unavailable'));
});
