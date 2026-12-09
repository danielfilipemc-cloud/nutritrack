import test from 'node:test';
import assert from 'node:assert/strict';
import {id,foundationFixture} from './foundation-fixture';
import {readFile} from 'node:fs/promises';
import {trainingCatalogVersion} from '../lib/training-catalog';
import {parseTrainingPlan,trainingSlots} from '../lib/training-contract';
import {createTrainingSession,TrainingTransportError,type TrainingTransport} from '../lib/training-session';
import {trainingObservations} from '../lib/training-observations';
import {trainingWeeklyHistory,trainingWeekStart,trainingContextForDay} from '../lib/training-weekly';
import {parseTrainingRead} from '../lib/training-read';
import type {TrainingWriteV1} from '../lib/training-write';
const scope={organizationId:id(10),clientId:id(100)},planId=id(700),sessionId=id(701),today='2026-12-09';
const context={scope,planId,today:()=>today};
const plan=(revision=1)=>parseTrainingPlan({contractVersion:1,catalogVersion:trainingCatalogVersion,scope,planId,revision,title:'Plano fictício',from:'2000-01-01',to:'2100-12-31',sessions:[{id:sessionId,title:'Treino A',blocks:[{id:id(702),title:'Exercício',kind:'single',rounds:2,restSeconds:90,items:[{id:id(703),exerciseId:'biceps',mode:'reps',counting:'per-side',target:{min:8,max:12},loadKg:5,rir:2}]}]}]});
const active={publicationRevision:2,plan:plan()};
const professional={active:null,executions:[],hasMore:false,stateRevision:0,draft:null,recipientUserId:null,canWrite:true};
const command=(n=710)=>({requestId:id(n),planId,operation:'save-draft',expected:0,body:plan()});
const ack=(n=710)=>({requestId:id(n),operation:'save-draft',stateRevision:1,draftRevision:1,activePublication:null,replayed:false});
function execution(n:number,day=today,partial=false){return {contractVersion:1,scope,requestId:id(n),planId,planRevision:1,sessionId,performedOn:day,outcome:partial?'partial':'completed',note:null,results:trainingSlots(active.plan.sessions[0]).map((r,i)=>({...r,status:partial&&i===0?'not-recorded':'performed',amount:partial&&i===0?null:8,loadKg:partial&&i===0?null:5,rir:partial&&i===0?null:2}))};}
test('session has no implicit writes, refuses duplicate concurrent submit, exact retry preserves immutable command',async()=>{
 const writes:TrainingWriteV1[]=[];let release:((v:unknown)=>void)|undefined;
 const port:TrainingTransport={read:async()=>professional,write:async c=>{writes.push(structuredClone(c));return new Promise(resolve=>{release=resolve;});}};
 const s=createTrainingSession(port,{...context,audience:'professional'});await assert.rejects(s.submit(command()),/indisponível/);await s.read();
 const raw=command(),first=s.submit(raw);raw.body.title='Mutação posterior';await assert.rejects(s.submit(command(711)),/mudou/);
 release!({...ack(),requestId:id(999)});await assert.rejects(first,/por confirmar/);assert.equal(s.state.uncertain,true);assert.equal(s.projection,null);
 await s.read();await assert.rejects(s.submit(command(711)),/por confirmar/);
 const retry=s.retryExact();assert.deepEqual(writes[1],writes[0]);release!({...ack(),replayed:true});assert.equal((await retry).replayed,true);assert.equal(s.state.uncertain,false);assert.equal(s.projection,null);
 await assert.rejects(s.submit(command(711)),/indisponível/);
});
test('read is fail closed, retry denial remains uncertain and disposed response cannot enter new scope',async()=>{
 let rejectWrite=false;const s=createTrainingSession({read:async()=>professional,write:async()=>{if(rejectWrite)throw new TrainingTransportError('denied');throw Error('network');}},{...context,audience:'professional'});
 await s.read();await assert.rejects(s.submit(command()),/por confirmar/);rejectWrite=true;await assert.rejects(s.retryExact(),/por confirmar/);assert.equal(s.state.pendingRequestId,id(710));
 let deliver:((v:unknown)=>void)|undefined;const late=createTrainingSession({read:async()=>new Promise(resolve=>{deliver=resolve;}),write:async()=>ack()},{...context,audience:'professional'});const reading=late.read();late.dispose();deliver!(professional);await assert.rejects(reading,/contexto/);assert.equal(late.projection,null);
 const denied=createTrainingSession({read:async()=>professional,write:async()=>{throw new TrainingTransportError('denied');}},{...context,audience:'professional'});await denied.read();await assert.rejects(denied.submit(command()),/Sem acesso/);assert.equal(denied.state.uncertain,false);
});
test('observations stay within exact publication and sides, exclude incomplete totals and do not infer load',()=>{
 const first={...active,execution:execution(720,'2026-12-07'),review:null},second={...active,execution:execution(721,'2026-12-08',true),review:null};
 const third={...active,publicationRevision:3,execution:execution(722),review:null};
 const m=parseTrainingRead({active:null,executions:[third,second,first],hasMore:false},'student',scope,planId,today),groups=trainingObservations(m,scope,today);
 assert.equal(groups.length,2);const group=groups.find(g=>g.publicationRevision===2)!;
 const left=group.positions.find(p=>p.side==='left')!,right=group.positions.find(p=>p.side==='right')!;
 assert.deepEqual(left.points.map(p=>p.amount),[16,null]);assert.deepEqual(left.points[0].targetCounts,{below:0,within:2,above:0,skipped:0,unrecorded:0});assert.deepEqual(left.points[1].targetCounts,{below:0,within:1,above:0,skipped:0,unrecorded:1});assert.deepEqual(right.points.map(p=>p.amount),[16,16]);assert.equal(left.points[1].uniformLoadKg,null);assert.deepEqual(left.points[0].rirRange,{min:2,max:2});
});
test('real PGlite transport rehearsal: explicit draft, publish, actual record, receipt replay and review',async()=>{
 const f=await foundationFixture();try{
 await f.db.exec(await readFile(new URL('../supabase/review/training-native-v1.sql',import.meta.url),'utf8'));
 await f.db.exec(`insert into public.client_users(organization_id,client_id,user_id) values('${id(10)}','${id(100)}','${id(4)}');
 insert into public.client_assignments values('${id(10)}','${id(100)}','${id(2)}');
 insert into app_private.training_capabilities_v1 values('${id(10)}','${id(2)}',true);`);
 let lose=false;function port(actor:number,student:boolean):TrainingTransport{return {
 read:async()=> (await f.db.query<{value:unknown}>('select app_private.training_read_v1($1,$2,$3,$4,$5) value',[scope.organizationId,scope.clientId,id(actor),planId,student])).rows[0].value,
 write:async c=>{const r=(await f.db.query<{value:unknown}>('select app_private.training_write_v1($1,$2,$3,$4,$5,$6,$7,$8::jsonb) value',[scope.organizationId,scope.clientId,id(actor),c.requestId,c.planId,c.operation,c.expected,JSON.stringify(c.body)])).rows[0].value;if(lose){lose=false;throw Error('simulated lost response after commit');}return r;}
 };}
 const staff=createTrainingSession(port(2,false),{...context,audience:'professional'}),pupil=createTrainingSession(port(4,true),{...context,audience:'student'});
 await staff.read();await staff.submit(command());await pupil.read();assert.equal(pupil.projection?.active,null);
 await staff.read();await staff.submit({requestId:id(711),planId,operation:'publish',expected:1,body:{recipientUserId:id(4)}});
 await pupil.read();assert.deepEqual(pupil.projection?.active,active);
 const record={requestId:id(730),planId,operation:'record',expected:2,body:execution(730)};
 lose=true;await assert.rejects(pupil.submit(record),/por confirmar/);assert.equal(pupil.state.uncertain,true);assert.equal((await pupil.retryExact()).replayed,true);
 await staff.read();await staff.submit({requestId:id(731),planId,operation:'review',expected:null,body:{executionId:id(730),feedback:'Feedback fictício'}});
 await pupil.read();assert.equal(pupil.projection?.executions.length,1);assert.equal(pupil.projection?.executions[0].review?.feedback,'Feedback fictício');
 assert.equal((await f.db.query<{n:number}>('select count(*)::int n from app_private.training_receipts_v1')).rows[0].n,4);
 }finally{await f.db.close();}
});

