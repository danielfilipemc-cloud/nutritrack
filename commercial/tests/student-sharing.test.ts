import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSharedResults,parseShareStatus,createSharingPort,type ShareCommand} from '../lib/student-sharing';
import type {StudentModuleRpcClient} from '../lib/student-module-transports';
import {id} from './foundation-fixture';
const today='2026-12-09',scope={organizationId:id(10),clientId:id(100)},user=id(2),recipient={userId:id(4),linkedAt:today+'T10:00:00Z'},sourceId=id(600);
const goal={kind:'goal',sourceId,revision:1,data:{title:'Synthetic goal',state:'active'}};
const comp={kind:'composition',sourceId:id(601),revision:1,data:{day:today,method:'bia',bodyFatPct:24.5}};
test('minimal shared projection rejects staff-only keys, incompatible composition and stale/future days',()=>{
 assert.deepEqual(parseSharedResults([goal,comp],today),[goal,comp]);
 for(const malformed of [[goal,goal],[{...goal,data:{...goal.data,notes:'private'}}],[{...goal,data:{...goal.data,due_on:'invalid'}}],[{...comp,data:{...comp.data,device:'private'}}],[{...comp,data:{...comp.data,leanSoftTissueKg:50}}],[{...comp,data:{...comp.data,day:'2100-01-01'}}],[{...comp,data:{...comp.data,bodyFatPct:null}}]])assert.throws(()=>parseSharedResults(malformed,today));
});
test('staff list validates recipient and exact share state; read-only cannot expose recipient',()=>{
 const status={items:[{sourceId,revision:1,sourceRevision:1,contextRevision:null,fields:['due_on'],active:true,visible:true}],hasMore:false,canWrite:true,recipient};
 assert.equal(parseShareStatus(status,'goal').recipient?.userId,id(4));
 for(const malformed of [{...status,canWrite:false},{...status,items:[{...status.items[0],active:false}]},{...status,items:[{...status.items[0],contextRevision:1}]},{...status,items:[{...status.items[0],fields:['private']}]}])assert.throws(()=>parseShareStatus(malformed,'goal'));
});
test('share transport binds exact scope and recipient and validates exact receipt',async()=>{
 const calls:Record<string,unknown>[]=[];let result:unknown;
 const client:StudentModuleRpcClient={rpc(_name,args){calls.push(args);return {async abortSignal(){return {data:result,error:null};}};}};
 const p=createSharingPort(client,scope,user,today);
 const command:ShareCommand={sourceId,expected:0,sourceRevision:1,contextRevision:null,fields:[],active:true,requestId:id(602),recipient};
 result={requestId:command.requestId,revision:1,replayed:false};await p.save('goal',command,new AbortController().signal);
 assert.equal(calls[0].p_user,user);assert.equal(calls[0].p_recipient,recipient.userId);assert.equal(calls[0].p_linked_at,recipient.linkedAt);assert.equal(calls[0].p_client,scope.clientId);
 await assert.rejects(p.save('goal',{...command,recipient:null},new AbortController().signal));
 result={requestId:command.requestId,revision:2,replayed:false};await assert.rejects(p.save('goal',command,new AbortController().signal));
});
