import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {foundationFixture,id} from './foundation-fixture';
type Snapshot={sha256:string;canonicalJson:string};
const script=fileURLToPath(new URL('../labs/food-catalog/versioned-plan-storage.fixture.mjs',import.meta.url));
test('actual V2 engine snapshots round-trip in private storage, scoped option links and denial',async()=>{
 const f=await foundationFixture();try{
  for(const name of ['nutrition-versioned-snapshots-v2.sql','nutrition-versioned-plan-diary-v2.sql'])await f.db.exec(await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8'));
  const v=JSON.parse(execFileSync(process.execPath,[script],{encoding:'utf8'})) as Record<'food'|'recipe'|'plan'|'entry',Snapshot>;
  const org=id(10),client=id(100),user=id(4),recipe=id(9000),plan=id(9100),entry=id(9400);
  await f.db.query('insert into public.client_users(organization_id,client_id,user_id) values($1,$2,$3)',[org,client,user]);
  await f.db.query('insert into app_private.nutrition_food_snapshot_v2 values($1,$2)',[v.food.sha256,v.food.canonicalJson]);
  await f.db.query('insert into app_private.nutrition_recipe_snapshot_v2 values($1,$2,$3,1,null,null,$4,$5)',[org,client,recipe,v.recipe.sha256,v.recipe.canonicalJson]);
  const insertPlan=(s:Snapshot)=>f.db.query('insert into app_private.nutrition_plan_snapshot_v2 values($1,$2,$3,1,null,null,$4,$5)',[org,client,plan,s.sha256,s.canonicalJson]);
  function altered(s:Snapshot,change:(p:{input:{meals:{primary:{recipe:{snapshotSha:string}}}[];mealId:string;userId:string}})=>void):Snapshot{const p=JSON.parse(s.canonicalJson);change(p);const canonicalJson=JSON.stringify(p);return {canonicalJson,sha256:createHash('sha256').update(canonicalJson).digest('hex')};}
  await assert.rejects(insertPlan(altered(v.plan,p=>{p.input.meals[0].primary.recipe.snapshotSha='f'.repeat(64);})));
  await insertPlan(v.plan);
  assert.equal((await f.db.query<{n:number}>('select count(*)::int n from app_private.nutrition_plan_consumption_snapshot_v2')).rows[0].n,0);
  assert.equal((await f.db.query<{n:number}>('select count(*)::int n from app_private.nutrition_plan_option_snapshot_v2')).rows[0].n,2);
  const insertEntry=(s:Snapshot,person=user,meal=id(9200),option=id(9202))=>f.db.query('insert into app_private.nutrition_plan_consumption_snapshot_v2 values($1,$2,$3,$4,1,null,null,$5,$6,$7,$8,$9,$10,1,$11)',[org,client,person,entry,s.sha256,s.canonicalJson,v.plan.sha256,meal,option,recipe,v.recipe.sha256]);
  await assert.rejects(insertEntry(altered(v.entry,p=>{p.input.mealId=id(999);}),user,id(999)));
  await assert.rejects(insertEntry(altered(v.entry,p=>{p.input.userId=id(8);}),id(8)));
  await insertEntry(v.entry);await assert.rejects(insertEntry(v.entry));
  const loaded:Record<string,Snapshot>={};
  for(const [key,table] of [['food','nutrition_food_snapshot_v2'],['recipe','nutrition_recipe_snapshot_v2'],['plan','nutrition_plan_snapshot_v2'],['entry','nutrition_plan_consumption_snapshot_v2']]){
   const rows=(await f.db.query<Snapshot>('select snapshot_sha as sha256,canonical_json as "canonicalJson" from app_private.'+table)).rows;
   assert.equal(rows.length,1);loaded[key]=rows[0];assert.deepEqual(loaded[key],v[key as keyof typeof v]);
  }
  assert.deepEqual(JSON.parse(execFileSync(process.execPath,[script,'verify'],{encoding:'utf8',input:JSON.stringify(loaded)})),{protein:2,weight:null});
  await assert.rejects(f.db.query('update app_private.nutrition_plan_snapshot_v2 set canonical_json=canonical_json'));
  await assert.rejects(f.db.query('delete from app_private.nutrition_plan_consumption_snapshot_v2'));
  for(const n of [1,2,4,8]){await f.asUser(n);for(const table of ['nutrition_plan_snapshot_v2','nutrition_plan_option_snapshot_v2','nutrition_plan_consumption_snapshot_v2'])await assert.rejects(f.db.query('select * from app_private.'+table));}
  await f.db.exec('reset role;set role anon');await assert.rejects(f.db.query('select * from app_private.nutrition_plan_snapshot_v2'));
 }finally{await f.db.close();}
});
