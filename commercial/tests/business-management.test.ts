import test from 'node:test';
import assert from 'node:assert/strict';
import {priceCents,serviceEnd,commercialStatus,commercialSummary,parseBusinessPage,createBusinessPort,type BusinessCommand,type Agreement} from '../lib/business-management';
import {id} from './foundation-fixture';
const org=id(10),owner=id(1),client=id(100),sid=id(700),aid=id(701),day='2026-12-10',signal=()=>new AbortController().signal;
const service={id:sid,name:'Synthetic service',priceCents:6900,months:1 as const,active:true,revision:2};
const agreement:Agreement={id:aid,clientId:client,serviceId:sid,serviceName:'Synthetic former name',priceCents:4900,months:1,startsOn:day,endsBefore:'2027-01-10',cancelled:false,revision:1};
const page={organizationId:org,day,canManage:true,services:[service],clients:[{id:client,name:'Synthetic client',archived:false}],nextClient:null,selectedClient:client,agreements:[agreement],summary:{active:1,scheduled:0,expired:0,cancelled:0,contractedCents:4900,renewals:0}};
test('Business calendar month clamping and exact integer currency, never infer revenue',()=>{
 assert.equal(priceCents('49,90'),4990);assert.equal(priceCents('0'),0);assert.equal(priceCents('99999,99'),9999999);
 for(const x of ['-1','1e2','1.999',' 49','100000','49,'])assert.throws(()=>priceCents(x));
 assert.equal(serviceEnd('2026-01-31',1),'2026-02-28');assert.equal(serviceEnd('2028-01-31',1),'2028-02-29');assert.equal(serviceEnd('2028-02-29',12),'2029-02-28');assert.equal(serviceEnd('2026-10-31',3),'2027-01-31');
 assert.equal(commercialStatus(agreement,'2026-12-09'),'scheduled');assert.equal(commercialStatus(agreement,day),'active');assert.equal(commercialStatus(agreement,agreement.endsBefore),'expired');assert.equal(commercialStatus({...agreement,cancelled:true,revision:2},day),'cancelled');
 assert.deepEqual(commercialSummary([agreement],day),{active:1,scheduled:0,expired:0,cancelled:0,contractedCents:4900});
});
test('Business page requires exact establishment, selected client, preserved snapshots, dates and bounded projection',()=>{
 assert.deepEqual(parseBusinessPage(page,org,client,null),page);
 for(const x of [{...page,organizationId:id(20)},{...page,selectedClient:id(101)},{...page,nextClient:client},{...page,agreements:[{...agreement,clientId:id(101)}]},{...page,agreements:[{...agreement,endsBefore:'2027-01-09'}]},{...page,agreements:[{...agreement,cancelled:true}]},{...page,agreements:[{...agreement,clinicalNotes:'Private'}]},{...page,summary:{...page.summary,renewals:2}},{...page,services:[service,service]}])assert.throws(()=>parseBusinessPage(x,org,client,null));
});
test('Business transport binds scope and exact receipt and rejects invalid service prices',async()=>{
 const calls:unknown[]=[];let data:unknown=page;const p=createBusinessPort({rpc(name,args){calls.push([name,args]);return {async abortSignal(){return {data,error:null};}};}},org,owner);
 await p.read('%',client,null,signal());assert.deepEqual(calls[0],['aura_business_read_v1',{o:org,u:owner,search_text:'%',client,after_client:null}]);
 const c:BusinessCommand={id:sid,requestId:id(703),expected:2,op:'service',body:{name:'Updated',priceCents:7900,months:1,active:true}};
 data={id:sid,requestId:id(703),revision:3,replayed:false};await p.action(c,signal());
 assert.deepEqual(calls[1],['aura_business_action_v1',{o:org,u:owner,eid:sid,rid:id(703),op:'service',expected:2,b:c.body}]);
 await assert.rejects(p.action({...c,body:{name:'Invalid',priceCents:-1,months:1,active:true}},signal()));
 data={id:sid,requestId:id(704),revision:3,replayed:false};await assert.rejects(p.action(c,signal()));
});
