import test from 'node:test';
import assert from 'node:assert/strict';
import {parseProfessional360,professional360Summary,professional360Signals,createProfessional360Port} from '../lib/professional-360';
import {id} from './foundation-fixture';
const org=id(10),today='2026-12-09',row={id:id(100),name:'Synthetic',assessment:null,followup:{nextReview:null,activeGoals:1,overdueGoals:1},training:{publishedPlans:0,unreviewedExecutions:0},nutrition:false,schedule:false};
const page={organizationId:org,day:today,items:[row],nextCursor:null};
test('360 distinguishes no authorization from an authorized zero and limits totals to loaded page',()=>{
 const p=parseProfessional360(page,org,null);assert.deepEqual(professional360Signals(p.items[0],today),{assessmentDue:null,reviewDue:false,goalOverdue:true,trainingReview:false,hasPriority:true});
 assert.deepEqual(professional360Summary(p),{loaded:1,priorities:1,assessments:{available:0,due:0},followup:{available:1,due:1},training:{available:1,due:0}});
 assert.equal(professional360Signals({...row,assessment:{latestDay:'2026-11-09'}},today).assessmentDue,false);
 assert.equal(professional360Signals({...row,assessment:{latestDay:'2026-11-08'}},today).assessmentDue,true);
 for(const bad of [{...page,organizationId:id(20)},{...page,nextCursor:row.id},{...page,items:[row,row]},{...page,items:[{...row,privateDiary:[]} ]},{...page,items:[{...row,assessment:{latestDay:'2026-12-10'}}]},{...page,items:[{...row,followup:{...row.followup,overdueGoals:2}}]}])assert.throws(()=>parseProfessional360(bad,org,null));
 assert.throws(()=>parseProfessional360(page,org,row.id));
});
test('360 transport binds user, establishment, literal search and cursor',async()=>{
 const calls:unknown[]=[];
 const port=createProfessional360Port({rpc(name,args){calls.push([name,args]);return {async abortSignal(){return {data:page,error:null};}};}},org,id(2));
 assert.deepEqual(await port('%',null,new AbortController().signal),page);
 assert.deepEqual(calls,[['aura_professional_360_v1',{p_org:org,p_expected_user:id(2),p_search:'%',p_after:null}]]);
 await assert.rejects(port('x'.repeat(161),null,new AbortController().signal));
});
