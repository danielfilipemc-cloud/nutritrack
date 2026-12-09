import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfessionalAssessmentPort,parseProfessionalAssessmentList} from '../lib/professional-assessment-port';
import type {StudentModuleRpcClient} from '../lib/student-module-transports';
import {id} from './foundation-fixture';
const scope={organizationId:id(10),clientId:id(100)},user=id(2),today='2026-12-09',signal=()=>new AbortController().signal;
const parent={id:id(900),organization_id:scope.organizationId,client_id:scope.clientId,assessed_on:today,revision:1,superseded_at:null,weight_kg:80,height_cm:175,waist_cm:90};
const raw={items:[{parent,context:null}],hasMore:false,canWrite:true,goals:null};
test('assessment list requires exact scope, current distinct ordered parents and independent objective projection',()=>{
 assert.equal(parseProfessionalAssessmentList(raw,scope,today).goals,undefined);
 const goal={id:id(901),organization_id:scope.organizationId,client_id:scope.clientId,title:'Synthetic goal',state:'active',revision:1};
 assert.deepEqual(parseProfessionalAssessmentList({...raw,goals:[goal]},scope,today).goals,[goal]);
 for(const malformed of [{...raw,items:[raw.items[0],raw.items[0]]},{...raw,hasMore:true},{...raw,items:[{parent:{...parent,client_id:id(101)},context:null}]},{...raw,items:[{parent:{...parent,superseded_at:today},context:null}]},{...raw,goals:[{...goal,organization_id:id(20)}]},{...raw,goals:[{...goal,state:'completed'}]},{...raw,goals:[goal,goal]}])assert.throws(()=>parseProfessionalAssessmentList(malformed,scope,today));
});
test('professional assessment RPC port binds account and assessment and preserves uncertain writes',async()=>{
 const calls:{name:string;args:Record<string,unknown>}[]=[];let code:string|undefined,lost=false;
 const client:StudentModuleRpcClient={rpc(name,args){calls.push({name,args});return {async abortSignal(){if(lost)throw Error('network');return {data:name.endsWith('list_v1')?raw:raw.items[0],error:code?{code}:null};}};}};
 const p=createProfessionalAssessmentPort(client,scope,user,today);
 assert.equal((await p.list(signal())).items[0].parent.id,parent.id);
 const port=p.assessment(parent.id);await port.read(signal());
 const command={requestId:id(910),expectedRevision:0,context:{contractVersion:1 as const,scope,assessmentId:parent.id,assessmentRevision:1,day:today,values:{weight_kg:80,height_cm:175,waist_cm:90},methods:{weight_kg:null,height_cm:null,waist_cm:null},composition:null,revision:1}};
 await port.write(command,signal());
 assert.ok(calls.every(c=>c.args.p_org===scope.organizationId&&c.args.p_client===scope.clientId&&c.args.p_expected_user===user&&!Object.hasOwn(c.args,'p_actor')));
 assert.equal(calls[2].args.p_assessment,parent.id);assert.equal(calls[2].args.p_request,command.requestId);
 assert.throws(()=>port.write({...command,context:{...command.context,assessmentId:id(902)}},signal()),{kind:'rejected'});
 code='PT409';await assert.rejects(port.write(command,signal()),{kind:'conflict'});code='42501';await assert.rejects(port.write(command,signal()),{kind:'rejected'});
 lost=true;await assert.rejects(port.write(command,signal()),{kind:'uncertain'});
});
