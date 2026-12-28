import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {foundationFixture,id} from './foundation-fixture';import {nutritionAccess} from './nutrition-db-fixture';import {offerSqlBundle,offerSqlSources} from '../scripts/personal-offers-sources';import {manualDish} from '../scripts/personal-recipes-sources';
const org=id(10),client=id(100),staff=id(2),student=id(4),linkedAt='2026-01-01T00:00:00Z';
const source=(n:string)=>readFile(new URL('../supabase/review/nutrition-plan-offer-'+n+'-v1.sql',import.meta.url),'utf8');
test('the brake is separate from every installation and changes no existing object or record',async()=>{
 const [pause,resume]=await Promise.all([source('pause'),source('resume')]),code=(s:string)=>s.replace(/^\s*--.*$/gm,'');
 for(const n of ['pause','resume'])assert.ok(!offerSqlSources.some(([name])=>name.includes('offer-'+n)));
 for(const s of [pause,resume]){assert.ok(!/\b(delete|update|truncate|insert into|alter|grant|drop table|cascade)\b/i.test(code(s)));assert.equal(code(s).match(/^begin;$/gm)?.length,1);assert.equal(code(s).match(/^commit;$/gm)?.length,1);assert.match(s,/set local lock_timeout='5s'/);}
});
test('the brake refuses new offers and acceptances, keeps everything that protects the student, and can be lifted',async()=>{
 const f=await foundationFixture(),[pause,resume]=await Promise.all([source('pause'),source('resume')]);
 try{
  await f.db.exec('create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz,aal text,factor_id uuid);create table auth.mfa_factors(user_id uuid,status text,factor_type text,id uuid default gen_random_uuid());alter table auth.users add column banned_until timestamptz;');
  // Without the delivery there is nothing to pause: it fails whole.
  await assert.rejects(f.db.exec(pause));await f.db.exec('rollback;');
  await f.db.exec('begin;'+(await offerSqlBundle()).map(s=>s.sql).join('\n')+'commit;');await nutritionAccess(f);await f.db.exec('reset role;');
  for(const n of [2,4]){
   await f.db.query("insert into auth.mfa_factors(user_id,status,factor_type) values($1,'verified','totp')",[id(n)]);
   await f.db.query("insert into auth.sessions(id,user_id,created_at,aal,factor_id) select $1,user_id,now()-interval '1 day','aal2',id from auth.mfa_factors where user_id=$2",[id(9500+n),id(n)]);
  }
  await f.db.query('insert into public.client_users(organization_id,client_id,user_id,linked_at) values($1,$2,$3,$4)',[org,client,student,linkedAt]);
  await f.db.query('insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values($1,true,1,$2)',[org,id(1)]);
  const login=async(n:number)=>{await f.asUser(n);await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(n),session_id:id(9500+n),exp:Math.floor(Date.now()/1000)+900,aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)}]})]);};
  const rpc=async(name:string,args:unknown[])=>(await f.db.query<{x:any}>('select '+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') x',args)).rows[0].x;
  let request=18000;const next=()=>id(++request);
  const plan=(title:string)=>({title,notes:null,meals:[{id:id(7110),label:'Refeição',time:null,primary:manualDish(),alternatives:[]}]});
  const document=(operation:string,documentId:string|null,expectedRevision:number,body:unknown=null)=>rpc('aura_nutrition_document_save',[org,client,JSON.stringify({contractVersion:1,requestId:next(),documentId,kind:'plan',expectedRevision,operation,body,reason:documentId?'Synthetic change':null})]);
  const offer=(d:string,revision=2,r=next())=>rpc('aura_nutrition_offer_create_v1',[org,client,staff,student,linkedAt,d,revision,r]);
  const pending=()=>rpc('aura_nutrition_offer_read_v1',[org,client,student]),own=()=>rpc('aura_student_nutrition_plan_read',[org,client]),alert=async()=>(await rpc('aura_student_plan_source_alert_v1',[org,client])).sourceWithdrawn;
  const decide=(o:any,operation:string,expected:number,r=next())=>rpc('aura_nutrition_offer_decide_v1',[org,client,student,o.offerId,r,operation,expected,o.sourceHash]);
  const rows=async()=>{await f.db.exec('reset role;');return (await f.db.query<{x:string}>("select concat_ws('/',(select count(*) from app_private.nutrition_plan_offers_v1),(select count(*) from app_private.nutrition_plan_offer_cancellations_v1),(select count(*) from app_private.nutrition_plan_offer_receipts_v1),(select count(*) from app_private.nutrition_personal_plan_versions)) x")).rows[0].x;};
  const functions=async()=>{await f.db.exec('reset role;');return JSON.stringify((await f.db.query("select p.oid::regprocedure::text n,md5(prosrc) h,proacl::text a from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname in('public','app_private') order by 1")).rows)+JSON.stringify((await f.db.query("select tgrelid::regclass::text t,tgname,tgenabled,pg_get_triggerdef(oid) d from pg_trigger where not tgisinternal order by 1,2")).rows);};
  const replace=async(d:string,from:number,title:string)=>{await document('save',d,from,plan(title));await document('publish',d,from+1);};
  await login(2);const doc=(await document('save',null,0,plan('First'))).documentId as string;await document('publish',doc,1);const sentRequest=next(),sent=await offer(doc,2,sentRequest);
  await login(4);const accepted=await pending(),request1=next(),receipt=await decide(accepted,'accept',0,request1);
  await login(2);await replace(doc,2,'Second');await offer(doc,4);await login(4);const waiting=await pending();
  const installed=await functions(),before=await rows();
  // A failed attempt left open in the same session does not stop the next one.
  await f.db.exec('begin;');await assert.rejects(f.db.exec('select 1/0;'));await f.db.exec(pause);await f.db.exec(pause);
  assert.deepEqual((await f.db.query("select has_function_privilege('authenticated','app_private.nutrition_offer_paused_v1()','execute') a,has_function_privilege('anon','app_private.nutrition_offer_paused_v1()','execute') b")).rows,[{a:false,b:false}]);
  // Refused, and the cancellation of the previous offer that a reissue makes is undone with it.
  await login(2);await assert.rejects(offer(doc,4),{code:'PT503'});await login(4);await assert.rejects(decide(waiting,'accept',1),{code:'PT503'});assert.equal(await rows(),before);
  // Requests already recorded still return their receipt: an unknown answer can be resolved.
  await login(2);assert.deepEqual(await offer(doc,2,sentRequest),{...sent,replayed:true});await login(4);assert.deepEqual(await decide(accepted,'accept',0,request1),{...receipt,replayed:true});
  assert.equal((await own()).body.title,'First');assert.equal((await rpc('aura_student_nutrition_plan_export',[org,client])).versions.length,1);assert.equal((await pending()).offerId,waiting.offerId);
  await f.db.exec('reset role;');await f.db.exec(resume);await f.db.exec(resume);assert.equal(await functions(),installed);
  // Lifted: the offer that waited is accepted.
  await login(4);assert.equal((await decide(waiting,'accept',1)).personalRevision,2);assert.equal((await own()).body.title,'Second');
  // Paused again, the protection of the student keeps working: warning, own withdrawal and cancellation.
  await login(2);const other=await offer(doc,4);await f.db.exec('reset role;');await f.db.exec(pause);
  await login(2);assert.equal((await rpc('aura_nutrition_offer_cancel_v1',[org,client,staff,other.offerId])).cancelled,true);await document('withdraw',doc,4);await login(4);assert.equal(await pending(),null);assert.equal(await alert(),true);
  await decide(waiting,'withdraw',2);assert.equal((await own()).status,'withdrawn');assert.equal(await alert(),false);
  await login(2);await replace(doc,5,'Third');await assert.rejects(offer(doc,7),{code:'PT503'});
  await f.db.exec('reset role;');await f.db.exec(resume);await login(2);await offer(doc,7);await login(4);assert.equal((await decide(await pending(),'accept',3)).personalRevision,4);
 }finally{await f.db.close();}
});
