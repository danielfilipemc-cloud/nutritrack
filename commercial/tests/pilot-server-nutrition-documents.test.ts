import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {id} from './foundation-fixture';
import {deny} from './nutrition-db-fixture';
import {documentFixture,documentCommand,planBody,recipeBody} from './native-document-fixture';
import {personalFixture} from './nutrition-personal-fixture';
import type {RecipeBody,PlanBody,DocumentCommand} from '../lib/nutrition-document-command';
const source=(name:string)=>readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8');
const prepared=(name:string)=>readFile(new URL('../supabase/prepared/'+name,import.meta.url),'utf8');
const badRecipe=():RecipeBody=>{const r=recipeBody();r.items[0].composition.nutrients={calories:null,protein:80,carbs:80,fat:80};return r;};
type F=Awaited<ReturnType<typeof documentFixture>>;
type R={documentId:string;revision:number;replayed:boolean};
async function install(f:F){await f.db.exec('reset role;begin;'+await source('nutrition-new-meal-mass.sql')+await source('nutrition-new-document-mass.sql')+'commit;');}
async function raw(f:F,c:DocumentCommand,pupil=id(100)){return (await f.db.query<{x:R}>('select aura_nutrition_document_save($1,$2,$3::jsonb) x',[id(10),pupil,JSON.stringify(c)])).rows[0].x;}
const operation=(n:number,r:R,op:'publish'|'withdraw',kind:'recipe'|'plan'='recipe'):DocumentCommand=>({...documentCommand(n,kind),documentId:r.documentId,expectedRevision:r.revision,operation:op,body:null,reason:'Revisão sintética'});
test('new professional recipes, alternatives and publications checked; old receipts and withdrawal preserved',async()=>{
 const f=await documentFixture();try{
  const c={...documentCommand(8300),body:badRecipe()},legacy=await raw(f,c);
  const oldPub=await raw(f,operation(8301,legacy,'publish'));
  const oldDraft=await raw(f,{...documentCommand(8302),body:badRecipe()});
  await install(f);await f.asUser(2);
  assert.deepEqual(await raw(f,c),{...legacy,replayed:true});
  assert.deepEqual(await raw(f,operation(8301,legacy,'publish')),{...oldPub,replayed:true});
  await deny(raw(f,{...documentCommand(8303),body:badRecipe()}),'22023');
  await deny(raw(f,operation(8304,oldDraft,'publish')),'22023');
  const p=planBody();p.meals[0].alternatives=[{id:id(8305),label:'Opção inválida',dish:{source:'manual',items:badRecipe().items}}];
  await deny(raw(f,{...documentCommand(8306,'plan'),body:p}),'22023');
  p.meals[0].alternatives=[{id:id(8307),label:'Referência antiga',dish:{source:'recipe',recipeId:legacy.documentId,revision:2}}];
  await deny(raw(f,{...documentCommand(8308,'plan'),body:p}),'22023');
  await deny(raw(f,documentCommand(8309),id(101)));
  await deny(f.db.query('select app_private.nutrition_review_document_mass($1::jsonb)',[JSON.stringify(recipeBody())]));
  await f.db.exec('reset role');
  const before=(await f.db.query<{n:number}>('select count(*)::int n from app_private.nutrition_document_requests')).rows[0].n;assert.equal(before,3);
  assert.equal((await f.db.query<{n:number}>('select count(*)::int n from public.nutrition_document_versions')).rows[0].n,3);
  await f.asUser(2);
  const withdrawn=await raw(f,operation(8310,oldPub,'withdraw'));assert.equal(withdrawn.revision,3);
  const r=await raw(f,documentCommand(8311));await raw(f,operation(8312,r,'publish'));
  const good=planBody();good.meals[0].primary={source:'recipe',recipeId:r.documentId,revision:2};
  const plan=await raw(f,{...documentCommand(8313,'plan'),body:good});await raw(f,operation(8314,plan,'publish','plan'));
  await f.db.exec('reset role');
  assert.equal((await f.db.query<{n:number}>('select count(*)::int n from nutrition_meals')).rows[0].n,0);
  assert.equal((await f.db.query<{n:number}>('select count(*)::int n from public.nutrition_document_versions')).rows[0].n,8);
  const versions=(await f.db.query<{body:RecipeBody}>('select body from public.nutrition_document_versions where document_id=$1 order by revision',[legacy.documentId])).rows;assert.deepEqual(versions[0].body,versions[2].body);
 }finally{await f.db.close();}
});
test('private assisted and self-revised plans check all new options; replay, feedback and withdrawal preserved',async()=>{
 const f=await personalFixture();try{
  await f.db.exec('reset role;begin;'+await prepared('20261114234627_nutrition_personal_plan_reference.sql')+await prepared('20261115004835_nutrition_personal_plan_changes.sql')+`insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values('${id(10)}',true,1,'${id(1)}');insert into auth.mfa_factors values('${id(4)}','verified','totp');commit;`);
  const aal2=()=>f.asStudent(4,{aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)}]});
  const insert=async(revision:number,body:PlanBody|null,status='available')=>{await f.db.exec('reset role');return f.db.query('insert into app_private.nutrition_personal_plan_versions(organization_id,client_id,personal_user_id,revision,status,body,source_label,reason) values($1,$2,$3,$4,$5,$6::jsonb,$7,$8)',[id(10),id(100),id(4),revision,status,body===null?null:JSON.stringify(body),'Fonte sintética','Revisão sintética']);};
  const bad=planBody();bad.meals[0].alternatives=[{id:id(8401),label:'Opção inválida',dish:{source:'manual',items:badRecipe().items}}];
  await insert(1,planBody());await aal2();
  const c={contractVersion:1,requestId:id(8402),expectedRevision:1,operation:'revise',body:bad,comment:'Alteração sintética'};
  const save=(value:unknown)=>f.db.query<{x:{planRevision:number;replayed:boolean}}>('select aura_student_nutrition_plan_change($1,$2,$3::jsonb) x',[id(10),id(100),JSON.stringify(value)]);
  assert.equal((await save(c)).rows[0].x.planRevision,2);
  await install(f);await aal2();assert.equal((await save(c)).rows[0].x.replayed,true);
  await deny(save({...c,requestId:id(8403),expectedRevision:2}),'22023');
  await deny(insert(3,bad),'22023');
  await aal2();await save({...c,requestId:id(8404),expectedRevision:2,operation:'feedback',body:null});
  await insert(3,null,'withdrawn');await insert(4,planBody());await aal2();
  await save({...c,requestId:id(8405),expectedRevision:4,body:planBody()});
  await f.db.exec('reset role');
  const versions=(await f.db.query<{body:PlanBody|null;revision:number}>('select body,revision::int from app_private.nutrition_personal_plan_versions order by revision')).rows;
  assert.equal(versions.length,5);assert.deepEqual(versions[1].body,bad);assert.equal(versions[2].body,null);
  assert.equal((await f.db.query<{n:number}>('select count(*)::int n from app_private.nutrition_personal_plan_entries')).rows[0].n,3);
  assert.equal((await f.db.query<{n:number}>('select count(*)::int n from nutrition_meals')).rows[0].n,0);
 }finally{await f.db.close();}
});
