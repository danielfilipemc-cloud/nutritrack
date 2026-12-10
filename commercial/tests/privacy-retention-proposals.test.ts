import test from 'node:test';
import assert from 'node:assert/strict';
import {validProposalBody,parseRetentionProposals,createRetentionPort,type RetentionProposals,type RetentionCommand} from '../lib/privacy-retention-proposals';
import {id} from './foundation-fixture';
const org=id(10),owner=id(1),stamp='2026-12-10T10:00:00Z',signal=()=>new AbortController().signal;
const manual={mode:'manual-review',days:null,anchor:null,reference:'review_123'} as const;
const timed={mode:'time-limited',days:30,anchor:'end-of-service',reference:'review_456'} as const;
const page:RetentionProposals={organizationId:org,effective:false,items:[{...timed,category:'photos',revision:2,recordedAt:stamp}]};
test('Retention proposals never establish effective policy and require duration and anchor together',()=>{
 assert.ok(validProposalBody(manual));assert.ok(validProposalBody(timed));assert.deepEqual(parseRetentionProposals(page,org),page);
 for(const b of [{...manual,days:1},{...timed,days:0},{...timed,days:1.5},{...timed,anchor:null},{...manual,reference:'user@example.invalid'},{...timed,approved:true}])assert.equal(validProposalBody(b),false);
 for(const b of [{...page,effective:true},{...page,organizationId:id(20)},{...page,items:[page.items[0],page.items[0]]},{...page,items:[{...page.items[0],category:'unknown'}]}])assert.throws(()=>parseRetentionProposals(b,org));
});
test('Retention proposal transport binds tenant, category and exact observed revision',async()=>{
 const calls:unknown[]=[];let data:unknown=page;const client={rpc(name:string,args:Record<string,unknown>){calls.push([name,args]);return {async abortSignal(){return {data,error:null};}};}};
 const p=createRetentionPort(client,owner,org);await p.read(signal());assert.deepEqual(calls[0],['aura_privacy_retention_proposals_read_v1',{u:owner,o:org}]);
 const c:RetentionCommand={category:'photos',requestId:id(701),expected:2,body:manual};
 data={category:'photos',requestId:c.requestId,revision:3,replayed:false};await p.save(c,signal());
 assert.deepEqual(calls[1],['aura_privacy_retention_proposal_save_v1',{u:owner,o:org,cat:'photos',rid:c.requestId,expected:2,b:manual}]);
 data={category:'training',requestId:c.requestId,revision:3,replayed:false};await assert.rejects(p.save(c,signal()));
});
