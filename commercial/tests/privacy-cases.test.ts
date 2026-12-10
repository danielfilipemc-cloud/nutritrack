import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePrivacyCases,createPrivacyCasesPort,openCase,validReference,type PrivacyCases,type PrivacyCase,type CaseCommand} from '../lib/privacy-cases';
import {id} from './foundation-fixture';
const org=id(10),student=id(4),owner=id(1),cid=id(701),stamp='2026-12-10T10:00:00Z',signal=()=>new AbortController().signal;
const item:PrivacyCase={id:cid,organizationId:org,kind:'erasure',status:'responded',revision:3,blockReason:null,outcome:'partial',createdAt:stamp,updatedAt:stamp,subjectId:null,reference:null};
const page:PrivacyCases={organizationId:null,organizations:[{id:org,name:'Synthetic establishment'}],items:[item],nextCursor:null,selected:item,events:[{revision:1,operation:'create',recordedAt:stamp},{revision:2,operation:'review',recordedAt:stamp},{revision:3,operation:'respond',recordedAt:stamp}]};
test('Assisted privacy requester sees only own case projection, no internal references or invalid transitions',()=>{
 assert.deepEqual(parsePrivacyCases(page,null,null,cid),page);assert.equal(openCase(item),false);assert.equal(openCase({...item,status:'in_review',outcome:null}),true);
 for(const bad of [{...page,organizations:[]},{...page,items:[{...item,subjectId:student}]},{...page,selected:{...item,reference:'case_123'}},{...page,selected:{...item,outcome:null}},{...page,events:[page.events[0],{...page.events[1],operation:'withdraw'},page.events[2]]},{...page,events:page.events.slice(0,2)},{...page,nextCursor:cid},{...page,items:[item,item]}])assert.throws(()=>parsePrivacyCases(bad,null,null,cid));
});
test('Assisted privacy owner projection requires exact org and opaque external reference; no free-text evidence',()=>{
 const detail={...item,subjectId:student,reference:'case_123'},manager={...page,organizationId:org,organizations:[],items:[detail],selected:detail};
 assert.deepEqual(parsePrivacyCases(manager,org,null,cid),manager);
 assert.throws(()=>parsePrivacyCases(manager,id(20),null,cid));assert.throws(()=>parsePrivacyCases({...manager,selected:{...detail,reference:'person@example.invalid'}},org,null,cid));
 for(const x of ['','1234','person@example.invalid','case 123','https://example.invalid','/file','a'.repeat(81)])assert.equal(validReference(x),false);
 assert.equal(validReference('case_123'),true);
});
test('Assisted privacy transport binds exact account, owner scope and revision receipt',async()=>{
 const calls:unknown[]=[];let data:unknown=page;const client={rpc(name:string,args:Record<string,unknown>){calls.push([name,args]);return {async abortSignal(){return {data,error:null};}};}};
 const p=createPrivacyCasesPort(client,student,null);await p.read(null,cid,signal());assert.deepEqual(calls[0],['aura_privacy_cases_read_v1',{u:student,o:null,after_id:null,selected:cid}]);
 const c:CaseCommand={organizationId:org,id:cid,requestId:id(702),expected:0,op:'create',body:{kind:'erasure'}};
 data={id:cid,requestId:id(702),revision:1,replayed:false};await p.action(c,signal());
 assert.deepEqual(calls[1],['aura_privacy_case_action_v1',{u:student,o:org,manager:false,cid,rid:id(702),expected:0,op:'create',b:c.body}]);
 await assert.rejects(p.action({...c,op:'respond',expected:2,body:{outcome:'provided',reference:'case_123'}},signal()));
 const manager=createPrivacyCasesPort(client,owner,org);await assert.rejects(manager.action({...c,organizationId:id(20),op:'review',expected:1,body:{}},signal()));
 await assert.rejects(manager.action({...c,op:'create'},signal()));
 data={id:cid,requestId:id(703),revision:1,replayed:false};await assert.rejects(p.action(c,signal()));
});
