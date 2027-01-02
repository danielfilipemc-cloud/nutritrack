import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {foundationFixture,id} from './foundation-fixture';import {offerSqlBundle} from '../scripts/personal-offers-sources';import {manualDish} from '../scripts/personal-recipes-sources';
const oldGate='if not (p_personal and app_private.participant_daily_allowed(p_org,p_client)) then perform app_private.require_sensitive_session(p_org);end if;';
const newGate='if p_personal and app_private.participant_daily_allowed(p_org,p_client) then perform 1 from public.organizations where id=p_org for key share;else perform app_private.require_sensitive_session(p_org);end if;';
// One in-memory connection cannot overlap two requests: the deadlock itself is exercised by scripts/personal-offers-local.ts.
test('the daily meal correction changes only the gate, keeps owner and rights, refuses a second install and keeps behaviour',async()=>{
 const f=await foundationFixture(),org=id(10),client=id(100),student=id(4);
 try{
  await f.db.exec('create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz,aal text,factor_id uuid);create table auth.mfa_factors(user_id uuid,status text,factor_type text,id uuid default gen_random_uuid());alter table auth.users add column banned_until timestamptz;');
  const bundle=await offerSqlBundle();assert.equal(bundle[25].name,'review/nutrition-daily-meal-lock-order-v1.sql');assert.ok(!/grant |revoke |create table/i.test(bundle[25].sql));
  const read=async()=>(await f.db.query<{s:string;r:string}>("select p.prosrc s,concat_ws('|',p.proowner,p.prosecdef,p.provolatile,p.proconfig,p.proacl) r from pg_proc p where p.oid='app_private.nutrition_meal_save_scoped(uuid,uuid,jsonb,boolean)'::regprocedure")).rows[0];
  await f.db.exec('begin;'+bundle.slice(0,25).map(s=>s.sql).join('\n')+'commit;');const before=await read();
  await f.db.exec('begin;'+bundle[25].sql+'commit;');const after=await read();
  assert.equal(before.s.split(oldGate).length,2);assert.equal(after.s,before.s.replace(oldGate,()=>newGate));assert.equal(after.r,before.r);
  await assert.rejects(f.db.exec(bundle[25].sql),/review required/);assert.deepEqual(await read(),after);
  await f.db.query("insert into auth.mfa_factors(user_id,status,factor_type) values($1,'verified','totp')",[student]);
  await f.db.query("insert into auth.sessions(id,user_id,created_at,aal,factor_id) select $1,user_id,now()-interval '1 day','aal2',id from auth.mfa_factors where user_id=$2",[id(9504),student]);
  await f.db.query('insert into public.client_users(organization_id,client_id,user_id) values($1,$2,$3)',[org,client,student]);
  await f.db.query('insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values($1,true,1,$2)',[org,id(1)]);
  const login=async(age:number)=>{await f.asUser(4);await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:student,session_id:id(9504),exp:Math.floor(Date.now()/1000)+900,aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)-age}]})]);};
  const save=(request:number)=>f.db.query<{x:{revision:number;replayed:boolean}}>('select aura_student_nutrition_meal_save($1,$2,$3) x',[org,client,JSON.stringify({contractVersion:1,requestId:id(request),mealId:null,expectedRevision:0,consumedOn:'2026-01-02',mealKind:'lunch',operation:'save',items:manualDish().items})]);
  // Without the daily choice, an old confirmation is still refused and a recent one accepted.
  await login(80000);await assert.rejects(save(7401));await login(0);assert.equal((await save(7402)).rows[0].x.revision,1);
  await f.db.exec(`reset role;insert into app_private.participant_session_policy values('${org}','${client}','${student}',true,2592000,1,'Synthetic participant choice',now());`);
  await login(80000);assert.equal((await save(7403)).rows[0].x.replayed,false);assert.equal((await save(7403)).rows[0].x.replayed,true);
 }finally{await f.db.close();}
});
