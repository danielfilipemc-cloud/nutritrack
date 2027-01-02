import test from 'node:test';import assert from 'node:assert/strict';
import {foundationFixture,id} from './foundation-fixture';import {nutritionAccess} from './nutrition-db-fixture';import {offerSqlBundle} from '../scripts/personal-offers-sources';import {manualDish} from '../scripts/personal-recipes-sources';
import {planDeliveryBytes,planDeliveryLimit} from '../lib/nutrition-plan-handoff';
const org=id(10),client=id(100),staff=id(2),student=id(4),linkedAt='2026-01-01T00:00:00Z',accepted='app_private.nutrition_offer_accepted_v1(uuid,uuid,uuid)';
async function ready(){
 const f=await foundationFixture();
 await f.db.exec('create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz,aal text,factor_id uuid);create table auth.mfa_factors(user_id uuid,status text,factor_type text,id uuid default gen_random_uuid());alter table auth.users add column banned_until timestamptz;');
 const bundle=await offerSqlBundle();await f.db.exec('begin;'+bundle.slice(0,27).map(s=>s.sql).join('\n')+'commit;');
 return {f,file:bundle[27]};
}
test('the withdrawal correction changes one condition, adds one closed read and refuses an unexpected installation',async()=>{
 const {f,file}=await ready();
 try{
  assert.equal(file.name,'review/nutrition-plan-source-alert-v1.sql');assert.ok(!/create table|insert into|alter table|drop /i.test(file.sql));
  const read=async()=>(await f.db.query<{source:string;rights:string}>("select prosrc source,concat_ws('|',proowner,prosecdef,provolatile,proacl,proconfig) rights from pg_proc where oid=$1::regprocedure",[accepted])).rows[0],before=await read();
  await f.db.exec('begin;'+file.sql+'commit;');const after=await read();assert.equal(after.rights,before.rights);
  assert.equal(after.source,before.source.replace("case when h.published_revision is null then 'withdrawn'","case when app_private.nutrition_publication_withdrawn_v1(o.document_id,o.document_revision) then 'withdrawn'"));assert.notEqual(after.source,before.source);
  await assert.rejects(f.db.exec(file.sql),/review required/);assert.deepEqual(await read(),after);
  const rights=(await f.db.query<{n:string;anon:boolean;auth:boolean;fixed:boolean}>("select p.proname n,has_function_privilege('anon',p.oid,'execute') anon,has_function_privilege('authenticated',p.oid,'execute') auth,p.proconfig is not null fixed from pg_proc p where p.proname in ('nutrition_publication_withdrawn_v1','student_plan_source_alert_v1','aura_student_plan_source_alert_v1') order by 1")).rows;
  assert.deepEqual(rights,[{n:'aura_student_plan_source_alert_v1',anon:false,auth:true,fixed:true},{n:'nutrition_publication_withdrawn_v1',anon:false,auth:false,fixed:true},{n:'student_plan_source_alert_v1',anon:false,auth:true,fixed:true}]);
 }finally{await f.db.close();}
});
test('a safety withdrawal outlives the correction, reaches the daily session and ends only with a new acceptance',async()=>{
 const {f,file}=await ready();
 try{
  await f.db.exec('begin;'+file.sql+'commit;');await nutritionAccess(f);await f.db.exec('reset role;');
  for(const n of [2,4,8]){
   await f.db.query("insert into auth.mfa_factors(user_id,status,factor_type) values($1,'verified','totp')",[id(n)]);
   await f.db.query("insert into auth.sessions(id,user_id,created_at,aal,factor_id) select $1,user_id,now()-interval '1 day','aal2',id from auth.mfa_factors where user_id=$2",[id(9500+n),id(n)]);
  }
  await f.db.query('insert into public.client_users(organization_id,client_id,user_id,linked_at) values($1,$2,$3,$5),($1,$4,$6,$5)',[org,client,student,id(101),linkedAt,id(8)]);
  await f.db.query('insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values($1,true,1,$2)',[org,id(1)]);
  const login=async(n:number,age=0)=>{await f.asUser(n);await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(n),session_id:id(9500+n),exp:Math.floor(Date.now()/1000)+900,aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)-age}]})]);};
  const rpc=async(name:string,args:unknown[])=>(await f.db.query<{x:any}>('select '+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') x',args)).rows[0].x;
  let request=17000;const next=()=>id(++request);
  const plan=(title:string,notes='Synthetic notes')=>({title,notes,meals:[{id:id(7110),label:'Refeição ção',time:null,primary:manualDish(),alternatives:[]}]});
  const document=(operation:string,documentId:string|null,expectedRevision:number,body:unknown=null)=>rpc('aura_nutrition_document_save',[org,client,JSON.stringify({contractVersion:1,requestId:next(),documentId,kind:'plan',expectedRevision,operation,body,reason:documentId?'Synthetic change':null})]);
  const offer=(documentId:string,revision:number)=>rpc('aura_nutrition_offer_create_v1',[org,client,staff,student,linkedAt,documentId,revision,next()]);
  const alert=async()=>{const v=await rpc('aura_student_plan_source_alert_v1',[org,client]);assert.deepEqual(v.scope,{organizationId:org,clientId:client,userId:student});return v.sourceWithdrawn;};
  const state=async()=>(await rpc('aura_nutrition_offer_accepted_v1',[org,client,student])).sourceState;
  const decide=async(expected:number,op='accept')=>{const o=op==='accept'?await rpc('aura_nutrition_offer_read_v1',[org,client,student]):await rpc('aura_nutrition_offer_accepted_v1',[org,client,student]);return rpc('aura_nutrition_offer_decide_v1',[org,client,student,o.offerId,next(),op,expected,o.sourceHash]);};
  const change=(expectedRevision:number,title:string)=>rpc('aura_student_nutrition_plan_change',[org,client,JSON.stringify({contractVersion:1,requestId:next(),expectedRevision,operation:'revise',body:plan(title),comment:'Synthetic private edit'})]);
  await login(4);assert.equal(await alert(),false);
  await login(2);const doc=(await document('save',null,0,plan('First'))).documentId;await document('publish',doc,1);await offer(doc,2);
  await login(4);await decide(0);assert.equal(await state(),'available');assert.equal(await alert(),false);
  // Ordinary replacement, without a withdrawal, stays the weaker state.
  await login(2);await document('save',doc,2,plan('Second'));await document('publish',doc,3);await login(4);assert.equal(await state(),'superseded');assert.equal(await alert(),false);
  await login(2);await document('withdraw',doc,4);await login(4);assert.equal(await state(),'withdrawn');assert.equal(await alert(),true);
  // The correction is published and even offered: the copy in use is still the withdrawn one.
  await login(2);await document('save',doc,5,plan('Corrected'));await login(4);assert.equal(await state(),'withdrawn');
  await login(2);await document('publish',doc,6);await login(4);assert.equal(await state(),'withdrawn');assert.equal(await alert(),true);
  await login(2);await offer(doc,7);await login(4);assert.equal(await alert(),true);
  // An own adjustment does not make the withdrawn plan safe.
  await change(1,'Own adjustment');assert.equal(await state(),'withdrawn');assert.equal(await alert(),true);
  await decide(2);assert.equal(await state(),'available');assert.equal(await alert(),false);
  await login(2);await document('withdraw',doc,7);await login(4);assert.equal(await alert(),true);
  // Same reach as the plan: refused without a recent factor, allowed under the daily session the student chose.
  await login(4,80000);await assert.rejects(alert(),{code:'42501'});await assert.rejects(rpc('aura_student_nutrition_plan_read',[org,client]),{code:'42501'});
  await f.db.exec(`reset role;insert into app_private.participant_session_policy values('${org}','${client}','${student}',true,2592000,1,'Synthetic participant choice',now());`);
  await login(4,80000);assert.equal((await rpc('aura_student_nutrition_plan_read',[org,client])).status,'available');assert.equal(await alert(),true);await assert.rejects(state(),{code:'PT403'});
  for(const n of [2,8]){await login(n);await assert.rejects(alert(),{code:'42501'});}
  await f.db.exec('reset role;set role anon;');await assert.rejects(rpc('aura_student_plan_source_alert_v1',[org,client]),{code:'42501'});
  // A copy the student already withdrew is no longer in use.
  await f.db.exec('reset role;');await login(4);await decide(3,'withdraw');assert.equal(await state(),'withdrawn');assert.equal(await alert(),false);
 }finally{await f.db.close();}
});
test('the size announced to the professional is the size the database refuses',async()=>{
 const {f}=await ready();
 try{
  const big=(n:number)=>({title:'Plano ção "grande"',notes:'Linha 1\nLinha 2 \u20ac',meals:[{id:id(7110),label:'Refeição',time:'09:00',primary:manualDish(12.5),alternatives:Array.from({length:n},(_,i)=>({id:id(7200+i),label:'Opção '+i,dish:manualDish(i+1)}))}]});
  for(const n of [0,3,40])assert.equal((await f.db.query<{n:number}>('select octet_length($1::jsonb::text) n',[JSON.stringify(big(n))])).rows[0].n,planDeliveryBytes(big(n)));
  assert.equal(planDeliveryLimit,65536);assert.ok((await offerSqlBundle()).some(s=>s.sql.includes('octet_length(p::text)>65536')));
 }finally{await f.db.close();}
});
