import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCheckinAnswers,parseCheckinList,parseCheckinCounts,createCheckinPort,type CheckinCommand} from '../lib/checkin-periodic';
import {id} from './foundation-fixture';
const scope={organizationId:id(10),clientId:id(100)},user=id(4),day='2026-12-10',tid=id(700);
const answers={training:4,nutrition:null,energy:3,satisfaction:null,note:'Synthetic observation'};
const item={id:tid,professionalLabel:'Synthetic coach',revision:2,state:'submitted',opensOn:day,dueOn:day,answers,feedback:null,submittedAt:day+'T10:00:00Z',reviewedAt:null};
const page={items:[item],recipient:null,nextCursor:null,day};
const signal=()=>new AbortController().signal;
test('Check-in accepts voluntary partial response, rejects empty, out of range and hidden fields',()=>{
 assert.deepEqual(parseCheckinAnswers(answers),answers);
 for(const bad of [{...answers,energy:0},{...answers,energy:1.5},{...answers,training:'4'},{...answers,internal:'private'},{training:null,nutrition:null,energy:null,satisfaction:null,note:null},{...answers,note:'   '}])assert.throws(()=>parseCheckinAnswers(bad));
});
test('Check-in list validates state, revision, recipient, ordering and published review',()=>{
 assert.deepEqual(parseCheckinList(page,'student',null),page);
 for(const bad of [{...page,recipient:{userId:id(2),linkedAt:item.submittedAt}},{...page,items:[item,item]},{...page,nextCursor:tid},{...page,items:[{...item,state:'invited'}]},{...page,items:[{...item,feedback:'Unpublished'}]},{...page,items:[{...item,state:'reviewed',revision:3,feedback:'Review',reviewedAt:day+'T09:00:00Z'}]}])assert.throws(()=>parseCheckinList(bad,'student',null));
 assert.deepEqual(parseCheckinCounts([{clientId:scope.clientId,pendingReview:0,overdue:1}],[scope.clientId]),[{clientId:scope.clientId,pendingReview:0,overdue:1}]);
 assert.throws(()=>parseCheckinCounts([{clientId:id(101),pendingReview:0,overdue:1}],[scope.clientId]));
});
test('Check-in binds audience and exact receipt, forbids student review and altered acknowledgment',async()=>{
 const calls:unknown[]=[];let data:unknown=page;
 const p=createCheckinPort({rpc(name,args){calls.push([name,args]);return {async abortSignal(){return {data,error:null};}};}},scope,user,'student');
 await p.list(null,signal());
 const c:CheckinCommand={id:tid,requestId:id(702),expected:1,op:'submit',body:answers};
 data={id:tid,requestId:id(702),revision:2,state:'submitted',replayed:false};await p.action(c,signal());
 assert.deepEqual(calls[1],['aura_checkin_action_v1',{o:scope.organizationId,c:scope.clientId,u:user,audience:'student',tid,rid:id(702),op:'submit',expected:1,b:answers}]);
 await assert.rejects(p.action({...c,op:'review',expected:2,body:'Review'},signal()));
 data={id:tid,requestId:id(703),revision:2,state:'submitted',replayed:false};await assert.rejects(p.action(c,signal()));
});
