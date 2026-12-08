import test from 'node:test';
import assert from 'node:assert/strict';
import {foundationFixture} from './foundation-fixture';
import {pilotPrivateInventory,assessCatalog,assessMarkers} from '../scripts/pilot-private-inventory';
test('read-only pilot inventory refuses partial or contaminated installations and exact marker differences',async()=>{
 const f=await foundationFixture(),plan=await pilotPrivateInventory();try{
  assert.equal(plan.status,'NOT_OBSERVED');assert.equal(plan.target.projectId,'ivwrvaycolqlpsjvdaod');
  assert.equal(Object.keys(plan.expected.canonical).length,19);
  assert.match(plan.catalogSql,/^begin transaction read only;/);assert.match(plan.markerSql,/rollback;\n$/);
  async function inspect(){await f.db.exec('begin transaction read only');try{return (await f.db.query<{inventory:unknown}>(plan.catalogSelect)).rows[0].inventory;}finally{await f.db.exec('rollback');}}
  assert.equal(assessCatalog(await inspect()),'STOP_MISSING_OR_PARTIAL_REGISTRY');
  assert.equal(assessCatalog({}),'STOP_INVALID_INVENTORY');
  // Synthetic registry rows only, not a claim that prepared sources were installed.
  for(const [name,data] of [['aura_private_activation',plan.expected.initial],['aura_private_plan_activation',plan.expected.plan],['aura_private_daily_session_activation',plan.expected.session]] as const){
   await f.db.exec('create table app_private.'+name+'(id boolean primary key,sources jsonb)');
   await f.db.query('insert into app_private.'+name+' values(true,$1::jsonb)',[JSON.stringify(data)]);
  }
  assert.equal(assessCatalog(await inspect()),'COMPARE_MARKERS_ONLY');
  async function markers(){await f.db.exec('begin transaction read only');try{return (await f.db.query<{inventory:unknown}>(plan.markerSelect)).rows[0].inventory;}finally{await f.db.exec('rollback');}}
  assert.equal(await assessMarkers(await markers()),'SOURCE_MARKERS_MATCH_NOT_RELEASE_APPROVAL');
  await f.db.exec("update app_private.aura_private_plan_activation set sources='[]'");
  assert.equal(await assessMarkers(await markers()),'STOP_MARKER_MISMATCH');
  await f.db.exec('create table app_private.nutrition_food_snapshot_v2(id int)');
  assert.equal(assessCatalog(await inspect()),'STOP_REVIEW_OBJECTS_PRESENT');
  await f.db.exec('drop table app_private.nutrition_food_snapshot_v2;create function app_private.nutrition_snapshot_commit_v2() returns int language sql as $$select 1$$');
  assert.equal(assessCatalog(await inspect()),'STOP_REVIEW_OBJECTS_PRESENT');
 }finally{await f.db.close();}
});
