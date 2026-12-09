import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {foundationFixture,id} from './foundation-fixture';
import {parseRecoveryCommand,parseRecoveryDay,blankRecoveryAnswers,type RecoveryAnswers} from '../lib/recovery-contract';
import {trainingCatalogVersion} from '../lib/training-catalog';
import {parseTrainingPlan,trainingSlots} from '../lib/training-contract';
import {dailyCareContext,type CareContextIdentity} from '../lib/daily-care-context';
const scope={organizationId:id(10),clientId:id(100)},today='2026-12-09',studentUserId=id(4),day=today;
const ctx={scope,studentUserId,today};
const cmd=(n:number,expectedRevision:number,sharedWith:string|null,answers:RecoveryAnswers={...blankRecoveryAnswers(),sleepMinutes:420,fatigue:'medium'})=>parseRecoveryCommand({requestId:id(n),expectedRevision,entry:{contractVersion:1,scope,studentUserId,day,revision:expectedRevision+1,sharedWith,answers}},ctx);
test('optional recovery fields preserve zero and unknown, exact scope and explicit recipient',()=>{
 const c=cmd(801,0,null,{...blankRecoveryAnswers(),sleepMinutes:0});assert.equal(c.entry.answers.sleepMinutes,0);assert.equal(c.entry.answers.fatigue,null);
 for(const answers of [{...blankRecoveryAnswers(),sleepMinutes:1441},{...blankRecoveryAnswers(),sleepMinutes:1.5},{...blankRecoveryAnswers(),fatigue:'extreme'}])assert.throws(()=>cmd(801,0,null,answers as RecoveryAnswers));
 assert.throws(()=>cmd(801,0,id(2),blankRecoveryAnswers()));
 assert.throws(()=>parseRecoveryCommand({...c,expectedRevision:1},ctx));
 assert.throws(()=>parseRecoveryCommand(c,{...ctx,studentUserId:id(8)}));
 assert.throws(()=>parseRecoveryDay(c.entry,{...ctx,day,audience:'professional',actorId:id(2)}));
});
test('recovery local SQL: explicit private/share/unshare, exact replay, no historic disclosure or automatic competence',async()=>{
 const f=await foundationFixture();try{
 await f.db.exec(await readFile(new URL('../supabase/review/recovery-daily-v1.sql',import.meta.url),'utf8'));
 await f.db.exec(`insert into public.client_users(organization_id,client_id,user_id) values('${id(10)}','${id(100)}','${id(4)}');
 insert into public.client_assignments values('${id(10)}','${id(100)}','${id(2)}'),('${id(10)}','${id(100)}','${id(7)}');
 insert into app_private.recovery_capabilities_v1 values('${id(10)}','${id(2)}'),('${id(10)}','${id(7)}');`);
 async function write(c:ReturnType<typeof cmd>,actor=studentUserId){const e=c.entry;return (await f.db.query<{value:Record<string,unknown>}>('select app_private.recovery_save_v1($1,$2,$3,$4,$5,$6,$7,$8::jsonb) value',[scope.organizationId,scope.clientId,actor,c.requestId,e.day,c.expectedRevision,e.sharedWith,JSON.stringify(e.answers)])).rows[0].value;}
 async function read(actor:string,student:boolean,subject=studentUserId){return (await f.db.query<{value:unknown}>('select app_private.recovery_read_day_v1($1,$2,$3,$4,$5,$6) value',[scope.organizationId,scope.clientId,subject,actor,student,day])).rows[0].value;}
 const privateEntry=cmd(810,0,null);await assert.rejects(write(privateEntry,id(2)),/Recovery access denied/);
 assert.equal((await write(privateEntry)).revision,1);assert.equal((await write(privateEntry)).replayed,true);
 assert.deepEqual(await read(studentUserId,true),privateEntry.entry);assert.equal(await read(id(2),false),null);
 await assert.rejects(read(id(1),false),/Recovery access denied/);
 await assert.rejects(write(cmd(811,1,id(3))),/Recovery recipient unavailable/);
 const share=cmd(811,1,id(2));assert.equal((await write(share)).revision,2);
 assert.deepEqual(parseRecoveryDay(await read(id(2),false),{...ctx,day,audience:'professional',actorId:id(2)}),share.entry);
 assert.equal(await read(id(7),false),null);await assert.rejects(write(cmd(812,1,null)),/Recovery revision conflict/);
 await assert.rejects(write(cmd(811,1,null)),/Recovery request conflict/);
 const unshare=cmd(812,2,null);assert.equal((await write(unshare)).revision,3);
 assert.equal(await read(id(2),false),null);assert.equal((await write(share)).replayed,true);assert.equal(await read(id(2),false),null);
 await assert.rejects(f.db.exec("update app_private.recovery_versions_v1 set answers='{}'"),/append-only/);
 await f.db.exec(`update public.client_users set user_id='${id(8)}' where organization_id='${id(10)}' and client_id='${id(100)}'`);
 await assert.rejects(read(studentUserId,true),/Recovery access denied/);await assert.rejects(write(unshare),/Recovery access denied/);assert.equal(await read(id(8),true,id(8)),null);
 await f.asUser(8);await assert.rejects(f.db.exec('select * from app_private.recovery_versions_v1'));await assert.rejects(read(id(8),true,id(8)));
 }finally{await f.db.close();}
});
test('daily context independently bounds source scope, date, current measurements and recovery audience',()=>{
 const identity:CareContextIdentity={...ctx,actorId:id(2),audience:'professional'};
 const envelope={scope,studentUserId,actorId:id(2),audience:'professional' as const};
 const recovery={...envelope,data:cmd(820,0,id(2)).entry};
 const assessment={...envelope,more:false,data:[{id:id(830),assessed_on:day,weight_kg:80,height_cm:null,waist_cm:null,superseded_at:null,note:'not projected'},{id:id(831),assessed_on:day,weight_kg:90,height_cm:null,waist_cm:null,superseded_at:'corrected'},{id:id(832),assessed_on:'2026-12-08',weight_kg:79,height_cm:null,waist_cm:null,superseded_at:null}]};
 const result=dailyCareContext(identity,day,{recovery,assessment});assert.equal(result.training,null);assert.equal(result.coverage.training,'not-provided');assert.deepEqual(result.assessment?.records,[{assessed_on:day,weight_kg:80,height_cm:null,waist_cm:null}]);assert.equal(result.recovery?.answers.fatigue,'medium');
 assert.throws(()=>dailyCareContext(identity,day,{recovery:{...recovery,actorId:id(7)}}));
 assert.throws(()=>dailyCareContext(identity,day,{recovery:{...recovery,data:cmd(821,0,null).entry}}));
 assert.throws(()=>dailyCareContext(identity,day,{assessment:{...assessment,scope:{...scope,clientId:id(101)}}}));
 assert.equal(dailyCareContext(identity,day,{}).recovery,null);
 assert.equal(dailyCareContext(identity,day,{recovery:{...recovery,data:null}}).coverage.recovery,'current-authorized-day');
});

