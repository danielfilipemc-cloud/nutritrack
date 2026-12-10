import test from 'node:test';
import assert from 'node:assert/strict';
import {todayTraining,todayMealPlan,loadToday,type TodaySources} from '../lib/student-today';
import type {StudentOverviewPort} from '../lib/authenticated-student-overview';
import {personalCommand} from './nutrition-personal-fixture';
import {id} from './foundation-fixture';
const scope={organizationId:id(10),clientId:id(100)},user=id(4),day='2026-12-09',planId=id(700);
const plan={contractVersion:1,catalogVersion:'aura-training-2026-12-09-v1',scope,planId,revision:1,title:'Synthetic plan',from:'2026-12-01',to:'2026-12-31',sessions:[{id:id(701),title:'Sessão A',blocks:[{id:id(702),title:'Bloco A',kind:'single',rounds:1,restSeconds:90,items:[{id:id(703),exerciseId:'squat',mode:'reps',counting:'total',target:{min:8,max:12},loadKg:5,rir:2}]}]}]};
const training={active:{publicationRevision:2,plan},executions:[],hasMore:false};
const mealPlan={scope:{...scope,userId:user},revision:1,status:'available',recordedAt:day+'T12:00:00Z',sourceLabel:'Synthetic source',body:{title:'Synthetic meals',notes:null,meals:[{id:id(7100),label:'Almoço',time:null,primary:{source:'manual',items:personalCommand().items},alternatives:[]}]}};
const port=(override:Partial<StudentOverviewPort>={}):StudentOverviewPort=>({identity:async()=>user,links:async()=>[{organization_id:scope.organizationId,client_id:scope.clientId,user_id:user,revoked_at:null}],requirement:async()=>({mode:'recent',satisfied:true,sessionExpiresAt:null,reason:'none',maximumDays:null}),nutrition:async()=>null,assessment:async()=>null,...override});
const sources:TodaySources={training:async()=>training,recovery:async()=>[],nutrition:async()=>({meals:[],nextCursor:null}),mealPlan:async()=>mealPlan};
test('Today only lists sessions in the selected current publication period, not an invented daily schedule',()=>{
 assert.deepEqual(todayTraining(training,scope,planId,day),{state:'available',title:'Synthetic plan',sessions:[{id:id(701),title:'Sessão A',recorded:0}],limitedHistory:false});
 assert.equal(todayTraining(training,scope,planId,'2027-01-01').state,'outside-period');
 assert.equal(todayTraining({active:null,executions:[],hasMore:false},scope,planId,day).state,'none');
 assert.throws(()=>todayTraining(training,{...scope,clientId:id(101)},planId,day));
});
test('Today plan projection excludes internal notes and ingredients, validates exact recipient and keeps plan separate from diary',()=>{
 assert.deepEqual(todayMealPlan(mealPlan,scope,user),{status:'available',title:'Synthetic meals',meals:[{id:id(7100),label:'Almoço',time:null,alternatives:0}]});
 assert.throws(()=>todayMealPlan(mealPlan,scope,id(8)));
 assert.deepEqual(todayMealPlan({...mealPlan,status:'withdrawn',body:null},scope,user),{status:'withdrawn',title:null,meals:[]});
});
test('Today independently denies a module and rejects all results on late session or link change',async()=>{
 const signal=new AbortController().signal;
 const v=await loadToday(port(),scope,user,day,planId,{...sources,recovery:async()=>{throw Error();}},signal);
 assert.equal(v.training.status,'ready');assert.equal(v.recovery.status,'unavailable');assert.equal(v.nutrition.status,'ready');assert.equal(v.mealPlan.status,'ready');
 const none=await loadToday(port(),scope,user,day,null,{...sources,training:async()=>{assert.fail('Must not read absent plan');},mealPlan:undefined},signal);
 assert.equal(none.training.status,'not-selected');assert.equal(none.mealPlan.status,'disabled');
 let linked=true;await assert.rejects(loadToday(port({links:async()=>linked?[{organization_id:scope.organizationId,client_id:scope.clientId,user_id:user,revoked_at:null}]:[]}),scope,user,day,planId,{...sources,nutrition:async()=>{linked=false;return {meals:[],nextCursor:null};}},signal));
});
