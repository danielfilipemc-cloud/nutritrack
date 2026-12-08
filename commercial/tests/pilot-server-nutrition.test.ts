import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {foundationFixture,id} from './foundation-fixture';
import {nutritionAccess,deny} from './nutrition-db-fixture';
import {personalFixture,personalCommand} from './nutrition-personal-fixture';
import type {NutritionCommandV1} from '../lib/nutrition-command';
const sqlFile=new URL('../supabase/review/nutrition-new-meal-mass.sql',import.meta.url);
type Fixture=Awaited<ReturnType<typeof foundationFixture>>;
type Receipt={mealId:string;revision:number;replayed:boolean};
const org=id(10),client=id(100);
const command=(request:number,protein:number|null,carbs:number|null,fat:number|null):NutritionCommandV1=>{
 const value=personalCommand(request);
 value.items[0].composition.nutrients={calories:null,protein,carbs,fat};
 return value;
};
async function install(f:Fixture){
 await f.db.exec('reset role;begin;'+await readFile(sqlFile,'utf8')+'commit;');
}
async function save(f:Fixture,personal:boolean,c:NutritionCommandV1,pupil=client){
 const rpc=personal?'aura_student_nutrition_meal_save':'aura_nutrition_meal_save';
 return (await f.db.query<{x:Receipt}>(`select ${rpc}($1,$2,$3::jsonb) x`,[org,pupil,JSON.stringify(c)])).rows[0].x;
}
async function counts(f:Fixture){
 await f.db.exec('reset role');
 return (await f.db.query(`select
  (select count(*)::int from nutrition_meals) meals,
  (select count(*)::int from nutrition_meal_versions) versions,
  (select count(*)::int from nutrition_meal_items) items,
  (select count(*)::int from app_private.nutrition_requests) receipts,
  (select count(*)::int from app_private.nutrition_events) events`)).rows[0];
}
for(const personal of [false,true])test(`${personal?'own-account':'professional'} meal guard preserves legacy replay, void and atomicity while rejecting new impossible items`,async()=>{
 const f=personal?await personalFixture():await foundationFixture();
 const authenticate=async()=>{if(personal){await (f as Awaited<ReturnType<typeof personalFixture>>).asStudent();}else await f.asUser(2);};
 try{
  if(!personal)await nutritionAccess(f);
  const old=command(8200,80,80,80);
  const first=await save(f,personal,old);
  await install(f);await authenticate();
  assert.deepEqual(await save(f,personal,old),{...first,replayed:true});
  await deny(save(f,personal,{...old,mealKind:'dinner'}),'PT409');
  const before=await counts(f);await authenticate();
  await deny(save(f,personal,command(8201,80,80,80)),'22023');
  await deny(save(f,personal,command(8202,60,null,60)),'22023');
  await deny(save(f,personal,command(8203,33.501,34,34)),'22023');
  const mixed=command(8204,10,20,0);mixed.items.push(command(8205,80,80,80).items[0]);
  await deny(save(f,personal,mixed),'22023');
  await deny(save(f,personal,{...command(8206,80,80,80),mealId:first.mealId,expectedRevision:1}),'22023');
  assert.deepEqual(await counts(f),before);await authenticate();
  const voided=await save(f,personal,{...old,requestId:id(8207),mealId:first.mealId,expectedRevision:1,operation:'void',items:[]});
  assert.equal(voided.revision,2);
  const a=await save(f,personal,command(8208,33.5,34,34));assert.equal(a.revision,1);
  const b=await save(f,personal,command(8209,10,null,0));assert.equal(b.revision,1);
  await deny(save(f,personal,command(8210,10,20,0),id(101)));
  await deny(f.db.query('select app_private.nutrition_new_meal_items_plausible($1::jsonb)',[JSON.stringify(old.items)]));
  await f.db.exec('reset role');
  const stored=(await f.db.query<{revision:number;composition:{nutrients:{protein:number}}}>('select revision::int,composition from nutrition_meal_items where meal_id=$1 order by revision',[first.mealId])).rows;
  assert.equal(stored.length,2);assert.equal(stored[0].composition.nutrients.protein,80);assert.deepEqual(stored[0].composition,stored[1].composition);
  const after=await counts(f);assert.deepEqual(after,{meals:3,versions:4,items:4,receipts:4,events:4});
 }finally{await f.db.close();}
});
test('guard installation refuses an unexpected core and rolls back its helper',async()=>{
 const f=await foundationFixture();try{
  await f.db.exec('reset role;alter function app_private.nutrition_meal_save(uuid,uuid,jsonb) rename to nutrition_meal_save_unreviewed;');
  await assert.rejects(install(f),/Expected meal write core missing/);
  await f.db.exec('rollback;');
  const result=await f.db.query<{present:boolean}>(`select to_regprocedure('app_private.nutrition_new_meal_items_plausible(jsonb)') is not null present`);
  assert.equal(result.rows[0].present,false);
 }finally{await f.db.close();}
});
