import test from 'node:test';
import assert from 'node:assert/strict';
import {id} from './foundation-fixture';
import {createAssessmentContextSession,AssessmentContextError,type AssessmentContextTransport} from '../lib/assessment-context-session';
import {prepareAssessmentContext,type AssessmentContextCommand,type AssessmentRow} from '../lib/assessment-context';
const scope={organizationId:id(10),clientId:id(100)},assessmentId=id(980),today=()=> '2026-12-09';
const parent:AssessmentRow={id:assessmentId,organization_id:scope.organizationId,client_id:scope.clientId,assessed_on:today(),revision:1,superseded_at:null,weight_kg:80,height_cm:180,waist_cm:90};
const raw={parent,context:null};
const cmd=(n=981)=>prepareAssessmentContext({requestId:id(n),expectedRevision:0,context:{contractVersion:1,scope,assessmentId,assessmentRevision:1,day:today(),values:{weight_kg:80,height_cm:180,waist_cm:90},methods:{weight_kg:null,height_cm:null,waist_cm:null},composition:null,revision:1}},parent,scope,today());
test('assessment context session binds current parent, strict receipt and exact retry',async()=>{
 const writes:AssessmentContextCommand[]=[];let calls=0;
 const port:AssessmentContextTransport={read:async()=>raw,write:async c=>{writes.push(structuredClone(c));return {requestId:c.requestId,revision:++calls===1?2:1,replayed:calls>1};}};
 const s=createAssessmentContextSession(port,{scope,assessmentId,today});await assert.rejects(s.submit(cmd()),/indisponível/);await s.read();const c=cmd();await assert.rejects(s.submit(c),/por confirmar/);c.context.methods.weight_kg={method:'scale',device:'B',protocol:'B',conditions:'unknown'};
 await s.read();await assert.rejects(s.submit(cmd(982)),/por confirmar/);assert.equal((await s.retryExact()).replayed,true);assert.deepEqual(writes[1],writes[0]);assert.equal(s.state.ready,false);
});
test('assessment read fails closed on foreign or corrected parent; stale response cannot populate new scope',async()=>{
 const context={scope,assessmentId,today};
 const wrong=createAssessmentContextSession({read:async()=>({...raw,parent:{...parent,client_id:id(101)}}),write:async()=>null},context);await assert.rejects(wrong.read(),/indisponível/);
 const corrected=createAssessmentContextSession({read:async()=>({...raw,parent:{...parent,superseded_at:'corrected'}}),write:async()=>null},context);await assert.rejects(corrected.read(),/indisponível/);
 let deliver:((v:unknown)=>void)|undefined;const late=createAssessmentContextSession({read:async()=>new Promise(r=>{deliver=r;}),write:async()=>null},context);const p=late.read();late.dispose();deliver!(raw);await assert.rejects(p,/contexto/);assert.equal(late.projection,null);
 const reject=createAssessmentContextSession({read:async()=>raw,write:async()=>{throw new AssessmentContextError('conflict');}},context);await reject.read();await assert.rejects(reject.submit(cmd()),/mudou/);assert.equal(reject.state.uncertain,false);
});
