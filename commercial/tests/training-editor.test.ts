import test from 'node:test';
import assert from 'node:assert/strict';
import {id} from './foundation-fixture';
import {newPlanDraft,newSession,changeExercise,draftTrainingPlan,editTrainingPlan,newTrainingExecution,changeResultStatus,executionTrainingCommand,executionDraftProgress} from '../lib/training-editor';
const scope={organizationId:id(10),clientId:id(100)},planId=id(500),today='2026-12-09';
function edited(){
 const draft=newPlanDraft(today);draft.title='Plano fictício';draft.to='2026-12-31';
 const s=newSession(id(501),id(502),id(503));s.title='Treino A';const b=s.blocks[0];b.title='Exercício';b.rounds='2';b.restSeconds='90';
 b.items[0]={...changeExercise(b.items[0],'biceps'),counting:'per-side',min:'8',max:'12',loadKg:'5,25',rir:'2'};draft.sessions=[s];return draft;
}
test('editor starts blank, requires explicit targets and preserves round-trip manual plan values',()=>{
 assert.throws(()=>draftTrainingPlan(newPlanDraft(today),scope,planId,1));
 const draft=edited(),p=draftTrainingPlan(draft,scope,planId,1);
 assert.equal(p.sessions[0].blocks[0].items[0].loadKg,5.25);
 assert.deepEqual(draftTrainingPlan(editTrainingPlan(p),scope,planId,1),p);
 assert.equal(draft.sessions[0].blocks[0].items[0].loadKg,'5,25');
 for(const bad of ['','1e2','0x10','8.5','-1']){const d=edited();d.sessions[0].blocks[0].items[0].min=bad;assert.throws(()=>draftTrainingPlan(d,scope,planId,1));}
 const i=draft.sessions[0].blocks[0].items[0];assert.deepEqual(changeExercise(i,'march'),{id:i.id,exerciseId:'march',mode:'seconds',counting:'total',min:'',max:'',loadKg:'',rir:''});assert.equal(i.min,'8');
});
test('execution editor does not infer actual sets, loads or RIR; stale publication refuses write',()=>{
 const plan=draftTrainingPlan(edited(),scope,planId,1),active={publicationRevision:2,plan},d=newTrainingExecution(active,id(501),today);
 assert.deepEqual(executionDraftProgress(d),{slots:4,performed:0,skipped:0,unrecorded:4});
 assert.ok(d.results.every(r=>r.amount===''&&r.loadKg===''&&r.rir===''));
 const initial=executionTrainingCommand(d,active,scope,id(600),today);
 assert.ok(initial.body.results.every(r=>r.amount===null&&r.loadKg===null));
 assert.throws(()=>executionTrainingCommand({...d,outcome:'completed'},active,scope,id(601),today));
 assert.throws(()=>executionTrainingCommand(d,{...active,publicationRevision:3},scope,id(601),today));
 d.results[0]={...changeResultStatus(d.results[0],'performed'),amount:'7',loadKg:'0',rir:'0'};
 const result=executionTrainingCommand(d,active,scope,id(602),today);
 assert.equal(result.body.results[0].amount,7);assert.equal(result.body.results[0].loadKg,0);assert.equal(result.body.results[0].rir,0);
 assert.equal(result.body.results[1].amount,null);assert.equal(result.body.outcome,'partial');
 assert.deepEqual(changeResultStatus(d.results[0],'skipped'),{...d.results[0],status:'skipped',amount:'',loadKg:'',rir:''});
 d.results[1]={...d.results[1],status:'not-recorded',amount:'5'};assert.throws(()=>executionTrainingCommand(d,active,scope,id(603),today));
});
