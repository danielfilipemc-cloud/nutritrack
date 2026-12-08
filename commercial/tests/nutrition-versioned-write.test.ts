import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {foundationFixture,id} from './foundation-fixture';
type Snapshot={sha256:string;canonicalJson:string};
type Receipt={requestId:string;snapshotSha:string;revision:number;replayed:boolean};
const script=fileURLToPath(new URL('../labs/food-catalog/versioned-write.fixture.mjs',import.meta.url));
test('private V2 transaction: exact retries, conflicts, rollback, revisions and no implicit consumption',async()=>{
 const f=await foundationFixture();try{
  for(const name of ['nutrition-versioned-snapshots-v2.sql','nutrition-versioned-plan-diary-v2.sql','nutrition-versioned-write-v2.sql'])await f.db.exec(await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8'));
  const v=JSON.parse(execFileSync(process.execPath,[script],{encoding:'utf8'})) as Record<'food'|'recipe'|'plan'|'plan2'|'rival'|'entry'|'entry2',Snapshot>;
  const org=id(10),client=id(100),user=id(4);
  await f.db.query('insert into public.client_users(organization_id,client_id,user_id) values($1,$2,$3)',[org,client,user]);
  const write=async(n:number,s:Snapshot,expected=0,person:string|null=null,pupil=client)=> (await f.db.query<{x:Receipt}>('select app_private.nutrition_snapshot_commit_v2($1,$2,$3,$4,$5,$6,$7) x',[id(n),org,pupil,person,expected,s.sha256,s.canonicalJson])).rows[0].x;
  const count=async(table:string)=>(await f.db.query<{n:number}>('select count(*)::int n from app_private.'+table)).rows[0].n;
  const code=(c:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===c;
  await f.db.query('insert into app_private.nutrition_food_snapshot_v2 values($1,$2)',[v.food.sha256,v.food.canonicalJson]);
  // Recipe does not exist: plan FK fails and request remains reusable.
  await assert.rejects(write(9600,v.plan),code('23503'));
  assert.equal(await count('nutrition_snapshot_receipt_v2'),0);
  assert.equal(await count('nutrition_plan_snapshot_v2'),0);
  assert.equal(await count('nutrition_plan_option_snapshot_v2'),0);
  assert.equal((await write(9601,v.recipe)).replayed,false);
  const a=await write(9600,v.plan);assert.equal(a.revision,1);assert.equal(a.replayed,false);
  assert.deepEqual(await write(9600,v.plan),{...a,replayed:true});
  await assert.rejects(write(9600,v.recipe),code('PT409'));
  await assert.rejects(write(9602,v.plan),code('PT409'));
  await assert.rejects(write(9603,v.plan,0,null,id(101)),code('22023'));
  assert.equal((await write(9604,v.plan2,1)).revision,2);
  await assert.rejects(write(9605,v.rival,1),code('PT409'));
  assert.deepEqual(await write(9600,v.plan),{...a,replayed:true});
  assert.equal(await count('nutrition_plan_consumption_snapshot_v2'),0);
  await assert.rejects(write(9606,v.entry),code('22023'));
  const e=await write(9607,v.entry,0,user);assert.equal(e.revision,1);
  assert.deepEqual(await write(9607,v.entry,0,user),{...e,replayed:true});
  assert.equal((await write(9608,v.entry2,1,user)).revision,2);
  assert.equal(await count('nutrition_plan_consumption_snapshot_v2'),2);
  assert.equal(await count('nutrition_plan_snapshot_v2'),2);
  assert.equal(await count('nutrition_snapshot_receipt_v2'),5);
  await assert.rejects(f.db.query('update app_private.nutrition_snapshot_receipt_v2 set snapshot_sha=snapshot_sha'),code('55000'));
  for(const n of [1,2,4,8]){await f.asUser(n);await assert.rejects(write(9607,v.entry,0,user),code('42501'));await assert.rejects(f.db.query('select * from app_private.nutrition_snapshot_receipt_v2'),code('42501'));}
  await f.db.exec('reset role');await f.db.query('update public.client_users set revoked_at=now() where user_id=$1',[user]);
  await assert.rejects(write(9607,v.entry,0,user),code('42501'));
  assert.equal(await count('nutrition_snapshot_receipt_v2'),5);
 }finally{await f.db.close();}
});
