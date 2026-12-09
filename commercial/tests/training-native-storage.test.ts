import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {foundationFixture,id} from './foundation-fixture';
import {trainingCatalogVersion} from '../lib/training-catalog';
import {parseTrainingPlan,trainingSlots,summarizeTraining} from '../lib/training-contract';
import {prepareTrainingWrite,type TrainingWriteV1} from '../lib/training-write';
import {parseTrainingRead} from '../lib/training-read';
const scope={organizationId:id(10),clientId:id(100)},planId=id(500),sessionId=id(501),today='2026-12-09';
function draft(revision=1){return parseTrainingPlan({contractVersion:1,catalogVersion:trainingCatalogVersion,scope,planId,revision,title:'Plano fictício '+revision,from:'2000-01-01',to:'2100-12-31',sessions:[{id:sessionId,title:'Treino A',blocks:[{id:id(502),title:'Exercício',kind:'single',rounds:2,restSeconds:90,items:[{id:id(503),exerciseId:'biceps',mode:'reps',counting:'per-side',target:{min:8,max:12},loadKg:5,rir:2}]}]}]});}
function execution(requestId:string,p=draft()){return {contractVersion:1,scope,requestId,planId,planRevision:p.revision,sessionId,performedOn:today,outcome:'partial',note:'Nota fictícia do aluno',results:trainingSlots(p.sessions[0]).map((s,i)=>({...s,status:i===3?'not-recorded':'performed',amount:i===3?null:8,loadKg:i===3?null:5,rir:i===3?null:2}))};}
test('native write normalization binds exact publication event, scope, request and feedback',()=>{
 const raw={requestId:id(600),planId,operation:'record',expected:2,body:execution(id(600))};
 assert.equal(prepareTrainingWrite(raw,scope,today,{eventRevision:2,plan:draft()}).operation,'record');
 for(const bad of [{...raw,expected:3},{...raw,requestId:id(601)},{...raw,actorId:id(4)}])assert.throws(()=>prepareTrainingWrite(bad,scope,today,{eventRevision:2,plan:draft()}));
 assert.throws(()=>prepareTrainingWrite(raw,{...scope,clientId:id(101)},today,{eventRevision:2,plan:draft()}));
 assert.throws(()=>prepareTrainingWrite({requestId:id(602),planId,operation:'publish',expected:1,body:{recipientUserId:id(4),role:'coach'}},scope,today));
 assert.deepEqual(prepareTrainingWrite({requestId:id(603),planId,operation:'review',expected:null,body:{executionId:id(600),feedback:' Revisto ' }},scope,today).body,{executionId:id(600),feedback:'Revisto'});
});
test('local training storage: draft publication, execution, review, immutable history, exact replay and isolation',async()=>{
 const f=await foundationFixture();try{
  await f.db.exec(await readFile(new URL('../supabase/review/training-native-v1.sql',import.meta.url),'utf8'));
  await f.db.exec(`insert into public.client_users(organization_id,client_id,user_id) values('${id(10)}','${id(100)}','${id(4)}');
  insert into public.client_assignments values('${id(10)}','${id(100)}','${id(2)}'),('${id(10)}','${id(100)}','${id(7)}');
  insert into app_private.training_capabilities_v1 values('${id(10)}','${id(2)}',true),('${id(10)}','${id(7)}',false);`);
  const cmd=(operation:TrainingWriteV1['operation'],n:number,expected:number|null,body:unknown,publication?:{eventRevision:number;plan:unknown})=>prepareTrainingWrite({requestId:id(n),planId,operation,expected,body},scope,today,publication);
  async function write(actor:number,c:TrainingWriteV1,sc=scope){return (await f.db.query<{value:Record<string,unknown>}>('select app_private.training_write_v1($1,$2,$3,$4,$5,$6,$7,$8::jsonb) value',[sc.organizationId,sc.clientId,id(actor),c.requestId,c.planId,c.operation,c.expected,JSON.stringify(c.body)])).rows[0].value;}
  async function read(actor:number,student:boolean,sc=scope){return (await f.db.query<{value:Record<string,unknown>}>('select app_private.training_read_v1($1,$2,$3,$4,$5) value',[sc.organizationId,sc.clientId,id(actor),planId,student])).rows[0].value;}
  const save=cmd('save-draft',610,0,draft());
  assert.equal((await read(2,false)).stateRevision,0);assert.equal((await read(2,false)).canWrite,true);assert.equal((await read(7,false)).canWrite,false);
  await assert.rejects(write(1,save),/Training access denied/);await assert.rejects(write(7,save),/Training access denied/);
  assert.equal((await write(2,save)).stateRevision,1);assert.equal((await write(2,save)).replayed,true);
  assert.equal((await read(4,true)).active,null);assert.equal(Object.hasOwn(await read(4,true),'draft'),false);assert.equal((await read(7,false)).stateRevision,1);
  await assert.rejects(write(2,cmd('publish',611,1,{recipientUserId:id(8)})),/Recipient unavailable/);
  const publish=cmd('publish',611,1,{recipientUserId:id(4)});assert.equal((await write(2,publish)).activePublication,2);
  assert.deepEqual((await read(4,true)).active,{publicationRevision:2,plan:draft()});
  await assert.rejects(write(2,cmd('save-draft',612,1,draft(2))),/Plan state conflict/);
  assert.equal((await write(2,cmd('save-draft',612,2,draft(2)))).stateRevision,3);
  assert.deepEqual((await read(4,true)).active,{publicationRevision:2,plan:draft()});
  const record=cmd('record',613,2,execution(id(613)),{eventRevision:2,plan:draft()});
  const bad=structuredClone(record);if(bad.operation!=='record')throw Error('fixture');bad.body.results[1]=bad.body.results[0];
  await assert.rejects(write(4,bad),/Invalid execution/);await assert.rejects(write(8,record),/Training access denied/);
  assert.equal((await write(4,record)).executionId,id(613));assert.equal((await write(4,record)).replayed,true);
  await assert.rejects(write(4,{...record,body:{...record.body,note:'Outro'}} as TrainingWriteV1),/Request conflict/);
  const review=cmd('review',614,null,{executionId:id(613),feedback:'Feedback fictício'});
  assert.equal((await write(2,review)).reviewed,true);await assert.rejects(write(2,cmd('review',615,null,{executionId:id(613),feedback:'Substituir'})),/Training conflict/);
  const student=parseTrainingRead(await read(4,true),'student',scope,planId,today),records=student.executions;
  const professional=parseTrainingRead(await read(2,false),'professional',scope,planId,today);assert.equal(professional.audience,'professional');if(professional.audience==='professional'){assert.equal(professional.draft?.revision,2);assert.equal(professional.stateRevision,3);assert.equal(professional.canWrite,true);}
  assert.equal(records.length,1);assert.deepEqual(records[0].execution,record.body);assert.deepEqual(records[0].plan,draft());assert.equal(records[0].review?.feedback,'Feedback fictício');
  assert.equal(summarizeTraining(records[0].execution,records[0].plan,scope,today)[0].unrecordedSlots,1);
  assert.equal((await write(2,cmd('withdraw',616,3,null))).activePublication,null);
  assert.equal((await read(4,true)).active,null);assert.equal((await write(4,record)).replayed,true);
  await assert.rejects(write(4,cmd('record',617,2,execution(id(617)),{eventRevision:2,plan:draft()})),/Publication changed/);
  // Republish with a new event; an old execution cannot be submitted against it.
  assert.equal((await write(2,cmd('publish',618,4,{recipientUserId:id(4)}))).activePublication,5);
  await assert.rejects(write(4,cmd('record',619,2,execution(id(619)),{eventRevision:2,plan:draft()})),/Publication changed/);
  // Relinking while a publication is active must not expose the prior recipient's plan or execution.
  await f.db.exec(`update public.client_users set user_id='${id(8)}' where organization_id='${id(10)}' and client_id='${id(100)}'`);
  await assert.rejects(read(4,true),/Training access denied/);await assert.rejects(write(4,record),/Training access denied/);
  assert.deepEqual((await read(8,true)).executions,[]);assert.equal((await read(8,true)).active,null);
  assert.equal((await write(2,cmd('publish',620,5,{recipientUserId:id(8)}))).activePublication,6);
  assert.deepEqual((await read(8,true)).active,{publicationRevision:6,plan:draft(2)});assert.deepEqual((await read(8,true)).executions,[]);
  await assert.rejects(read(5,false,{organizationId:id(20),clientId:id(200)}),/Training access denied/);
  assert.equal((await f.db.query<{n:number}>('select count(*)::int n from app_private.training_receipts_v1')).rows[0].n,8);
  await assert.rejects(f.db.exec("update app_private.training_executions_v1 set body='{}'"),/append-only/);
  await f.asUser(4);await assert.rejects(f.db.exec('select * from app_private.training_versions_v1'));
  await assert.rejects(read(8,true));await assert.rejects(write(2,save));
 }finally{await f.db.close();}
});

