import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {personalFixture} from './nutrition-personal-fixture';
import {privateDailySessionActivation} from '../scripts/private-daily-session-activation';
import {securitySelect,securitySql,assessSecurity} from '../scripts/pilot-private-security';
import {definitionSelect,definitionSql,assessDefinitions} from '../scripts/pilot-private-definitions';
test('private pilot catalog checks actual RLS, direct column grants, wrappers and unexpected RPC signatures',async()=>{
 const f=await personalFixture(),plan=await privateDailySessionActivation();try{
  await f.db.exec('reset role');
  for(const n of ['20261113225825_nutrition_personal_targets.sql','20261114003207_nutrition_personal_export.sql','20261114234627_nutrition_personal_plan_reference.sql','20261115004835_nutrition_personal_plan_changes.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/prepared/'+n,import.meta.url),'utf8')+'commit;');
  for(const [name,data] of [['aura_private_activation',plan.manifest.previousSources],['aura_private_plan_activation',plan.manifest.previousPlanSources]] as const){
   await f.db.exec('create table app_private.'+name+'(id boolean primary key,sources jsonb);alter table app_private.'+name+' enable row level security;revoke all on app_private.'+name+' from public,anon,authenticated;');
   await f.db.query('insert into app_private.'+name+' values(true,$1::jsonb)',[JSON.stringify(data)]);
  }
  await f.db.exec(plan.sql);
  async function inspect(){await f.db.exec('begin transaction read only');try{return assessSecurity((await f.db.query<{inventory:unknown}>(securitySelect)).rows[0].inventory);}finally{await f.db.exec('rollback');}}
  assert.match(securitySql,/^begin transaction read only;/);assert.match(securitySql,/rollback;\n$/);
  assert.deepEqual(await inspect(),{status:'CATALOG_CHECKS_MATCH_NOT_RELEASE_APPROVAL',failures:[]});
  assert.equal(assessSecurity({}).status,'STOP_INVALID_SECURITY_INVENTORY');
  async function definitions(){await f.db.exec('begin transaction read only;set local search_path=pg_catalog');try{return (await f.db.query<{inventory:unknown}>(definitionSelect)).rows[0].inventory;}finally{await f.db.exec('rollback');}}
  const baseline=await definitions();assert.match(definitionSql,/^begin transaction read only;/);assert.equal(assessDefinitions(baseline,await definitions()).status,'DEFINITIONS_MATCH_NOT_RELEASE_APPROVAL');
  assert.equal(assessDefinitions(baseline,{}).status,'STOP_INVALID_DEFINITION_INVENTORY');
  // Alter only a policy predicate, not its existence or grants. The earlier narrow check still passes.
  const policy=(await f.db.query<{name:string}>("select polname name from pg_policy where polrelid='public.nutrition_meals'::regclass and polcmd in ('r','*') limit 1")).rows[0].name;
  await f.db.exec('begin;alter policy '+ '"'+policy.replaceAll('"','""')+'"' +' on public.nutrition_meals using (true)');
  try{await f.db.exec('set local search_path=pg_catalog');const actual=(await f.db.query<{inventory:unknown}>(definitionSelect)).rows[0].inventory;
   assert.deepEqual(assessDefinitions(baseline,actual).changed,['policy:public.nutrition_meals:'+policy]);assert.equal(assessSecurity((await f.db.query<{inventory:unknown}>(securitySelect)).rows[0].inventory).status,'CATALOG_CHECKS_MATCH_NOT_RELEASE_APPROVAL');
  }finally{await f.db.exec('rollback');}
  // Same name, signature and grants; changed implementation is detectable.
  await f.db.exec('begin;alter function public.aura_student_nutrition_context(uuid,uuid) security definer;set local search_path=pg_catalog');
  try{const actual=(await f.db.query<{inventory:unknown}>(definitionSelect)).rows[0].inventory;assert.equal(assessDefinitions(baseline,actual).status,'STOP_DEFINITION_DRIFT');}finally{await f.db.exec('rollback');}
  await f.db.exec('alter table public.nutrition_meals disable row level security');
  assert.deepEqual((await inspect()).failures,['public.nutrition_meals']);
  await f.db.exec('alter table public.nutrition_meals enable row level security;grant update (current_revision) on public.nutrition_meals to authenticated');
  assert.deepEqual((await inspect()).failures,['public.nutrition_meals']);
  await f.db.exec('revoke update (current_revision) on public.nutrition_meals from authenticated;grant execute on function public.aura_student_nutrition_context(uuid,uuid) to anon');
  assert.deepEqual((await inspect()).failures,['public.aura_student_nutrition_context(uuid,uuid)']);
  await f.db.exec('revoke execute on function public.aura_student_nutrition_context(uuid,uuid) from anon;alter function public.aura_student_nutrition_context(uuid,uuid) security definer');
  assert.deepEqual((await inspect()).failures,['public.aura_student_nutrition_context(uuid,uuid)']);
  await f.db.exec('alter function public.aura_student_nutrition_context(uuid,uuid) security invoker;create function public.aura_student_nutrition_context(uuid) returns boolean language sql as $$select true$$');
  assert.deepEqual((await inspect()).failures,['unexpected public student nutrition RPC signatures']);
 }finally{await f.db.close();}
});
