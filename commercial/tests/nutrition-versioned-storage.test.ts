import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {foundationFixture,id} from './foundation-fixture';
// JS fixtures execute in the native Node runner. TS does not depend on inferred JS declarations.
test('private V2 storage enforces exact source references, immutable revisions and no client access',async()=>{
 const f=await foundationFixture();try{
  await f.db.exec(await readFile(new URL('../supabase/review/nutrition-versioned-snapshots-v2.sql',import.meta.url),'utf8'));
  const sha=(payload:string)=>f.db.query<{sha:string}>(`select encode(sha256(convert_to($1,'UTF8')),'hex') sha`,[payload]).then(r=>r.rows[0].sha);
  const food=JSON.stringify({kind:'food-snapshot',schemaVersion:2,food:{synthetic:true}}),a=await sha(food);
  const insertFood=(digest:string,body:string)=>f.db.query('insert into app_private.nutrition_food_snapshot_v2 values($1,$2)',[digest,body]);
  await insertFood(a,food);await assert.rejects(insertFood('f'.repeat(64),food));
  const recipe=id(9000),org=id(10),client=id(100);
  const payload=(revision:number,parentSha:string|null,ref=a,pupil=client)=>JSON.stringify({kind:'recipe-snapshot',schemaVersion:2,input:{organizationId:org,clientId:pupil,recipeId:recipe,revision,parentSha,ingredients:[{foodSnapshotSha:ref}]},foodSnapshotShas:[ref]});
  async function insert(revision:number,parentSha:string|null,ref=a,pupil=client,override?:string){
   const body=override??payload(revision,parentSha,ref,pupil),digest=await sha(body);
   await f.db.query('insert into app_private.nutrition_recipe_snapshot_v2 values($1,$2,$3,$4,$5,$6,$7,$8)',[org,pupil,recipe,revision,revision===1?null:revision-1,parentSha,digest,body]);return digest;
  }
  const r1=await insert(1,null);await assert.rejects(insert(2,r1,'f'.repeat(64)));await assert.rejects(insert(2,r1,a,id(101)));
  const bad=JSON.stringify({...JSON.parse(payload(2,r1)),foodSnapshotShas:['f'.repeat(64)]});await assert.rejects(insert(2,r1,a,client,bad));
  const r2=await insert(2,r1);assert.notEqual(r2,r1);await assert.rejects(insert(2,r1));
  assert.equal((await f.db.query<{n:number}>('select count(*)::int n from app_private.nutrition_recipe_snapshot_v2')).rows[0].n,2);
  assert.equal((await f.db.query<{n:number}>('select count(*)::int n from app_private.nutrition_recipe_food_snapshot_v2')).rows[0].n,2);
  await assert.rejects(f.db.query('update app_private.nutrition_food_snapshot_v2 set canonical_json=canonical_json'));
  await assert.rejects(f.db.query('delete from app_private.nutrition_recipe_snapshot_v2 where revision=2'));
  for(const user of [1,2,4,5]){await f.asUser(user);for(const table of ['nutrition_food_snapshot_v2','nutrition_recipe_snapshot_v2','nutrition_recipe_food_snapshot_v2'])await assert.rejects(f.db.query('select * from app_private.'+table));await assert.rejects(insertFood(a,food));}
  await f.db.exec('reset role;set role anon');await assert.rejects(f.db.query('select * from app_private.nutrition_recipe_snapshot_v2'));await f.db.exec('reset role');
 }finally{await f.db.close();}
});
