import test from 'node:test';
import assert from 'node:assert/strict';
import {id} from './foundation-fixture';
import {parseRecoveryDay,recoveryScaleVersion,recoveryWindow,recoveryFields,recoveryTrainingContext} from '../lib/recovery-contract';
import {emptyRecoveryDraft,recoveryFromDraft,editRecoveryDay} from '../lib/recovery-editor';
const scope={organizationId:id(10),clientId:id(100)},today='2026-12-09';
const raw=(day=today)=>({contractVersion:1,scaleVersion:recoveryScaleVersion,scope,day,sleepMinutes:420,napMinutes:null,sleepQuality:4,fatigue:2,soreness:1,recovery:3});
test('recovery check-in is optional per field, rejects empty, future, foreign or extra fields',()=>{
 assert.equal(parseRecoveryDay(raw(),scope,today).sleepMinutes,420);
 for(const x of [{...raw(),day:'2026-12-10'},{...raw(),day:'2026-02-30'},{...raw(),fatigue:0},{...raw(),sleepMinutes:1.5},{...raw(),sleepMinutes:1441},{...raw(),share:true},{...raw(),scope:{...scope,clientId:id(101)}},{...raw(),sleepMinutes:null,sleepQuality:null,fatigue:null,soreness:null,recovery:null}])assert.throws(()=>parseRecoveryDay(x,scope,today));
 assert.equal(parseRecoveryDay({...raw(),sleepMinutes:0},scope,today).sleepMinutes,0);
 assert.equal(recoveryFields.fatigue.anchors[0],'Nenhuma');assert.equal(recoveryFields.sleepQuality.anchors[0],'Muito má');
});
test('draft starts empty and preserves actual durations, unknown, explicit zero and scale values',()=>{
 const d=emptyRecoveryDraft(today);assert.throws(()=>recoveryFromDraft(d,scope,today));
 const body=recoveryFromDraft({...d,sleepHours:'7',sleepRemainder:'30',napMinutes:'0',fatigue:2},scope,today);
 assert.equal(body.sleepMinutes,450);assert.equal(body.napMinutes,0);assert.equal(body.recovery,null);assert.deepEqual(recoveryFromDraft(editRecoveryDay(body),scope,today),body);
 for(const sleepHours of ['1e1','0x10','1.5','-1','25'])assert.throws(()=>recoveryFromDraft({...d,sleepHours},scope,today));
 assert.throws(()=>recoveryFromDraft({...d,sleepHours:'24',sleepRemainder:'1'},scope,today));
});
test('window uses separate denominators, ordinal distributions, and no fabricated days',()=>{
 const entries=[{revision:2,body:raw('2026-12-07')},{revision:1,body:{...raw('2026-12-09'),sleepMinutes:null,napMinutes:0,fatigue:5,sleepQuality:null}}];
 const w=recoveryWindow(entries,scope,today,today,7);
 assert.equal(w.reportedDays,2);assert.equal(w.start,'2026-12-03');assert.deepEqual(w.sleep,{reported:1,averageMinutes:420});assert.deepEqual(w.naps,{reported:1,averageMinutes:0});assert.deepEqual(w.distributions.fatigue,{reported:2,counts:[0,1,0,0,1]});assert.equal(w.distributions.sleepQuality.reported,1);
 assert.throws(()=>recoveryWindow([...entries,entries[0]],scope,today,today,7));assert.throws(()=>recoveryWindow([{revision:0,body:raw()}],scope,today,today,7));
 assert.equal(recoveryWindow([],scope,today,today,28).sleep.averageMinutes,null);
});
test('training context is descriptive and unavailable for a missing publication or staff projection',()=>{
 const student={audience:'student' as const,active:null,executions:[],hasMore:false};
 assert.deepEqual(recoveryTrainingContext(raw(),student,scope,today),{recovery:parseRecoveryDay(raw(),scope,today),training:null,interpretation:'descriptive-only'});
 assert.throws(()=>recoveryTrainingContext(raw(),{...student,audience:'professional',stateRevision:0,draft:null,recipientUserId:null,canWrite:true},scope,today));
});