test('range review distinguishes below, above, skipped and missing without crediting unknown values',()=>{
 const raw=execution(740);raw.outcome='partial';raw.results[0].amount=7;raw.results[2].amount=13;raw.results[1]={...raw.results[1],status:'skipped',amount:null,loadKg:null,rir:null};raw.results[3]={...raw.results[3],status:'not-recorded',amount:null,loadKg:null,rir:null};
 const m=parseTrainingRead({active,executions:[{...active,execution:raw,review:null}],hasMore:false},'student',scope,planId,today),g=trainingObservations(m,scope,today)[0];
 const left=g.positions.find(p=>p.side==='left')!.points[0],right=g.positions.find(p=>p.side==='right')!.points[0];
 assert.deepEqual(left.targetCounts,{below:1,within:0,above:1,skipped:0,unrecorded:0});assert.deepEqual(right.targetCounts,{below:0,within:0,above:0,skipped:1,unrecorded:1});assert.equal(right.amount,null);
});

test('weekly history separates publications, days, incomplete sets and distinct positions; context excludes historic recipients',()=>{
 const first={...active,execution:execution(750,'2026-12-07'),review:null},second={...active,execution:execution(751,'2026-12-07',true),review:null};
 const third={...active,execution:execution(752,'2026-12-06'),review:null};
 const newer={...active,publicationRevision:3,execution:execution(753,'2026-12-07'),review:null};
 const m=parseTrainingRead({active:{...active,publicationRevision:3},executions:[newer,second,first,third],hasMore:false},'student',scope,planId,today);
 const summary=trainingWeeklyHistory(m,scope,today),week=summary.overview.find(w=>w.publicationRevision===2&&w.weekStart==='2026-12-07')!;
 assert.equal(summary.overview.length,3);assert.equal(week.recordedDays,1);assert.equal(week.recordedExecutions,2);assert.equal(week.daysWithPerformedResults,1);assert.equal(week.performedSlots,7);assert.equal(week.unrecordedSlots,1);
 const left=summary.positions.find(p=>p.publicationRevision===2&&p.side==='left')!,right=summary.positions.find(p=>p.publicationRevision===2&&p.side==='right')!;
 assert.equal(left.weeks[0].totalAmount,null);assert.equal(right.weeks[0].totalAmount,32);assert.equal(summary.coverage,'loaded-records-only');
 const context=trainingContextForDay(m,scope,today,'2026-12-07')!;assert.equal(context.publicationRevision,3);assert.equal(context.recordedExecutions,1);assert.equal(context.performedSlots,4);assert.equal(trainingContextForDay(m,scope,today,'2026-12-06'),null);
 assert.equal(trainingWeekStart('2027-01-01'),'2026-12-28');assert.throws(()=>trainingWeekStart('2026-02-30'));
 assert.equal(trainingContextForDay({...m,active:null},scope,today,'2026-12-07'),null);assert.throws(()=>trainingContextForDay(m,scope,today,'2026-12-10'));
});
test('a partial record with no performed sets does not count as a performed training day',()=>{
 const raw=execution(754);raw.outcome='partial';raw.results=raw.results.map(r=>({...r,status:'not-recorded',amount:null,loadKg:null,rir:null}));
 const m=parseTrainingRead({active,executions:[{...active,execution:raw,review:null}],hasMore:false},'student',scope,planId,today),w=trainingWeeklyHistory(m,scope,today).overview[0];
 assert.equal(w.recordedDays,1);assert.equal(w.daysWithPerformedResults,0);assert.equal(w.executionsWithPerformedResults,0);assert.equal(w.unrecordedSlots,4);
});

test('weekly coverage is explicit at the loaded history limit; missing dates are not fabricated',()=>{
 const history=Array.from({length:50},(_,i)=>({...active,execution:execution(800+i,'2026-12-07'),review:null}));
 const m=parseTrainingRead({active,executions:history,hasMore:true},'student',scope,planId,today),w=trainingWeeklyHistory(m,scope,today);
 assert.equal(w.hasMore,true);assert.equal(w.overview.length,1);assert.equal(w.overview[0].recordedExecutions,50);assert.equal(w.overview[0].recordedDays,1);assert.equal(w.overview[0].performedSlots,200);
 assert.equal(trainingContextForDay(m,scope,today,'2026-12-08'),null);assert.throws(()=>trainingContextForDay(m,{...scope,clientId:id(101)},today,'2026-12-07'));
});
