import test from 'node:test';
import assert from 'node:assert/strict';
import {id} from './foundation-fixture';
import {trainingCatalogVersion,trainingExercises} from '../lib/training-catalog';
import {parseTrainingPlan,parseTrainingExecution,trainingSlots,summarizeTraining} from '../lib/training-contract';
const scope={organizationId:id(10),clientId:id(100)},today='2026-12-09';
function plan(){return {contractVersion:1,catalogVersion:trainingCatalogVersion,scope,planId:id(400),revision:2,title:'Treino fictício',from:'2026-12-01',to:'2026-12-31',sessions:[{id:id(401),title:'A',blocks:[{id:id(402),title:'Força',kind:'circuit',rounds:2,restSeconds:90,items:[{id:id(403),exerciseId:'biceps',mode:'reps',counting:'per-side',target:{min:8,max:12},loadKg:5,rir:2},{id:id(404),exerciseId:'squat',mode:'reps',counting:'total',target:{min:8,max:12},loadKg:20,rir:null}]},{id:id(405),title:'Movimento',kind:'single',rounds:1,restSeconds:0,items:[{id:id(406),exerciseId:'march',mode:'seconds',counting:'total',target:{min:30,max:60},loadKg:null,rir:null}]}]}]};}
function execution(){const p=parseTrainingPlan(plan());return {contractVersion:1,scope,requestId:id(450),planId:p.planId,planRevision:p.revision,sessionId:p.sessions[0].id,performedOn:today,outcome:'completed',note:null,results:trainingSlots(p.sessions[0]).map(s=>({...s,status:'performed',amount:s.itemId===id(406)?35:7,loadKg:s.itemId===id(404)?22.5:null,rir:s.itemId===id(406)?null:0}))};}
test('native training plan validates exact structure and versioned exercise protocols',()=>{
 assert.equal(trainingExercises.length,16);assert.equal(trainingSlots(parseTrainingPlan(plan()).sessions[0]).length,7);
 const p=plan();const checked=parseTrainingPlan(p);p.sessions[0].title='Changed';assert.equal(checked.sessions[0].title,'A');
 for(const mutate of [(p:ReturnType<typeof plan>)=>{p.sessions[0].blocks[0].items[0].exerciseId='unknown';},(p:ReturnType<typeof plan>)=>{p.sessions[0].blocks[0].items[0].id=id(402);},(p:ReturnType<typeof plan>)=>{p.sessions[0].blocks[0].items[0].target.max=7;},(p:ReturnType<typeof plan>)=>{p.sessions[0].blocks[1].items[0].rir=2;},(p:ReturnType<typeof plan>)=>{p.sessions[0].blocks[1].items[0].loadKg=0;}]){const p=plan();mutate(p);assert.throws(()=>parseTrainingPlan(p));}
 assert.throws(()=>parseTrainingPlan({...plan(),catalogVersion:'other'}));assert.throws(()=>parseTrainingPlan({...plan(),actorId:id(1)}));
});
test('execution is exact scope and published revision, all slots explicit; completion is not achievement of target',()=>{
 const e=execution(),out=parseTrainingExecution(e,plan(),scope,today);assert.equal(out.results[0].amount,7);assert.equal(out.results[0].rir,0);
 assert.deepEqual(parseTrainingExecution({...e,results:[...e.results].reverse()},plan(),scope,today),out);
 for(const x of [{...e,planRevision:1},{...e,performedOn:'2026-12-10'},{...e,scope:{...scope,clientId:id(101)}},{...e,results:e.results.slice(1)},{...e,results:[e.results[0],...e.results.slice(0,-1)]}])assert.throws(()=>parseTrainingExecution(x,plan(),scope,today));
 assert.throws(()=>parseTrainingExecution(e,plan(),{...scope,organizationId:id(20)},today));
});
test('partial execution distinguishes skipped, unrecorded, null and explicit zero external load',()=>{
 const e=execution();e.outcome='partial';e.results[0]={...e.results[0],status:'skipped',amount:null!,loadKg:null,rir:null};e.results[1]={...e.results[1],status:'not-recorded',amount:null!,loadKg:null,rir:null};e.results[2].loadKg=0;
 const saved=parseTrainingExecution(e,plan(),scope,today);assert.equal(saved.results[0].amount,null);assert.equal(saved.results[2].loadKg,0);
 assert.throws(()=>parseTrainingExecution({...e,outcome:'completed'},plan(),scope,today));
 const bad=structuredClone(e);bad.results[0].loadKg=0;assert.throws(()=>parseTrainingExecution(bad,plan(),scope,today));
});
test('summaries separate sides and units, sum recorded external kg reps only for comparable positions',()=>{
 const e=execution(),s=summarizeTraining(e,plan(),scope,today);assert.deepEqual([s[0].left,s[0].right,s[0].total,s[0].recordedExternalKgReps],[14,14,null,null]);
 assert.deepEqual([s[1].total,s[1].recordedExternalKgReps],[14,315]);assert.deepEqual([s[2].mode,s[2].total,s[2].recordedExternalKgReps],['seconds',35,null]);
 e.results[2].loadKg=null;assert.equal(summarizeTraining(e,plan(),scope,today)[1].recordedExternalKgReps,null);
});
