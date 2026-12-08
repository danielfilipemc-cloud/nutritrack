import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {personalFixture,personalCommand} from './nutrition-personal-fixture';
import {documentSql,documentCommand,planBody,recipeBody} from './native-document-fixture';
import {nutritionAccess,deny} from './nutrition-db-fixture';
import {id} from './foundation-fixture';
import {parsePersonalPlanState} from '../lib/nutrition-personal-plan';
import type {DocumentCommand,PlanBody,FrozenDish} from '../lib/nutrition-document-command';
type Receipt={documentId:string;revision:number;replayed:boolean};
const org=id(10),client=id(100),student=id(4),scope={organizationId:org,clientId:client,userId:student};
const prepared=(name:string)=>readFile(new URL('../supabase/prepared/'+name,import.meta.url),'utf8');
const review=(name:string)=>readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8');
async function fixture(){
 const f=await personalFixture();
 await f.db.exec('reset role;begin;'+await readFile(documentSql,'utf8')+await prepared('20261114234627_nutrition_personal_plan_reference.sql')+await prepared('20261115004835_nutrition_personal_plan_changes.sql')+await review('nutrition-new-meal-mass.sql')+await review('nutrition-new-document-mass.sql')+await review('nutrition-assisted-delivery.sql')+'commit;');
 await nutritionAccess(f);
 const coach=()=>f.asStudent(2,{aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)}]});
 const pupil=()=>f.asStudent(4,{aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)}]});
 await f.db.exec(`reset role;insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values('${org}',true,1,'${id(1)}');insert into auth.mfa_factors values('${student}','verified','totp'),('${id(2)}','verified','totp');`);
 const save=async(c:DocumentCommand)=>{await coach();return (await f.db.query<{x:Receipt}>('select aura_nutrition_document_save($1,$2,$3::jsonb) x',[org,client,JSON.stringify(c)])).rows[0].x;};
 const op=(n:number,r:Receipt,operation:'publish'|'withdraw',kind:'recipe'|'plan')=>save({...documentCommand(n,kind),documentId:r.documentId,expectedRevision:r.revision,operation,body:null,reason:'Revisão fictícia'});
 const r=await save(documentCommand(8500));const published=await op(8501,r,'publish','recipe');
 const plan=planBody();plan.meals[0].primary={source:'recipe',recipeId:published.documentId,revision:published.revision};plan.meals[0].alternatives=[{id:id(8502),label:'Alternativa fictícia',dish:{source:'manual',items:recipeBody().items.map(i=>({...i,quantity:{amount:50,unit:'g'}}))}}];
 const draft=await save({...documentCommand(8503,'plan'),body:plan});
 const pub=await op(8504,draft,'publish','plan');
 const invoke=(r:Receipt,expected:number,request:number,operation='deliver',target=student,pupilId=client)=>f.db.query<{x:{personalRevision:number;replayed:boolean}}>('select app_private.nutrition_assisted_delivery_v1($1,$2,$3,$4,$5,$6,$7,$8,$9) x',[org,pupilId,target,r.documentId,r.revision,expected,id(request),operation,'Entrega fictícia revista']).then(x=>x.rows[0].x);
 const deliver=async(...args:Parameters<typeof invoke>)=>{await f.db.exec('reset role');return invoke(...args);};
 const read=async()=>{await pupil();return parsePersonalPlanState((await f.db.query<{x:unknown}>('select aura_student_nutrition_plan_read($1,$2) x',[org,client])).rows[0].x,scope);};
 const count=async(table:string)=>{await f.db.exec('reset role');return (await f.db.query<{n:number}>('select count(*)::int n from '+table)).rows[0].n;};
 return {...f,save,op,pub,draft,published,invoke,deliver,read,pupil,coach,count};
}
test('assisted delivery freezes exact published recipe and alternative; consultation is not consumption',async()=>{
 const f=await fixture();try{
  assert.equal((await f.read()).status,'none');
  await deny(f.deliver(f.draft,0,8510),'PT409');
  await deny(f.deliver(f.pub,0,8511,'deliver',id(8)),'42501');
  await f.coach();await deny(f.invoke(f.pub,0,8512),'42501');
  await f.pupil();await deny(f.invoke(f.pub,0,8513),'42501');
  const first=await f.deliver(f.pub,0,8514);assert.equal(first.personalRevision,1);assert.equal(first.replayed,false);
  assert.equal((await f.deliver(f.pub,0,8514)).replayed,true);
  await deny(f.deliver(f.pub,1,8514),'PT409');await deny(f.deliver(f.pub,1,8515),'PT409');
  const state=await f.read();assert.equal(state.revision,1);assert.ok(state.body);const meal=state.body!.meals[0];assert.equal(meal.primary.source,'manual');if(meal.primary.source!=='manual')throw Error('expected frozen manual');
  assert.equal(meal.primary.items[0].quantity.amount,150);const alt=meal.alternatives[0].dish;if(alt.source!=='manual')throw Error('expected manual');assert.equal(alt.items[0].quantity.amount,50);
  assert.equal(await f.count('nutrition_meals'),0);
  // New publication of recipe does not change the already frozen plan/delivered copy.
  const newer=recipeBody();newer.items[0].quantity.amount=300;
  const draft=await f.save({...documentCommand(8516),documentId:f.published.documentId,expectedRevision:f.published.revision,body:newer,reason:'Nova quantidade'});
  await f.op(8517,draft,'publish','recipe');
  const current=await f.read();assert.deepEqual(current.body,state.body);
  // Explicit personal diary command for selected alternative; never implicit.
  const command={...personalCommand(8518),items:alt.items};
  await f.db.query('select aura_student_nutrition_meal_save($1,$2,$3::jsonb)',[org,client,JSON.stringify(command)]);
  assert.equal(await f.count('nutrition_meals'),1);
  await f.coach();assert.equal((await f.db.query('select * from nutrition_meals')).rows.length,0);
  const withdrawn=await f.op(8519,f.pub,'withdraw','plan');
  await deny(f.deliver(f.pub,1,8520),'PT409');await f.deliver(withdrawn,1,8521,'withdraw');
  assert.equal((await f.read()).status,'withdrawn');assert.equal(await f.count('app_private.nutrition_personal_plan_versions'),2);assert.equal(await f.count('nutrition_meals'),1);
  await f.db.exec('reset role;set role anon');await deny(f.invoke(f.pub,0,8522),'42501');
 }finally{await f.db.close();}
});
test('private adjustments remain private and block assisted overwrite or withdrawal',async()=>{
 const f=await fixture();try{
  await f.deliver(f.pub,0,8530);const state=await f.read();
  const body=structuredClone(state.body) as PlanBody<FrozenDish>;body.title='Ajuste privado fictício';
  await f.db.query('select aura_student_nutrition_plan_change($1,$2,$3::jsonb)',[org,client,JSON.stringify({contractVersion:1,requestId:id(8531),expectedRevision:1,operation:'revise',body,comment:'Ajuste pessoal'})]);
  await deny(f.deliver(f.pub,1,8532),'PT409');await deny(f.deliver(f.pub,2,8533),'PT409');
  const w=await f.op(8534,f.pub,'withdraw','plan');await deny(f.deliver(w,2,8535,'withdraw'),'PT409');
  assert.equal((await f.read()).body?.title,'Ajuste privado fictício');
  assert.equal(await f.count('app_private.nutrition_assisted_delivery_receipts'),1);
  await f.coach();await deny(f.db.query('select * from app_private.nutrition_assisted_delivery_receipts'),'42501');await deny(f.db.query('select * from app_private.nutrition_personal_plan_versions'),'42501');
  await f.db.exec(`reset role;update client_users set revoked_at=now() where user_id='${student}';`);
  await deny(f.deliver(f.pub,0,8530),'42501');
  assert.equal(await f.count('app_private.nutrition_personal_plan_versions'),2);assert.equal(await f.count('nutrition_meals'),0);
 }finally{await f.db.close();}
});
