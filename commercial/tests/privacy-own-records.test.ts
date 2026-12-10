import test from 'node:test';
import assert from 'node:assert/strict';
import {parseOwnRecords,readOwnRecords,type OwnRecords} from '../lib/privacy-own-records';
import {id} from './foundation-fixture';
const user=id(4),org=id(10),client=id(100),day='2026-12-10',stamp=day+'T10:00:00Z',scope={organizationId:org,clientId:client};
const body={contractVersion:1,scaleVersion:'aura-recovery-2026-12-09-v1',scope,day,sleepMinutes:420,napMinutes:null,sleepQuality:null,fatigue:null,soreness:null,recovery:null};
const page:OwnRecords={format:'aura.own-authored-records.v1',completeAccountExport:false,generatedAt:stamp,userId:user,counts:{recovery:1,training:1,messages:1,checkins:1},data:{recovery:[{...scope,day,revision:1,body}],training:[{...scope,requestId:id(700),recordedAt:stamp,body:{contractVersion:1,scope,requestId:id(700),planId:id(701),planRevision:1,sessionId:id(702),performedOn:day,outcome:'completed',note:null,results:[]}}],messages:[{...scope,threadId:id(703),seq:1,topic:'general',body:'Synthetic own message',sentAt:stamp}],checkins:[{...scope,id:id(704),submittedAt:stamp,answers:{training:4,nutrition:null,energy:null,satisfaction:null,note:null}}]}};
test('Own records export requires exact account and partial coverage, consistent counts and owned record scopes',()=>{
 assert.deepEqual(parseOwnRecords(page,user),page);
 for(const bad of [{...page,userId:id(8)},{...page,completeAccountExport:true},{...page,counts:{...page.counts,recovery:0}},{...page,data:{...page.data,recovery:[{...page.data.recovery[0],body:{...body,scope:{...scope,clientId:id(101)}}}]}},{...page,data:{...page.data,messages:[{...page.data.messages[0],senderId:id(2)}]}},{...page,counts:{...page.counts,messages:2},data:{...page.data,messages:[page.data.messages[0],page.data.messages[0]]}},{...page,data:{...page.data,checkins:[{...page.data.checkins[0],feedback:'Private professional content'}]}}])assert.throws(()=>parseOwnRecords(bad,user));
});
test('Own records port sends account identity only and rejects aborted or foreign response',async()=>{
 const calls:unknown[]=[];let data:unknown=page;const client={rpc(name:string,args:Record<string,unknown>){calls.push([name,args]);return {async abortSignal(){return {data,error:null};}};}};
 assert.deepEqual(await readOwnRecords(client,user,new AbortController().signal),page);
 assert.deepEqual(calls[0],['aura_privacy_own_records_v1',{u:user}]);
 data={...page,userId:id(8)};await assert.rejects(readOwnRecords(client,user,new AbortController().signal));
 const ctl=new AbortController();ctl.abort();await assert.rejects(readOwnRecords(client,user,ctl.signal));
});
