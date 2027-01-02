import test from 'node:test';import assert from 'node:assert/strict';
import {foundationFixture,id} from './foundation-fixture';import {offerSqlBundle} from '../scripts/personal-offers-sources';
const oldGate='if not app_private.participant_daily_allowed(p_org,p_client) then perform app_private.require_sensitive_session(p_org);end if;';
const newGate='if app_private.participant_daily_allowed(p_org,p_client) then perform 1 from public.organizations where id=p_org for key share;else perform app_private.require_sensitive_session(p_org);end if;';
const names=['nutrition_meal_save_scoped','student_nutrition_plan_change','student_nutrition_targets_save'];
// One in-memory connection cannot overlap two requests: the crossings and the real wait are exercised by scripts/personal-offers-local.ts.
test('the daily reference correction changes only its gate and three wait limits, refuses a second install and keeps behaviour',async()=>{
 const f=await foundationFixture(),org=id(10),client=id(100),student=id(4);
 try{
  await f.db.exec('create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz,aal text,factor_id uuid);create table auth.mfa_factors(user_id uuid,status text,factor_type text,id uuid default gen_random_uuid());alter table auth.users add column banned_until timestamptz;');
  const bundle=await offerSqlBundle();assert.equal(bundle[26].name,'review/nutrition-daily-targets-lock-order-v1.sql');assert.ok(!/grant |revoke |create table/i.test(bundle[26].sql));
  const read=async()=>(await f.db.query<{name:string;source:string;rights:string;config:string[]}>("select p.proname name,p.prosrc source,concat_ws('|',p.proowner,p.prosecdef,p.provolatile,p.proacl) rights,p.proconfig config from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private' and p.proname=any($1) order by 1",[names])).rows;
  await f.db.exec('begin;'+bundle.slice(0,26).map(s=>s.sql).join('\n')+'commit;');const before=await read();assert.deepEqual(before.map(x=>x.name),names);
  // Without the earlier meal correction the file refuses and nothing changes.
  await f.db.exec('begin;');await f.db.exec("do $x$begin execute replace(pg_get_functiondef('app_private.nutrition_meal_save_scoped(uuid,uuid,jsonb,boolean)'::regprocedure),'for key share;else','for share;else');end;$x$;");await assert.rejects(f.db.exec(bundle[26].sql),/Earlier lock order corrections missing/);await f.db.exec('rollback;');assert.deepEqual(await read(),before);
  await f.db.exec('begin;'+bundle[26].sql+'commit;');const after=await read();
  assert.equal(before[2].source.split(oldGate).length,2);
  assert.deepEqual(after,before.map((x,i)=>({...x,source:i===2?x.source.replace(oldGate,()=>newGate):x.source,config:[...x.config,'lock_timeout=5s']})));
  await assert.rejects(f.db.exec(bundle[26].sql),/review required/);assert.deepEqual(await read(),after);
  await f.db.query("insert into auth.mfa_factors(user_id,status,factor_type) values($1,'verified','totp')",[student]);
  await f.db.query("insert into auth.sessions(id,user_id,created_at,aal,factor_id) select $1,user_id,now()-interval '1 day','aal2',id from auth.mfa_factors where user_id=$2",[id(9504),student]);
  await f.db.query('insert into public.client_users(organization_id,client_id,user_id) values($1,$2,$3)',[org,client,student]);
  await f.db.query('insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values($1,true,1,$2)',[org,id(1)]);
  const login=async(age:number)=>{await f.asUser(4);await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:student,session_id:id(9504),exp:Math.floor(Date.now()/1000)+900,aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)-age}]})]);};
  const save=async(request:number,targetDate:string)=>(await f.db.query<{x:{revision:number;replayed:boolean}}>('select aura_student_nutrition_targets_save($1,$2,$3) x',[org,client,JSON.stringify({contractVersion:1,requestId:id(request),expectedRevision:0,targetDate,targets:{contractVersion:1,source:'manual',nutrients:{calories:2000,protein:100,carbs:null,fat:null}},reason:'Synthetic reference'})])).rows[0].x;
  // Without the daily choice, an old confirmation is still refused and a recent one accepted.
  await login(80000);await assert.rejects(save(7501,'2026-01-02'));await login(0);assert.equal((await save(7502,'2026-01-02')).revision,1);
  await f.db.exec(`reset role;insert into app_private.participant_session_policy values('${org}','${client}','${student}',true,2592000,1,'Synthetic participant choice',now());`);
  await login(80000);assert.equal((await save(7503,'2026-01-03')).replayed,false);assert.equal((await save(7503,'2026-01-03')).replayed,true);
  await f.db.exec(`reset role;update public.clients set archived_at=now() where id='${client}';`);await login(80000);await assert.rejects(save(7504,'2026-01-04'),(e:{code?:string})=>e.code==='42501');
 }finally{await f.db.close();}
});
