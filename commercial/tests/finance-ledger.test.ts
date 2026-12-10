import test from 'node:test';
import assert from 'node:assert/strict';
import {balance,financeStatus,parseFinancePage,createFinancePort,type FinanceCommand,type Obligation} from '../lib/finance-ledger';
import {id} from './foundation-fixture';
const org=id(10),owner=id(1),client=id(100),sid=id(700),aid=id(701),day='2026-12-10',signal=()=>new AbortController().signal;
const obligation:Obligation={agreementId:aid,amountCents:4900,dueOn:'2026-12-09',revision:3,voided:false,receivedCents:2000};
const receipt={id:id(702),seq:2,kind:'receipt',amountCents:2000,receivedOn:day,method:'transfer',reverses:null,reason:null,recordedAt:day+'T10:00:00Z'};
const extra={...receipt,id:id(703),seq:3,amountCents:1000};
const reverse={id:id(704),seq:4,kind:'reverse',amountCents:-1000,receivedOn:null,method:null,reverses:extra.id,reason:'Incorrect record',recordedAt:day+'T11:00:00Z'};
const page={business:{organizationId:org,day,canManage:true,services:[{id:sid,name:'Synthetic service',priceCents:6900,months:1,active:true,revision:2}],clients:[{id:client,name:'Synthetic client',archived:false}],nextClient:null,selectedClient:client,agreements:[{id:aid,clientId:client,serviceId:sid,serviceName:'Synthetic former name',priceCents:4900,months:1,startsOn:day,endsBefore:'2027-01-10',cancelled:false,revision:1}],summary:{active:1,scheduled:0,expired:0,cancelled:0,contractedCents:4900,renewals:0}},obligations:[{...obligation,revision:4}],selectedAgreement:aid,entries:[receipt,extra,reverse],summary:{assessedCents:4900,receivedCents:2000,outstandingCents:2900,overdueCents:2900,unassessed:0}};
test('Finance status and balances distinguish overdue, partial, fully received and voided',()=>{
 assert.equal(balance(obligation),2900);assert.equal(financeStatus(obligation,day),'Em atraso');assert.equal(financeStatus(obligation,obligation.dueOn),'Parcial');
 assert.equal(financeStatus({...obligation,receivedCents:4900},day),'Liquidado');assert.equal(financeStatus({...obligation,voided:true,receivedCents:0},day),'Anulado');
});
test('Finance reconstructs selected ledger, rejects changed scope, duplicate correction and inconsistent totals',()=>{
 assert.deepEqual(parseFinancePage(page,org,client,null,aid),page);
 for(const bad of [{...page,selectedAgreement:id(800)},{...page,obligations:[{...page.obligations[0],amountCents:6900}]},{...page,entries:[receipt,extra,{...reverse,amountCents:-2000}]},{...page,entries:[receipt,extra,{...reverse,reverses:id(999)}]},{...page,entries:[receipt,extra,reverse,{...reverse,id:id(705),seq:5}]},{...page,summary:{...page.summary,receivedCents:0}},{...page,entries:[{...receipt,receivedOn:'2026-12-11'},extra,reverse]},{...page,entries:[receipt,extra,{...reverse,actorId:owner}]}])assert.throws(()=>parseFinancePage(bad,org,client,null,aid));
});
test('Finance transport binds tenant and exact receipt, rejects invalid amount and reason',async()=>{
 const calls:unknown[]=[];let data:unknown=page;const p=createFinancePort({rpc(name,args){calls.push([name,args]);return {async abortSignal(){return {data,error:null};}};}},org,owner);
 await p.read('',client,null,aid,signal());assert.deepEqual(calls[0],['aura_finance_read_v1',{o:org,u:owner,search_text:'',client,after_client:null,agreement:aid}]);
 const c:FinanceCommand={agreementId:aid,requestId:id(705),expected:4,op:'receipt',body:{amountCents:2900,receivedOn:day,method:'mbway'}};
 data={agreementId:aid,requestId:id(705),revision:5,replayed:false};await p.action(c,signal());
 assert.deepEqual(calls[1],['aura_finance_action_v1',{o:org,u:owner,aid,rid:id(705),op:'receipt',expected:4,b:c.body}]);
 await assert.rejects(p.action({...c,body:{amountCents:0,receivedOn:day,method:'mbway'}},signal()));
 await assert.rejects(p.action({...c,op:'reverse',body:{entryId:id(702),reason:' '}},signal()));
 data={agreementId:aid,requestId:id(706),revision:5,replayed:false};await assert.rejects(p.action(c,signal()));
});
