import test from 'node:test';
import assert from 'node:assert/strict';
import {validContact,matchesProposal,parseCrmPage,createCrmPort,type CrmCommand,type Proposal} from '../lib/crm-opportunities';
import {id} from './foundation-fixture';
const org=id(10),owner=id(1),client=id(100),sid=id(700),aid=id(701),lid=id(702),day='2026-12-10',stamp=day+'T10:00:00Z',signal=()=>new AbortController().signal;
const proposal:Proposal={serviceId:sid,name:'Synthetic service',serviceRevision:1,priceCents:4900,months:1};
const agreement={id:aid,clientId:client,serviceId:sid,serviceName:proposal.name,priceCents:4900,months:1 as const,startsOn:day,endsBefore:'2027-01-10',cancelled:false,revision:1};
const lead={id:lid,name:'Synthetic prospect',stage:'proposal',source:'website',followupOn:day,stopped:false,revision:3,erased:false,createdAt:stamp,closedAt:null,proposal,lossReason:null,agreementId:null,contact:null};
const detail={...lead,contact:{channel:'email',value:'example@example.invalid'}};
const page={business:{organizationId:org,day,canManage:true,services:[{id:sid,name:proposal.name,priceCents:6900,months:1,active:true,revision:2}],clients:[{id:client,name:'Synthetic client',archived:false}],nextClient:null,selectedClient:client,agreements:[agreement],summary:{active:1,scheduled:0,expired:0,cancelled:0,contractedCents:4900,renewals:0}},items:[lead],nextCursor:null,selected:detail,events:[{seq:1,operation:'create',recordedAt:stamp},{seq:2,operation:'contact',recordedAt:stamp},{seq:3,operation:'proposal',recordedAt:stamp}],summary:{new:0,contacted:0,proposal:1,won:0,lost:0,due:1}};
test('CRM contact minimization and exact commercial proposal matching',()=>{
 assert.ok(validContact('email','example@example.invalid'));assert.ok(validContact('phone','+351 900 000 000'));assert.ok(validContact('in-person',null));
 for(const [ch,value] of [['email','bad'],['phone','abc123'],['phone','+---'],['other','private note'],['in-person','abc']])assert.equal(validContact(ch,value),false);
 assert.ok(matchesProposal(proposal,agreement));assert.equal(matchesProposal(proposal,{...agreement,priceCents:6900}),false);assert.equal(matchesProposal(proposal,{...agreement,cancelled:true}),false);
});
test('CRM rejects contact leakage in list, unauthorized scope and inconsistent stage or history',()=>{
 assert.deepEqual(parseCrmPage(page,org,null,lid,client,null),page);
 for(const x of [{...page,items:[detail]},{...page,items:[lead,lead]},{...page,nextCursor:lid},{...page,selected:{...detail,stopped:true}},{...page,selected:{...detail,stage:'won'}},{...page,selected:{...detail,proposal:null}},{...page,selected:{...detail,erased:true}},{...page,events:page.events.slice(0,2)},{...page,summary:{...page.summary,due:2}}])assert.throws(()=>parseCrmPage(x,org,null,lid,client,null));
 assert.throws(()=>parseCrmPage(page,id(20),null,lid,client,null));
});
test('CRM transport binds tenant, proposal revision and exact receipt',async()=>{
 const calls:unknown[]=[];let data:unknown=page;const p=createCrmPort({rpc(name,args){calls.push([name,args]);return {async abortSignal(){return {data,error:null};}};}},org,owner);
 await p.read('','due',null,lid,'',client,null,signal());assert.deepEqual(calls[0],['aura_crm_read_v1',{o:org,u:owner,search_text:'',stage_filter:'due',after_id:null,selected:lid,client_search:'',client,after_client:null}]);
 const c:CrmCommand={id:lid,requestId:id(703),expected:3,op:'win',body:{agreementId:aid}};
 data={id:lid,requestId:id(703),revision:4,replayed:false};await p.action(c,signal());
 assert.deepEqual(calls[1],['aura_crm_action_v1',{o:org,u:owner,lid,rid:id(703),op:'win',expected:3,b:c.body}]);
 await assert.rejects(p.action({...c,body:{agreementId:aid,automatic:true}},signal()));
 data={id:lid,requestId:id(704),revision:4,replayed:false};await assert.rejects(p.action(c,signal()));
});
