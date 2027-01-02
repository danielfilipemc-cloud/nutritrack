import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {foundationFixture,id} from './foundation-fixture';import {offerSqlBundle} from '../scripts/personal-offers-sources';import {manualDish} from '../scripts/personal-recipes-sources';
const text=async(name:string)=>(await readFile(new URL('../supabase/'+name,import.meta.url),'utf8')).replace(/\r\n/g,'\n');
const correction='review/nutrition-personal-plan-lock-order-v3.sql',added=' perform 1 from public.organizations where id=p_org for key share;\n';
test('the correction only adds the organization lock, before every other lock of a personal plan change',async()=>{
 const original=await text('prepared/20261115004835_nutrition_personal_plan_changes.sql'),fixed=await text(correction),start=fixed.indexOf('create or replace function');
 const body=fixed.slice(start).trim();assert.equal(body.split(added).length,2);
 assert.ok(original.includes(body.replace(added,'').replace('create or replace function','create function')));
 assert.ok(body.indexOf(added)<body.indexOf('pg_advisory_xact_lock'));assert.ok(body.indexOf(added)>body.indexOf('nutrition_self_allowed'));
 assert.ok(!/grant |revoke |create table|insert into public/i.test(fixed));
});
// One in-memory connection cannot overlap two requests: the deadlock itself is exercised by scripts/personal-offers-local.ts.
test('the first 25 sources install in order; the correction keeps owner, rights and behaviour of the student change',async()=>{
 const f=await foundationFixture(),org=id(10),client=id(100),student=id(4);
 try{
  await f.db.exec('create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz,aal text,factor_id uuid);create table auth.mfa_factors(user_id uuid,status text,factor_type text,id uuid default gen_random_uuid());alter table auth.users add column banned_until timestamptz;');
  const bundle=await offerSqlBundle(),rights=async()=>(await f.db.query("select p.proowner::text o,p.prosecdef,p.proconfig::text c,p.proacl::text a from pg_proc p where p.oid='app_private.student_nutrition_plan_change(uuid,uuid,jsonb)'::regprocedure")).rows;
  await f.db.exec('begin;'+bundle.slice(0,24).map(s=>s.sql).join('\n')+'commit;');const before=await rights();
  await f.db.exec('begin;'+bundle[24].sql+'commit;');assert.deepEqual(await rights(),before);
  await f.db.query("insert into auth.mfa_factors(user_id,status,factor_type) values($1,'verified','totp')",[student]);
  await f.db.query("insert into auth.sessions(id,user_id,created_at,aal,factor_id) select $1,user_id,now(),'aal2',id from auth.mfa_factors where user_id=$2",[id(9504),student]);
  await f.db.query('insert into public.client_users(organization_id,client_id,user_id) values($1,$2,$3)',[org,client,student]);
  await f.db.query('insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values($1,true,1,$2)',[org,id(1)]);
  const plan={title:'Synthetic manual plan',notes:null,meals:[{id:id(7110),label:'Synthetic meal',time:null,primary:manualDish(),alternatives:[]}]};
  await f.db.query("insert into app_private.nutrition_personal_plan_versions(organization_id,client_id,personal_user_id,revision,status,body,source_label,reason) values($1,$2,$3,1,'available',$4::jsonb,'Synthetic reference','Synthetic fixture')",[org,client,student,JSON.stringify(plan)]);
  await f.asUser(4);
  await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:student,session_id:id(9504),exp:Math.floor(Date.now()/1000)+900,aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)}]})]);
  const change=(expectedRevision:number,request:number)=>f.db.query<{x:{planRevision:number;replayed:boolean}}>('select aura_student_nutrition_plan_change($1,$2,$3) x',[org,client,JSON.stringify({contractVersion:1,requestId:id(request),expectedRevision,operation:'revise',body:{...plan,title:'Synthetic change'},comment:'Synthetic private edit'})]);
  assert.equal((await change(1,7301)).rows[0].x.planRevision,2);assert.equal((await change(1,7301)).rows[0].x.replayed,true);
  await assert.rejects(change(1,7302),{code:'PT409'});
 }finally{await f.db.close();}
});
