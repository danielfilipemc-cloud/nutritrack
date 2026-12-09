import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {foundationFixture,id} from './foundation-fixture';
import {bindAssessmentContext,prepareAssessmentContext,type AssessmentContextV1,type AssessmentRow} from '../lib/assessment-context';
const scope={organizationId:id(10),clientId:id(100)},today='2026-12-09',assessmentId=id(960);
test('assessment context SQL rehearsal retains exact parent, staff capability, replay and correction isolation',async()=>{
 const f=await foundationFixture();try{
 await f.db.exec(await readFile(new URL('../supabase/review/assessment-context-v1.sql',import.meta.url),'utf8'));
 await f.db.exec(`insert into public.client_assignments values('${id(10)}','${id(100)}','${id(2)}'),('${id(10)}','${id(100)}','${id(7)}');
 insert into public.staff_capabilities values('${id(10)}','${id(2)}','assessments',true),('${id(10)}','${id(7)}','assessments',false);
 insert into public.client_users(organization_id,client_id,user_id) values('${id(10)}','${id(100)}','${id(4)}');
 insert into public.assessments(id,organization_id,client_id,recorded_by,assessed_on,weight_kg,height_cm,waist_cm) values('${assessmentId}','${id(10)}','${id(100)}','${id(2)}','2026-12-01',80,180,90);`);
 const parent:AssessmentRow={id:assessmentId,organization_id:scope.organizationId,client_id:scope.clientId,assessed_on:'2026-12-01',revision:1,superseded_at:null,weight_kg:80,height_cm:180,waist_cm:90};
 const protocol={device:'Equipamento A',protocol:'Protocolo A',conditions:'followed' as const};
 const body:AssessmentContextV1={contractVersion:1,scope,assessmentId,assessmentRevision:1,day:parent.assessed_on,values:{weight_kg:80,height_cm:180,waist_cm:90},methods:{weight_kg:{...protocol,method:'scale'},height_cm:null,waist_cm:{...protocol,method:'waist-midpoint'}},composition:{...protocol,method:'bia',bodyFatPct:24.5,fatMassKg:null,fatFreeMassKg:null,leanSoftTissueKg:null},revision:1};
 const cmd=prepareAssessmentContext({requestId:id(961),expectedRevision:0,context:body},parent,scope,today);
 async function write(actor:number,requestId=cmd.requestId,expected=0,b:unknown=body){return (await f.db.query<{value:Record<string,unknown>}>('select app_private.assessment_context_save_v1($1,$2,$3,$4,$5,$6,$7::jsonb) value',[scope.organizationId,scope.clientId,id(actor),assessmentId,requestId,expected,JSON.stringify(b)])).rows[0].value;}
 async function read(actor:number,assessment=assessmentId){return (await f.db.query<{value:unknown}>('select app_private.assessment_context_read_v1($1,$2,$3,$4) value',[scope.organizationId,scope.clientId,id(actor),assessment])).rows[0].value;}
 assert.equal(await read(2),null);await assert.rejects(write(1),/access denied/);await assert.rejects(write(7),/access denied/);await assert.rejects(read(4),/access denied/);
 await assert.rejects(write(2,id(961),0,{...body,values:{...body.values,weight_kg:81}}),/parent changed/);
 await assert.rejects(write(2,id(961),0,{...body,composition:{...body.composition,leanSoftTissueKg:50}}),/Invalid assessment context/);
 assert.equal((await write(2)).revision,1);assert.equal((await write(2)).replayed,true);assert.deepEqual(bindAssessmentContext(await read(7),parent,scope,today),body);
 await assert.rejects(write(2,id(961),0,{...body,composition:null}),/request conflict/);
 await f.db.exec(`update public.assessments set student_visible=true,revision=2 where id='${assessmentId}'`);
 assert.deepEqual(bindAssessmentContext(await read(2),{...parent,revision:2},scope,today),body);
 await assert.rejects(write(2,id(962),1,{...body,revision:2}),/parent changed/);
 assert.equal((await write(2,id(962),1,{...body,revision:2,assessmentRevision:2,composition:null})).revision,2);assert.equal((await read(7) as AssessmentContextV1).composition,null);
 await assert.rejects(write(2,id(963),1,{...body,revision:2,assessmentRevision:2}),/revision conflict/);
 // Review-only owner adapter must fail closed if the organization requires MFA.
 await f.db.exec(`insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values('${id(10)}',true,1,'${id(1)}')`);
 await assert.rejects(read(2),/access denied/);await assert.rejects(write(2),/access denied/);
 await f.db.exec(`delete from app_private.organization_security where organization_id='${id(10)}'`);
 // Exercise real correction function with synthetic staff identity; old metadata
 // is never attached to the newly created measurement.
 await f.asUser(2);
 const corrected=(await f.db.query<{id:string}>('select public.aura_assessment_correct($1,$2,2,$3,79,180,90,$4) id',[scope.organizationId,assessmentId,parent.assessed_on,'Correção fictícia'])).rows[0].id;
 await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false)");
 assert.equal(await read(2),null);assert.equal(await read(2,corrected),null);assert.equal((await write(2)).replayed,true);
 await assert.rejects(f.db.exec("update app_private.assessment_context_versions_v1 set body='{}'"),/append-only/);
 await f.db.exec(`delete from public.staff_capabilities where organization_id='${id(10)}' and user_id='${id(2)}' and module='assessments'`);
 await assert.rejects(read(2),/access denied/);await assert.rejects(write(2),/access denied/);
 await f.asUser(7);await assert.rejects(f.db.exec('select * from app_private.assessment_context_versions_v1'));await assert.rejects(read(7));
 }finally{await f.db.close();}
});