test('daily care context joins the active addressed training publication only; never other recipient or historic measurements',()=>{
 const identity:CareContextIdentity={...ctx,actorId:id(2),audience:'professional'};
 const envelope={scope,studentUserId,actorId:id(2),audience:'professional' as const};
 const planId=id(840),sessionId=id(841),plan=parseTrainingPlan({contractVersion:1,catalogVersion:trainingCatalogVersion,scope,planId,revision:1,title:'Treino fictício',from:'2026-12-01',to:'2026-12-31',sessions:[{id:sessionId,title:'Treino A',blocks:[{id:id(842),title:'Exercício',kind:'single',rounds:1,restSeconds:90,items:[{id:id(843),exerciseId:'squat',mode:'reps',counting:'total',target:{min:8,max:12},loadKg:null,rir:null}]}]}]});
 const record=(n:number,publicationRevision:number)=>({publicationRevision,plan,review:null,execution:{contractVersion:1,scope,requestId:id(n),planId,planRevision:1,sessionId,performedOn:day,outcome:'completed',note:'Nota não projetada',results:trainingSlots(plan.sessions[0]).map(s=>({...s,status:'performed',amount:9,loadKg:null,rir:null}))}});
 const data={active:{publicationRevision:3,plan},executions:[record(844,2),record(845,3)],hasMore:false,stateRevision:3,draft:plan,recipientUserId:studentUserId,canWrite:true};
 const training={...envelope,planId,data};
 const combined=dailyCareContext(identity,day,{training,recovery:{...envelope,data:cmd(846,0,id(2)).entry},assessment:{...envelope,more:false,data:[{id:id(847),assessed_on:day,weight_kg:80,height_cm:null,waist_cm:null,superseded_at:null}]}});
 assert.equal(combined.training?.recordedExecutions,1);assert.equal(combined.training?.performedSlots,1);assert.equal(combined.training?.publicationRevision,3);assert.equal(combined.assessment?.records[0].weight_kg,80);assert.equal(combined.recovery?.answers.sleepMinutes,420);
 assert.ok(!JSON.stringify(combined).includes('Nota não projetada'));
 assert.throws(()=>dailyCareContext(identity,day,{training:{...training,data:{...data,recipientUserId:id(8)}}}));
 assert.throws(()=>dailyCareContext(identity,day,{assessment:{...envelope,more:false,data:[{id:id(848),client_id:id(101),assessed_on:day,weight_kg:80,height_cm:null,waist_cm:null,superseded_at:null}]}}));
 assert.equal(dailyCareContext(identity,'2026-12-08',{training}).training,null);
});
