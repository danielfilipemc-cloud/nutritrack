import test from 'node:test';
import assert from 'node:assert/strict';
import {ownCategories,linkedCategories,parseErasurePreview,parseConsentHistory,createDataLifecyclePort,type ErasurePreview,type ConsentHistory} from '../lib/privacy-data-lifecycle';
import {id} from './foundation-fixture';
const org=id(10),owner=id(1),student=id(4),cid=id(701),stamp='2026-12-10T10:00:00Z',signal=()=>new AbortController().signal;
const own=Object.fromEntries(Object.keys(ownCategories).map(k=>[k,k==='assistedCases'||k==='links'||k==='photos'?1:0])) as ErasurePreview['own'];
const linked=Object.fromEntries(Object.keys(linkedCategories).map(k=>[k,k==='profiles'?1:0])) as ErasurePreview['linkedCandidates'];
const preview:ErasurePreview={format:'aura.erasure-preview.v1',organizationId:org,caseId:cid,caseRevision:2,generatedAt:stamp,complete:false,executionAllowed:false,own,linkedCandidates:linked,staffMembership:false,legacyRetentionConfigured:false};
const history:ConsentHistory={userId:student,historicalOnly:true,items:[{id:id(702),organizationId:org,purpose:'progress_photos',documentVersion:'fixture-v1',accepted:true,recordedAt:stamp},{id:id(703),organizationId:org,purpose:'progress_photos',documentVersion:'fixture-v1',accepted:false,recordedAt:stamp}],nextCursor:null};
test('Erasure inventory is partial, non-executable and bound to the exact case revision',()=>{
 assert.deepEqual(parseErasurePreview(preview,org,cid,2),preview);
 for(const bad of [{...preview,complete:true},{...preview,executionAllowed:true},{...preview,caseRevision:3},{...preview,organizationId:id(20)},{...preview,subjectId:student},{...preview,own:{...own,photos:-1}},{...preview,own:{...own,photoShareAssociations:2}},{...preview,linkedCandidates:{...linked,profiles:2}},{...preview,linkedCandidates:{...linked,financeObligations:1}},{...preview,own:{...own,messagesSent:'1'}}])assert.throws(()=>parseErasurePreview(bad,org,cid,2));
});
test('Historical consent list never claims effective permission and rejects foreign or malformed rows',()=>{
 assert.deepEqual(parseConsentHistory(history,student,null),history);
 for(const bad of [{...history,historicalOnly:false},{...history,userId:id(8)},{...history,items:[{...history.items[0],current:true}]},{...history,items:[history.items[0],history.items[0]]},{...history,items:[{...history.items[0],purpose:'marketing'}]},{...history,nextCursor:id(703)}])assert.throws(()=>parseConsentHistory(bad,student,null));
 assert.throws(()=>parseConsentHistory(history,student,id(702)));
});
test('Lifecycle transport issues only read RPCs with exact account and scope',async()=>{
 const calls:unknown[]=[];let data:unknown=preview;
 const client={rpc(name:string,args:Record<string,unknown>){calls.push([name,args]);return {async abortSignal(){return {data,error:null};}};}};
 const p=createDataLifecyclePort(client,owner);assert.deepEqual(await p.preview(org,cid,2,signal()),preview);
 assert.deepEqual(calls[0],['aura_privacy_erasure_preview_v1',{u:owner,o:org,cid,expected:2}]);
 data=history;const s=createDataLifecyclePort(client,student);assert.deepEqual(await s.consents(null,signal()),history);
 assert.deepEqual(calls[1],['aura_privacy_consent_history_v1',{u:student,after_id:null}]);
 const ctl=new AbortController();ctl.abort();await assert.rejects(s.consents(null,ctl.signal));
});