test('audience read model rejects foreign plans, staff fields in student response and inconsistent history',()=>{
 const p=draft(),pub={publicationRevision:2,plan:p},record={...pub,execution:execution(id(633)),review:null};
 const own={active:pub,executions:[record],hasMore:false};
 assert.equal(parseTrainingRead(own,'student',scope,planId,today).executions.length,1);
 for(const invalid of [{...own,draft:p},{...own,active:{...pub,plan:{...p,scope:{...scope,clientId:id(101)}}}},{...own,executions:[record,record]},{...own,executions:[{...record,plan:{...p,title:'Divergência'}}]},{...own,executions:[{...record,publicationRevision:3}]},{...own,hasMore:true}])assert.throws(()=>parseTrainingRead(invalid,'student',scope,planId,today));
 const professional={...own,stateRevision:3,draft:draft(2),recipientUserId:id(4),canWrite:true};
 assert.equal(parseTrainingRead(professional,'professional',scope,planId,today).audience,'professional');
 assert.throws(()=>parseTrainingRead({...professional,stateRevision:1},'professional',scope,planId,today));
 assert.throws(()=>parseTrainingRead({...professional,recipientUserId:null},'professional',scope,planId,today));
 assert.equal(parseTrainingRead({active:null,executions:[],hasMore:false,stateRevision:0,draft:null,recipientUserId:null,canWrite:true},'professional',scope,planId,today).active,null);
});
