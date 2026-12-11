import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {personalFixture,personalCommand} from './nutrition-personal-fixture';import {id} from './foundation-fixture';import {deny} from './nutrition-db-fixture';import {businessToday} from '../lib/care';
import {parsePlanEntryPage} from '../lib/nutrition-personal-plan-changes';
const sqlName='20261115235255_private_participant_daily_session.sql';
const body={title:'Synthetic plan',notes:null,meals:[{id:id(7100),label:'Synthetic meal',time:null,primary:{source:'manual',items:personalCommand().items},alternatives:[]}]};
async function fixture(enabled=true,days=30){const f=await personalFixture();await f.db.exec(`reset role;alter table auth.sessions add column created_at timestamptz default now()-interval '1 day';alter table auth.sessions add column aal text default 'aal2';alter table auth.sessions add column factor_id uuid;alter table auth.mfa_factors add column id uuid default gen_random_uuid();alter table auth.users add column banned_until timestamptz;insert into auth.mfa_factors(user_id,status,factor_type) values('${id(4)}','verified','totp'),('${id(8)}','verified','totp');update auth.sessions s set factor_id=f.id from auth.mfa_factors f where f.user_id=s.user_id;insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values('${id(10)}',true,1,'${id(1)}');`);
 for(const n of ['20261113225825_nutrition_personal_targets.sql','20261114003207_nutrition_personal_export.sql','20261114234627_nutrition_personal_plan_reference.sql','20261115004835_nutrition_personal_plan_changes.sql',sqlName,'20261116154212_participant_thirty_day_sessions.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/prepared/'+n,import.meta.url),'utf8')+'commit;');
 await f.db.query('insert into app_private.nutrition_personal_plan_versions(organization_id,client_id,personal_user_id,revision,status,body,source_label,reason) values($1,$2,$3,1,$4,$5::jsonb,$6,$7)',[id(10),id(100),id(4),'available',JSON.stringify(body),'Synthetic source','Synthetic initial plan']);
 if(enabled)await f.db.exec(`insert into app_private.participant_session_policy values('${id(10)}','${id(100)}','${id(4)}',true,${days*86400},1,'Synthetic participant choice',now());`);return f;}
const login=async(f:Awaited<ReturnType<typeof fixture>>,n=4,age=86400,patch:Record<string,unknown>={})=>f.asStudent(n,{aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)-age}],...patch});
const call=async(f:Awaited<ReturnType<typeof fixture>>,name:string,args:unknown[]=[])=>f.db.query<{x:unknown}>('select '+name+'($1,$2'+args.map((_,i)=>',$'+(i+3)).join('')+') x',[id(10),id(100),...args]);
test('seven-day opt-ins remain seven days; assisted duration changes record immutable scoped revisions',async()=>{const f=await fixture(true,7);try{await f.db.exec(`reset role;update auth.sessions set created_at=now()-interval '8 days' where user_id='${id(4)}';`);await login(f,4,0);await deny(call(f,'aura_student_nutrition_plan_read'),'42501');await f.db.exec(`reset role;update app_private.participant_session_policy set maximum_seconds=2592000,revision=2,reason='Synthetic explicit thirty-day choice' where personal_user_id='${id(4)}';`);await login(f,4,0);const r=(await call(f,'aura_student_session_requirement')).rows[0].x as {maximumDays:number;satisfied:boolean};assert.equal(r.maximumDays,30);assert.equal(r.satisfied,true);await f.db.exec('reset role');const versions=(await f.db.query<{maximum_seconds:number;revision:number}>('select maximum_seconds,revision from app_private.participant_session_policy_versions order by revision')).rows;assert.deepEqual(versions,[{maximum_seconds:604800,revision:1},{maximum_seconds:2592000,revision:2}]);await deny(f.db.exec('delete from app_private.participant_session_policy_versions'),'55000');await login(f,4,0);await deny(f.db.exec('select * from app_private.participant_session_policy_versions'),'42501');}finally{await f.db.close();}});
test('feedback history rejects foreign scopes, gaps and forged continuation cursors',()=>{const scope={organizationId:id(10),clientId:id(100),userId:id(4)},entry=(n:number)=>({entryRevision:n,planRevision:1,kind:'feedback',comment:'Synthetic feedback',recordedAt:'2026-11-15T12:00:00Z'}),page={scope,entries:[entry(2),entry(1)],nextBefore:null};assert.equal(parsePlanEntryPage(page,scope).entries.length,2);for(const bad of [{...page,scope:{...scope,userId:id(8)}},{...page,entries:[entry(3),entry(1)]},{...page,nextBefore:1},{...page,entries:[entry(2)]}])assert.throws(()=>parsePlanEntryPage(bad,scope));assert.throws(()=>parsePlanEntryPage(page,scope,9));});
test('opt-in own daily plan, journal, feedback and shared measures work after ten minutes, while all complete exports still need recent MFA',async()=>{const f=await fixture();try{await login(f);assert.equal((await call(f,'aura_student_nutrition_plan_read')).rows.length,1);const req=(await call(f,'aura_student_session_requirement')).rows[0].x as {mode:string;satisfied:boolean};assert.equal(req.mode,'daily');assert.equal(req.satisfied,true);await call(f,'aura_student_nutrition_meal_save',[JSON.stringify(personalCommand())]);await call(f,'aura_student_nutrition_targets_save',[JSON.stringify({contractVersion:1,requestId:id(8000),expectedRevision:0,targetDate:businessToday(),targets:{contractVersion:1,source:'manual',nutrients:{calories:1800,protein:null,carbs:null,fat:null}},reason:'Synthetic manual reference'})]);await call(f,'aura_student_nutrition_plan_change',[JSON.stringify({contractVersion:1,requestId:id(8001),expectedRevision:1,operation:'feedback',body:null,comment:'Synthetic daily feedback'})]);const page=(await call(f,'aura_student_nutrition_plan_feedback_history',[null])).rows[0].x as {entries:unknown[]};assert.equal(page.entries.length,1);await call(f,'aura_student_assessments',[0]);for(const name of ['aura_student_nutrition_export','aura_student_nutrition_plan_export','aura_student_nutrition_plan_feedback_export'])await deny(call(f,name),'PT403');await login(f,4,0);for(const name of ['aura_student_nutrition_export','aura_student_nutrition_plan_export','aura_student_nutrition_plan_feedback_export'])await call(f,name);}finally{await f.db.close();}});
test('AAL1, expired token, missing/unconfirmed/revoked scope, ban and removed or mismatched factor never inherit daily permission',async()=>{const f=await fixture();try{await f.asStudent(4);await deny(call(f,'aura_student_nutrition_plan_read'),'42501');await login(f,4,86400,{exp:Math.floor(Date.now()/1000)-1});await deny(call(f,'aura_student_nutrition_plan_read'),'42501');for(const n of [1,2,3,5,6,7,8]){await login(f,n);await deny(call(f,'aura_student_nutrition_plan_read'),'42501');}await f.db.exec(`reset role;update client_users set revoked_at=now() where user_id='${id(4)}';`);await login(f);await deny(call(f,'aura_student_nutrition_plan_read'),'42501');await f.db.exec(`reset role;update client_users set revoked_at=null where user_id='${id(4)}';update auth.users set banned_until=now()+interval '1 day' where id='${id(4)}';`);await login(f,4,0);await deny(call(f,'aura_student_nutrition_plan_read'),'42501');await f.db.exec(`reset role;update auth.users set banned_until=null where id='${id(4)}';update auth.sessions set factor_id=null where user_id='${id(4)}';`);await login(f,4,0);await deny(call(f,'aura_student_nutrition_plan_read'),'42501');}finally{await f.db.close();}});
test('thirty days is an absolute per-session boundary; refreshing JWT or doing recent TOTP cannot extend that session or a removed session',async()=>{const f=await fixture();try{await f.db.exec(`reset role;update auth.sessions set created_at=now()-interval '30 days' where user_id='${id(4)}';`);await login(f,4,0);await deny(call(f,'aura_student_nutrition_plan_read'),'42501');const r=(await call(f,'aura_student_session_requirement')).rows[0].x as {reason:string};assert.equal(r.reason,'login-required');await f.db.exec(`reset role;update auth.sessions set created_at=now()-interval '1 day',not_after=now()-interval '1 second' where user_id='${id(4)}';`);await login(f,4,0);await deny(call(f,'aura_student_nutrition_plan_read'),'42501');await f.db.exec(`reset role;delete from auth.sessions where user_id='${id(4)}';`);await login(f,4,0);await deny(call(f,'aura_student_nutrition_plan_read'),'42501');}finally{await f.db.close();}});
test('absence or assisted disablement of the exact opt-in retains legacy ten-minute policy; professional writes and policy changes keep step-up',async()=>{const f=await fixture(false);try{await login(f);await deny(call(f,'aura_student_nutrition_plan_read'),'42501');await login(f,4,0);await call(f,'aura_student_nutrition_plan_read');await f.db.exec(`reset role;insert into app_private.participant_session_policy values('${id(10)}','${id(100)}','${id(4)}',true,604800,1,'Synthetic enable',now());update app_private.participant_session_policy set enabled=false,revision=2,reason='Synthetic safe rollback' where personal_user_id='${id(4)}';`);await login(f);await deny(call(f,'aura_student_nutrition_plan_read'),'42501');await login(f,1);await deny(f.db.query('select aura_nutrition_meal_save($1,$2,$3::jsonb)',[id(10),id(100),JSON.stringify(personalCommand(8002))]),'PT403');await deny(f.db.query('select aura_security_policy_save($1,false,1)',[id(10)]),'PT403');await f.db.exec('reset role');assert.equal((await f.db.query('select * from app_private.aura_migrations')).rows.length,19);}finally{await f.db.close();}});
test('private policy, helpers and renamed export cores have no browser grants, public wrappers are invoker, history paginates without rewriting concurrent inserts',async()=>{const f=await fixture();try{await login(f);for(const table of ['participant_session_policy'])await deny(f.db.query('select * from app_private.'+table),'42501');for(const fn of ['participant_daily_allowed','participant_daily_configured','student_nutrition_export_recent_base','student_nutrition_plan_export_recent_base','student_nutrition_plan_feedback_export_recent_base'])await deny(call(f,'app_private.'+fn),'42501');await f.db.exec('reset role');const wrappers=(await f.db.query<{d:boolean;a:boolean;c:string[]}> ("select prosecdef d,has_function_privilege('anon',oid,'execute') a,proconfig c from pg_proc where pronamespace='public'::regnamespace and proname in ('aura_student_session_requirement','aura_student_nutrition_plan_feedback_history')")).rows;assert.equal(wrappers.length,2);for(const w of wrappers){assert.equal(w.d,false);assert.equal(w.a,false);assert.ok(w.c.includes('search_path=""'));}await login(f);for(let i=0;i<23;i++)await call(f,'aura_student_nutrition_plan_change',[JSON.stringify({contractVersion:1,requestId:id(8100+i),expectedRevision:1,operation:'feedback',body:null,comment:'Synthetic paged feedback '+i})]);const first=(await call(f,'aura_student_nutrition_plan_feedback_history',[null])).rows[0].x as {entries:{entryRevision:number}[];nextBefore:number};assert.equal(first.entries.length,20);await call(f,'aura_student_nutrition_plan_change',[JSON.stringify({contractVersion:1,requestId:id(8200),expectedRevision:1,operation:'feedback',body:null,comment:'Synthetic concurrent feedback'})]);const second=(await call(f,'aura_student_nutrition_plan_feedback_history',[first.nextBefore])).rows[0].x as {entries:{entryRevision:number}[];nextBefore:null};assert.deepEqual([...first.entries,...second.entries].map(e=>e.entryRevision),Array.from({length:23},(_,i)=>23-i));assert.equal(second.nextBefore,null);}finally{await f.db.close();}});

test('authenticated overview uses actual role-bound session, links, private diary and published measurements in one synthetic database',async()=>{
 const {loadStudentOverview,discoverStudentOverviewScopes}=await import('../lib/authenticated-student-overview');
 const f=await fixture(),scope={organizationId:id(10),clientId:id(100)},today=businessToday();
 let verifiedUser=id(4);
 const read=async(name:string,args:unknown[]=[]) => (await call(f,name,args)).rows[0].x;
 const port={
  identity:async()=>verifiedUser,
  links:async(userId:string)=>(await f.db.query('select organization_id,client_id,user_id,revoked_at from client_users where user_id=$1 and revoked_at is null order by organization_id,client_id',[userId])).rows,
  requirement:async()=>read('aura_student_session_requirement'),
  nutrition:async(_scope:unknown,day:string)=>read('aura_student_nutrition_diary',[day,null]),
  assessment:async()=>(await f.db.query('select id,assessed_on::text,weight_kg::float8,height_cm::float8,waist_cm::float8 from aura_student_assessments($1,$2,0)',[scope.organizationId,scope.clientId])).rows
 };
 const signal=()=>new AbortController().signal;
 try{
  await f.db.exec(`reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);insert into assessments(id,organization_id,client_id,recorded_by,assessed_on,weight_kg,student_visible) values('${id(9850)}','${id(10)}','${id(100)}','${id(2)}','${today}',80,true),('${id(9851)}','${id(10)}','${id(100)}','${id(2)}','${today}',79,false);`);
  await login(f);await call(f,'aura_student_nutrition_meal_save',[JSON.stringify(personalCommand(9852))]);
  const discovered=await discoverStudentOverviewScopes(port,signal());assert.deepEqual(discovered,{userId:id(4),scopes:[scope]});
  const result=await loadStudentOverview(port,id(4),scope,today,signal());
  assert.equal(result.nutrition.status,'ready');if(result.nutrition.status==='ready')assert.equal(result.nutrition.value.totals?.calories,101);
  assert.equal(result.assessment.status,'ready');if(result.assessment.status==='ready')assert.equal(result.assessment.value.latestValues?.weight_kg,80);
  verifiedUser=id(8);await login(f,8);await assert.rejects(loadStudentOverview(port,id(4),scope,today,signal()));
  verifiedUser=id(4);await login(f);await f.db.exec(`reset role;update auth.sessions set created_at=now()-interval '31 days' where user_id='${id(4)}';`);await login(f);
  await assert.rejects(loadStudentOverview(port,id(4),scope,today,signal()));
  await f.db.exec(`reset role;update auth.sessions set created_at=now()-interval '1 day' where user_id='${id(4)}';update client_users set revoked_at=now() where user_id='${id(4)}';`);await login(f);
  await assert.rejects(loadStudentOverview(port,id(4),scope,today,signal()));
 }finally{await f.db.close();}
});

test('student module RPCs bind actor and session, deny staff/foreign/expired access, and preserve own receipts',async()=>{
 const {parseTrainingPlan,trainingSlots}=await import('../lib/training-contract');
 const {trainingCatalogVersion}=await import('../lib/training-catalog');
 const {parseRecoveryDay,recoveryScaleVersion}=await import('../lib/recovery-contract');
 const f=await fixture(),scope={organizationId:id(10),clientId:id(100)},today=businessToday(),planId=id(9870);
 const plan=parseTrainingPlan({contractVersion:1,catalogVersion:trainingCatalogVersion,scope,planId,revision:1,title:'Synthetic plan',from:'2000-01-01',to:'2100-12-31',sessions:[{id:id(9871),title:'Synthetic session',blocks:[{id:id(9872),title:'Synthetic block',kind:'single',rounds:1,restSeconds:90,items:[{id:id(9873),exerciseId:'squat',mode:'reps',counting:'total',target:{min:8,max:12},loadKg:5,rir:2}]}]}]});
 const execution={contractVersion:1,scope,requestId:id(9876),planId,planRevision:1,sessionId:id(9871),performedOn:today,outcome:'completed',note:null,results:trainingSlots(plan.sessions[0]).map(s=>({...s,status:'performed',amount:9,loadKg:5,rir:2}))};
 const body=parseRecoveryDay({contractVersion:1,scaleVersion:recoveryScaleVersion,scope,day:today,sleepMinutes:420,napMinutes:null,sleepQuality:3,fatigue:2,soreness:null,recovery:null},scope,today);
 const params=[scope.organizationId,scope.clientId,id(4)];
 const rpc=async(name:string,args:unknown[]=[],p:unknown[]=params)=>(await f.db.query<{x:any}>('select '+name+'('+[...p,...args].map((_,i)=>'$'+(i+1)).join(',')+') x',[...p,...args])).rows[0].x;
 const plans=()=>rpc('aura_student_training_plans_v1');
 const trainRead=()=>rpc('aura_student_training_read_v1',[planId]);
 const trainRecord=(b:unknown=execution)=>rpc('aura_student_training_record_v1',[planId,id(9876),2,JSON.stringify(b)]);
 const recoverRead=()=>rpc('aura_student_recovery_day_v1',[today]);
 const recoverWrite=(rev:number,request:number,b:unknown)=>rpc('aura_student_recovery_write_v1',[today,rev,id(request),b===null?null:JSON.stringify(b)]);
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  for(const name of ['training-native-v1.sql','recovery-personal-v1.sql','student-training-recovery-rpc-v1.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8')+'commit;');
  await f.db.exec(`insert into public.client_assignments values('${id(10)}','${id(100)}','${id(2)}');insert into app_private.training_capabilities_v1 values('${id(10)}','${id(2)}',true);`);
  const seed=async(op:string,n:number,expected:number,b:unknown)=>f.db.query('select app_private.training_write_v1($1,$2,$3,$4,$5,$6,$7,$8::jsonb)',[scope.organizationId,scope.clientId,id(2),id(n),planId,op,expected,JSON.stringify(b)]);
  await seed('save-draft',9874,0,plan);
  await login(f);assert.deepEqual(await plans(),{planIds:[],hasMore:false});assert.equal((await trainRead()).active,null);
  await f.db.exec('reset role');await seed('publish',9875,1,{recipientUserId:id(4)});
  await login(f);assert.deepEqual(await plans(),{planIds:[planId],hasMore:false});assert.deepEqual((await trainRead()).active.plan,plan);assert.equal(Object.hasOwn(await trainRead(),'draft'),false);
  await assert.rejects(trainRecord({...execution,actorId:id(2)}));
  await assert.rejects(trainRecord({...execution,note:' '.repeat(501)}));
  assert.equal((await trainRecord()).executionId,id(9876));assert.equal((await trainRecord()).replayed,true);
  await assert.rejects(trainRecord({...execution,note:'Different'}));assert.equal((await trainRead()).executions.length,1);
  assert.deepEqual(await recoverRead(),{revision:0,body:null});
  assert.equal((await recoverWrite(0,9880,body)).revision,1);assert.equal((await recoverWrite(0,9880,body)).replayed,true);
  assert.equal((await rpc('aura_student_recovery_window_v1',[today,7])).length,1);
  for(const n of [1,2,8]){await login(f,n);await assert.rejects(plans());await assert.rejects(recoverRead());await assert.rejects(trainRecord());await assert.rejects(recoverWrite(1,9881,null));}
  await login(f);await assert.rejects(rpc('aura_student_recovery_day_v1',[today],[id(10),id(101),id(4)]));
  await assert.rejects(rpc('aura_student_recovery_day_v1',[today],[id(10),id(100),id(8)]));
  await assert.rejects(f.db.query('select * from app_private.recovery_days_v1'));
  await assert.rejects(f.db.query('select app_private.recovery_read_day_v1($1,$2,$3,$4)',[...params,today]));
  await f.asStudent(4);await assert.rejects(plans());await assert.rejects(recoverRead());
  await f.db.exec(`reset role;update auth.sessions set created_at=now()-interval '31 days' where user_id='${id(4)}';`);await login(f);
  await assert.rejects(trainRead());await assert.rejects(recoverWrite(1,9881,null));
  await f.db.exec(`reset role;update auth.sessions set created_at=now()-interval '1 day' where user_id='${id(4)}';`);await login(f);
  assert.equal((await recoverWrite(1,9881,null)).removed,true);assert.equal((await recoverWrite(1,9881,null)).replayed,true);assert.deepEqual(await recoverRead(),{revision:2,body:null});
  await f.db.exec(`reset role;update client_users set revoked_at=now() where user_id='${id(4)}';`);await login(f);
  await assert.rejects(plans());await assert.rejects(trainRecord());await assert.rejects(recoverRead());
  await f.db.exec('reset role;set role anon');await assert.rejects(recoverRead());
 }finally{await f.db.close();}
});

test('connected evolution reads own bounded diary periods and only published assessments through the identity-bound APIs',async()=>{
 const {evolutionNutrition,evolutionAssessment}=await import('../lib/personal-evolution');
 const f=await fixture(),today=businessToday(),args=[id(10),id(100),id(4)];
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  for(const name of ['training-native-v1.sql','recovery-personal-v1.sql','student-training-recovery-rpc-v1.sql','student-connected-reads-v1.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8')+'commit;');
  await f.db.query('insert into assessments(id,organization_id,client_id,recorded_by,assessed_on,weight_kg,student_visible) values($1,$2,$3,$4,$5,80,true),($6,$2,$3,$4,$5,79,false)',[id(9890),id(10),id(100),id(2),today,id(9891)]);
  await login(f);await call(f,'aura_student_nutrition_meal_save',[JSON.stringify(personalCommand(9892))]);
  const range=async(days:number,p=args)=>(await f.db.query<{x:unknown}>('select aura_student_nutrition_range_v1($1,$2,$3,$4,$5) x',[...p,today,days])).rows[0].x;
  const assess=async(p=args)=>(await f.db.query<{x:unknown}>('select aura_student_published_assessments_v1($1,$2,$3) x',p)).rows[0].x;
  for(const days of [7,30,90] as const){const v=evolutionNutrition(await range(days),today,days);assert.equal(v.recordedDays,1);assert.equal(v.averageEnergy,101);}
  const v=evolutionAssessment(await assess(),today,90);assert.equal(v.loadedCount,1);assert.deepEqual(v.weight,[{date:today,value:80}]);
  await assert.rejects(range(91));await assert.rejects(range(0));await assert.rejects(range(7,[id(10),id(100),id(8)]));
  await assert.rejects(assess([id(10),id(101),id(4)]));
  await login(f,8);await assert.rejects(range(7));await assert.rejects(assess());
  await f.db.exec(`reset role;update client_users set revoked_at=now() where user_id='${id(4)}';`);await login(f);
  await assert.rejects(range(7));await assert.rejects(assess());
 }finally{await f.db.close();}
});

test('professional prescription RPC validates full plan, requires recent staff MFA and explicit assignment, publishes to exact student and reviews execution',async()=>{
 const {parseTrainingPlan,trainingSlots}=await import('../lib/training-contract');
 const {trainingCatalogVersion}=await import('../lib/training-catalog');
 const f=await fixture(),scope={organizationId:id(10),clientId:id(100)},today=businessToday(),planId=id(9910);
 const plan=parseTrainingPlan({contractVersion:1,catalogVersion:trainingCatalogVersion,scope,planId,revision:1,title:'Synthetic professional plan',from:'2000-01-01',to:'2100-12-31',sessions:[{id:id(9911),title:'Synthetic session',blocks:[{id:id(9912),title:'Synthetic block',kind:'single',rounds:1,restSeconds:90,items:[{id:id(9913),exerciseId:'squat',mode:'reps',counting:'total',target:{min:8,max:12},loadKg:5,rir:2}]}]}]});
 const params=[scope.organizationId,scope.clientId,id(2)];
 const rpc=async(name:string,args:unknown[]=[],p:unknown[]=params)=>(await f.db.query<{x:any}>('select '+name+'('+[...p,...args].map((_,i)=>'$'+(i+1)).join(',')+') x',[...p,...args])).rows[0].x;
 const context=(p=params)=>rpc('aura_professional_training_context_v1',[],p);
 const write=(op:string,n:number,expected:number|null,b:unknown)=>rpc('aura_professional_training_write_v1',[planId,id(n),op,expected,b===null?null:JSON.stringify(b)]);
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  for(const name of ['training-native-v1.sql','recovery-personal-v1.sql','student-training-recovery-rpc-v1.sql','professional-training-rpc-v1.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8')+'commit;');
  await f.db.exec(`insert into public.client_assignments values('${id(10)}','${id(100)}','${id(2)}'),('${id(10)}','${id(100)}','${id(7)}');insert into app_private.training_capabilities_v1 values('${id(10)}','${id(2)}',true),('${id(10)}','${id(7)}',false);insert into auth.mfa_factors(user_id,status,factor_type) values('${id(2)}','verified','totp'),('${id(7)}','verified','totp');`);
  await login(f,2,86400);await assert.rejects(context());await login(f,2,0);
  assert.deepEqual(await context(),{planIds:[],hasMore:false,canWrite:true,recipientUserId:id(4)});
  const malformed=structuredClone(plan);malformed.sessions[0].blocks[0].items[0].exerciseId='invented';
  await assert.rejects(write('save-draft',9914,0,malformed));await assert.rejects(write('save-draft',9914,0,{...plan,actor:id(2)}));
  await assert.rejects(write('record',9914,0,plan));
  assert.equal((await write('save-draft',9914,0,plan)).stateRevision,1);assert.equal((await write('save-draft',9914,0,plan)).replayed,true);
  await assert.rejects(write('publish',9915,1,{recipientUserId:id(8)}));
  await login(f,4,0);await assert.rejects(context([id(10),id(100),id(4)]));
  const pupil=[id(10),id(100),id(4)];
  assert.equal((await rpc('aura_student_training_read_v1',[planId],pupil)).active,null);
  await login(f,2,0);assert.equal((await write('publish',9915,1,{recipientUserId:id(4)})).activePublication,2);
  await login(f,4,0);assert.deepEqual((await rpc('aura_student_training_read_v1',[planId],pupil)).active.plan,plan);
  const execution={contractVersion:1,scope,requestId:id(9916),planId,planRevision:1,sessionId:id(9911),performedOn:today,outcome:'completed',note:null,results:trainingSlots(plan.sessions[0]).map(s=>({...s,status:'performed',amount:9,loadKg:5,rir:2}))};
  await rpc('aura_student_training_record_v1',[planId,id(9916),2,JSON.stringify(execution)],pupil);
  await login(f,2,0);assert.equal((await rpc('aura_professional_training_read_v1',[planId])).executions.length,1);
  assert.equal((await write('review',9917,null,{executionId:id(9916),feedback:'Synthetic feedback'})).reviewed,true);
  await assert.rejects(rpc('aura_student_recovery_day_v1',[today],params));
  await login(f,4,0);assert.equal((await rpc('aura_student_training_read_v1',[planId],pupil)).executions[0].review.feedback,'Synthetic feedback');
  await login(f,7,0);assert.deepEqual(await context([id(10),id(100),id(7)]),{planIds:[planId],hasMore:false,canWrite:false,recipientUserId:null});
  await assert.rejects(rpc('aura_professional_training_write_v1',[planId,id(9918),'withdraw',2,null],[id(10),id(100),id(7)]));
  await login(f,2,0);assert.equal((await write('withdraw',9918,2,null)).activePublication,null);assert.equal((await write('withdraw',9918,2,null)).replayed,true);
  await f.db.exec(`reset role;delete from client_assignments where user_id='${id(2)}' and client_id='${id(100)}';`);await login(f,2,0);await assert.rejects(context());await assert.rejects(write('withdraw',9918,2,null));
 }finally{await f.db.close();}
});

test('training access owner grants read/write/revokes with MFA and assignment remains independent',async()=>{
 const f=await fixture(),org=id(10),staff=id(2);
 const callAccess=async(name:string,args:unknown[])=>(await f.db.query<{x:any}>('select '+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') x',args)).rows[0].x;
 const read=(actor=1,target=staff,o=org)=>callAccess('aura_training_access_read_v1',[o,id(actor),target]);
 const save=(expected:string,mode:string,actor=1,target=staff)=>callAccess('aura_training_access_save_v1',[org,id(actor),target,expected,mode]);
 const projection=(mode:string,canManage=true)=>({organizationId:org,staffId:staff,mode,canManage});
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  for(const name of ['training-native-v1.sql','professional-training-rpc-v1.sql','training-access-management-v1.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8')+'commit;');
  await f.db.exec(`insert into auth.mfa_factors(user_id,status,factor_type) values('${id(1)}','verified','totp'),('${id(2)}','verified','totp'),('${id(3)}','verified','totp');`);
  await login(f,1,86400);await assert.rejects(read());await assert.rejects(save('none','write'));
  await login(f,1,0);assert.deepEqual(await read(),projection('none'));
  await assert.rejects(save('none','write',1,id(5)));await assert.rejects(save('none','invalid'));
  assert.deepEqual(await save('none','read'),projection('read'));
  await assert.rejects(save('none','write'));
  await login(f,2,0);await assert.rejects(read(2));
  await assert.rejects(callAccess('aura_professional_training_context_v1',[org,id(100),staff]));
  await login(f,1,0);await f.db.query('select aura_assignment_save($1,$2,$3,true)',[org,id(100),staff]);
  await login(f,2,0);assert.equal((await callAccess('aura_professional_training_context_v1',[org,id(100),staff])).canWrite,false);
  await login(f,3,0);assert.deepEqual(await read(3),projection('read',false));await assert.rejects(save('read','write',3));
  await login(f,1,0);assert.deepEqual(await save('read','write'),projection('write'));
  await login(f,2,0);assert.equal((await callAccess('aura_professional_training_context_v1',[org,id(100),staff])).canWrite,true);
  await assert.rejects(callAccess('aura_professional_training_context_v1',[org,id(101),staff]));
  await login(f,1,0);assert.deepEqual(await save('write','none'),projection('none'));assert.deepEqual(await save('none','none'),projection('none'));
  await login(f,2,0);await assert.rejects(callAccess('aura_professional_training_context_v1',[org,id(100),staff]));
  await f.db.exec('reset role');assert.equal((await f.db.query('select * from public.client_assignments where organization_id=$1 and client_id=$2 and user_id=$3',[org,id(100),staff])).rows.length,1);
  assert.equal((await f.db.query("select * from app_private.foundation_events where action like 'training_capability:%'")).rows.length,3);
  await login(f,1,0);await assert.rejects(f.db.query('select * from app_private.training_capabilities_v1'));
  await f.db.exec('reset role;set role anon');await assert.rejects(read());
 }finally{await f.db.close();}
});

test('professional assessment RPC binds current parent, recent MFA and independent goals without student disclosure',async()=>{
 const {parseProfessionalAssessmentList}=await import('../lib/professional-assessment-port');
 const f=await fixture(),scope={organizationId:id(10),clientId:id(100)},today=businessToday(),assessment=id(9930),params=[scope.organizationId,scope.clientId,id(2)];
 const rpc=async(name:string,args:unknown[]=[],p:unknown[]=params)=>(await f.db.query<{x:any}>('select '+name+'('+[...p,...args].map((_,i)=>'$'+(i+1)).join(',')+') x',[...p,...args])).rows[0].x;
 const list=(p=params)=>rpc('aura_professional_assessment_list_v1',[],p),read=()=>rpc('aura_professional_assessment_read_v1',[assessment]);
 const protocol={device:'Synthetic scale',protocol:'Synthetic protocol',conditions:'followed'};
 const context={contractVersion:1,scope,assessmentId:assessment,assessmentRevision:1,day:today,values:{weight_kg:80,height_cm:175,waist_cm:90},methods:{weight_kg:{...protocol,method:'scale'},height_cm:null,waist_cm:null},composition:{...protocol,method:'bia',bodyFatPct:24.5,fatMassKg:null,fatFreeMassKg:null,leanSoftTissueKg:null},revision:1};
 const save=(b:unknown=context,request=id(9931),expected=0,p=params)=>rpc('aura_professional_assessment_save_v1',[assessment,request,expected,JSON.stringify(b)],p);
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  for(const name of ['assessment-context-v1.sql','professional-assessment-rpc-v1.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8')+'commit;');
  await f.db.exec(`insert into public.client_assignments values('${id(10)}','${id(100)}','${id(2)}'),('${id(10)}','${id(100)}','${id(7)}') on conflict do nothing;
  insert into public.staff_capabilities values('${id(10)}','${id(2)}','assessments',true),('${id(10)}','${id(7)}','assessments',false) on conflict(organization_id,user_id,module) do update set can_write=excluded.can_write;
  delete from public.staff_capabilities where organization_id='${id(10)}' and user_id='${id(2)}' and module='followup';
  insert into auth.mfa_factors(user_id,status,factor_type) values('${id(2)}','verified','totp'),('${id(7)}','verified','totp');
  insert into public.assessments(id,organization_id,client_id,recorded_by,assessed_on,weight_kg,height_cm,waist_cm,student_visible) values('${assessment}','${id(10)}','${id(100)}','${id(2)}','${today}',80,175,90,true);`);
  await login(f,2,86400);await assert.rejects(list());await login(f,2,0);
  const initial=parseProfessionalAssessmentList(await list(),scope,today);assert.equal(initial.items.length,1);assert.equal(initial.items[0].context,null);assert.equal(initial.goals,undefined);assert.equal(initial.canWrite,true);
  await assert.rejects(save({...context,values:{...context.values,weight_kg:81}}));
  await assert.rejects(save({...context,composition:{...context.composition,leanSoftTissueKg:50}}));
  assert.equal((await save()).revision,1);assert.equal((await save()).replayed,true);assert.equal((await read()).context.composition.bodyFatPct,24.5);
  await assert.rejects(save({...context,composition:null}));
  await login(f,7,0);const ro=[id(10),id(100),id(7)];assert.equal((await list(ro)).canWrite,false);await assert.rejects(save(context,id(9932),0,ro));
  await login(f,4,0);await assert.rejects(list([id(10),id(100),id(4)]));
  const pupil=(await f.db.query<Record<string,unknown>>('select * from aura_student_assessments($1,$2,0)',[id(10),id(100)])).rows;
  assert.equal(pupil.length,1);assert.deepEqual(Object.keys(pupil[0]).sort(),['id','assessed_on','weight_kg','height_cm','waist_cm'].sort());
  await f.db.exec(`reset role;insert into public.staff_capabilities values('${id(10)}','${id(2)}','followup',true) on conflict do nothing;`);
  await login(f,2,0);assert.deepEqual((await list()).goals,[]);
  await f.db.query('select aura_objective_save($1,$2,null,$3,$4,null,0)',[id(10),id(100),'Synthetic reference','active']);
  const withGoal=parseProfessionalAssessmentList(await list(),scope,today);assert.equal(withGoal.goals?.length,1);assert.equal(withGoal.goals?.[0].title,'Synthetic reference');
  await f.db.query('select aura_assessment_correct($1,$2,1,$3,79,175,90,$4)',[id(10),assessment,today,'Synthetic correction']);
  await assert.rejects(read());const corrected=parseProfessionalAssessmentList(await list(),scope,today);assert.equal(corrected.items.length,1);assert.equal(corrected.items[0].context,null);
  await f.db.exec(`reset role;delete from public.client_assignments where organization_id='${id(10)}' and client_id='${id(100)}' and user_id='${id(2)}';`);
  await login(f,2,0);await assert.rejects(list());await assert.rejects(save());
 }finally{await f.db.close();}
});

test('explicit sharing publishes selected current fields only, binds recipient, hides edits and supports withdrawal/replay',async()=>{
 const {parseSharedResults}=await import('../lib/student-sharing');
 const f=await fixture(),scope={organizationId:id(10),clientId:id(100)},today=businessToday(),assessment=id(9950),staff=[id(10),id(100),id(2)],student=[id(10),id(100),id(4)];
 const rpc=async(name:string,args:unknown[]=[],p:unknown[]=staff)=>(await f.db.query<{x:any}>('select '+name+'('+[...p,...args].map((_,i)=>'$'+(i+1)).join(',')+') x',[...p,...args])).rows[0].x;
 let recipient:{userId:string;linkedAt:string}|null=null;
 const publish=(kind:string,source:string,expected:number,sourceRevision:number,contextRevision:number|null,fields:string[],active:boolean,request:number,p=staff)=>rpc('aura_share_staff_save_v1',[kind,source,expected,sourceRevision,contextRevision,fields,active,id(request),active?recipient?.userId:null,active?recipient?.linkedAt:null],p);
 const pupil=()=>rpc('aura_student_shared_results_v1',[],student);
 const protocol={device:'Synthetic equipment',protocol:'Synthetic internal protocol',conditions:'followed'};
 const body={contractVersion:1,scope,assessmentId:assessment,assessmentRevision:1,day:today,values:{weight_kg:80,height_cm:175,waist_cm:90},methods:{weight_kg:null,height_cm:null,waist_cm:null},composition:{...protocol,method:'bia',bodyFatPct:24.5,fatMassKg:19.6,fatFreeMassKg:60.4,leanSoftTissueKg:null},revision:1};
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  for(const name of ['training-native-v1.sql','recovery-personal-v1.sql','student-training-recovery-rpc-v1.sql','assessment-context-v1.sql','professional-assessment-rpc-v1.sql','student-goals-composition-sharing-v1.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8')+'commit;');
  await f.db.exec(`insert into public.client_assignments values('${id(10)}','${id(100)}','${id(2)}') on conflict do nothing;
  insert into public.staff_capabilities values('${id(10)}','${id(2)}','assessments',true),('${id(10)}','${id(2)}','followup',true) on conflict(organization_id,user_id,module) do update set can_write=excluded.can_write;
  insert into auth.mfa_factors(user_id,status,factor_type) values('${id(2)}','verified','totp');
  insert into public.assessments(id,organization_id,client_id,recorded_by,assessed_on,weight_kg,height_cm,waist_cm,student_visible) values('${assessment}','${id(10)}','${id(100)}','${id(2)}','${today}',80,175,90,true);`);
  await login(f,2,0);
  const goal=(await f.db.query<{x:string}>('select aura_objective_save($1,$2,null,$3,$4,$5,0) x',[id(10),id(100),'Synthetic shared objective','active',today])).rows[0].x;
  await rpc('aura_professional_assessment_save_v1',[assessment,id(9951),0,JSON.stringify(body)]);
  await login(f);assert.deepEqual(await pupil(),[]);await assert.rejects(rpc('aura_share_staff_list_v1',['goal'],student));
  await login(f,2,0);
  recipient=(await rpc('aura_share_staff_list_v1',['composition'])).recipient;assert.equal(recipient?.userId,id(4));
  const correctRecipient=recipient;recipient={userId:id(8),linkedAt:recipient!.linkedAt};await assert.rejects(publish('composition',assessment,0,1,1,['bodyFatPct'],true,9952));recipient=correctRecipient;
  await assert.rejects(publish('composition',assessment,0,1,1,['device'],true,9952));
  await assert.rejects(publish('composition',assessment,0,1,1,['leanSoftTissueKg'],true,9952));
  assert.equal((await publish('goal',goal,0,1,null,[],true,9953)).revision,1);
  assert.equal((await publish('composition',assessment,0,1,1,['bodyFatPct'],true,9952)).revision,1);
  assert.equal((await publish('composition',assessment,0,1,1,['bodyFatPct'],true,9952)).replayed,true);
  await assert.rejects(publish('composition',assessment,0,1,1,['fatMassKg'],true,9952));
  await login(f);const results=parseSharedResults(await pupil(),today);
  assert.deepEqual(results,[{kind:'composition',sourceId:assessment,revision:1,data:{day:today,method:'bia',bodyFatPct:24.5}},{kind:'goal',sourceId:goal,revision:1,data:{title:'Synthetic shared objective',state:'active'}}]);
  await login(f,8,0);await assert.rejects(pupil());assert.deepEqual(await rpc('aura_student_shared_results_v1',[],[id(10),id(101),id(8)]),[]);
  await login(f,2,0);await f.db.query('select aura_objective_save($1,$2,$3,$4,$5,$6,1)',[id(10),id(100),goal,'Synthetic changed objective','active',today]);
  await rpc('aura_professional_assessment_save_v1',[assessment,id(9954),1,JSON.stringify({...body,revision:2})]);
  await login(f);assert.deepEqual(await pupil(),[]);
  await login(f,2,0);await assert.rejects(publish('goal',goal,1,1,null,[],true,9955));
  await publish('goal',goal,1,2,null,['due_on'],true,9955);
  await publish('composition',assessment,1,1,2,['fatMassKg'],true,9956);
  await login(f);assert.equal(parseSharedResults(await pupil(),today).length,2);
  await login(f,2,0);await publish('composition',assessment,2,1,2,[],false,9957);
  await login(f);assert.deepEqual(await pupil(),[{kind:'goal',sourceId:goal,revision:2,data:{title:'Synthetic changed objective',state:'active',due_on:today}}]);
  await f.db.exec(`reset role;update client_users set revoked_at=now() where user_id='${id(4)}';`);
  await login(f);await assert.rejects(pupil());
  await f.db.exec(`reset role;update client_users set revoked_at=null,linked_at=linked_at+interval '1 second' where user_id='${id(4)}';`);
  await login(f);assert.deepEqual(await pupil(),[]);
  await assert.rejects(f.db.query('select * from app_private.student_share_events_v1'));
 }finally{await f.db.close();}
});

test('professional 360 returns only active profile-authorized pupils and independent module signals with stable cursor',async()=>{
 const {parseProfessional360,professional360Summary}=await import('../lib/professional-360');
 const f=await fixture(),org=id(10),today=businessToday();
 const read=async(actor=2,search='',after:string|null=null,o=org)=>(await f.db.query<{x:unknown}>('select aura_professional_360_v1($1,$2,$3,$4) x',[o,id(actor),search,after])).rows[0].x;
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  for(const name of ['training-native-v1.sql','professional-360-v1.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8')+'commit;');
  await f.db.exec(`insert into auth.mfa_factors(user_id,status,factor_type) values('${id(1)}','verified','totp'),('${id(2)}','verified','totp');
  insert into public.client_assignments values('${id(10)}','${id(100)}','${id(2)}') on conflict do nothing;
  insert into public.staff_capabilities values('${id(10)}','${id(2)}','profile',true),('${id(10)}','${id(2)}','followup',true) on conflict(organization_id,user_id,module) do update set can_write=excluded.can_write;
  delete from public.staff_capabilities where organization_id='${id(10)}' and user_id='${id(2)}' and module in ('assessments','schedule');
  insert into app_private.training_capabilities_v1 values('${id(10)}','${id(2)}',true);
  insert into public.assessments(id,organization_id,client_id,recorded_by,assessed_on,weight_kg) values('${id(9960)}','${id(10)}','${id(100)}','${id(2)}','${today}',80);
  insert into public.client_objectives(organization_id,client_id,title,due_on) values('${id(10)}','${id(100)}','PRIVATE TITLE','2000-01-01');
  insert into public.clients(id,organization_id,full_name) select ('00000000-0000-0000-0000-'||lpad((300+n)::text,12,'0'))::uuid,'${id(10)}','Synthetic extra '||n from generate_series(1,26) n;`);
  await login(f,2,86400);await assert.rejects(read());
  await login(f,2,0);const first=parseProfessional360(await read(),org,null);
  assert.deepEqual(first.items.map(x=>x.id),[id(100)]);
  assert.equal(first.items[0].assessment,null);assert.equal(first.items[0].schedule,false);
  assert.equal(first.items[0].followup?.activeGoals,1);assert.equal(first.items[0].followup?.overdueGoals,1);
  assert.deepEqual(first.items[0].training,{publishedPlans:0,unreviewedExecutions:0});
  assert.equal(professional360Summary(first).assessments.available,0);
  assert.ok(!JSON.stringify(first).includes('PRIVATE TITLE'));
  assert.equal(parseProfessional360(await read(2,'synthetic pupil a'),org,null).items.length,1);
  assert.equal(parseProfessional360(await read(2,'%'),org,null).items.length,0);
  await assert.rejects(read(1));await assert.rejects(read(2,'',null,id(20)));
  await login(f,4,0);await assert.rejects(read(4));
  await login(f,1,0);const page1=parseProfessional360(await read(1),org,null);
  assert.equal(page1.items.length,25);assert.ok(page1.nextCursor);
  assert.equal(page1.items.find(x=>x.id===id(100))?.training,null);
  const page2=parseProfessional360(await read(1,'',page1.nextCursor),org,page1.nextCursor);
  assert.equal(page2.items.length,3);assert.equal(page2.nextCursor,null);assert.ok(page2.items.every(x=>!page1.items.some(y=>y.id===x.id)));
  await f.db.exec(`reset role;delete from public.client_assignments where organization_id='${id(10)}' and client_id='${id(100)}' and user_id='${id(2)}';`);
  await login(f,2,0);assert.deepEqual(parseProfessional360(await read(),org,null).items,[]);
  await f.db.exec('reset role;set role anon');await assert.rejects(read());
 }finally{await f.db.close();}
});

test('Connect exact pair: staff opens, student initiates, messages replay, limits, paging and closure; revoked links deny history',async()=>{
 const {parseConnectList,parseConnectPage}=await import('../lib/connect-private');
 const f=await fixture(),org=id(10),client=id(100),thread=id(9970),staff=[org,client,id(2)],student=[org,client,id(4)];
 const rpc=async(name:string,args:unknown[]=[],p:unknown[]=staff)=>(await f.db.query<{x:any}>('select aura_connect_'+name+'_v1('+[...p,...args].map((_,i)=>'$'+(i+1)).join(',')+') x',[...p,...args])).rows[0].x;
 const list=(a='staff',p=staff)=>rpc('list',[a],p),read=(a='staff',p=staff,before:number|null=null)=>rpc('read',[a,thread,before],p);
 const send=(a:string,n:number,body:string,p=staff)=>rpc('send',[a,thread,id(n),'training',body],p);
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  for(const name of ['training-native-v1.sql','recovery-personal-v1.sql','student-training-recovery-rpc-v1.sql','connect-private-messaging-v1.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8')+'commit;');
  await f.db.exec(`insert into public.client_assignments values('${org}','${client}','${id(2)}'),('${org}','${client}','${id(7)}') on conflict do nothing;
  insert into public.staff_capabilities values('${org}','${id(2)}','followup',true),('${org}','${id(7)}','followup',true) on conflict(organization_id,user_id,module) do update set can_write=excluded.can_write;
  insert into auth.mfa_factors(user_id,status,factor_type) values('${id(2)}','verified','totp'),('${id(7)}','verified','totp');`);
  await login(f,2,86400);await assert.rejects(list());await login(f,2,0);
  const initial=parseConnectList(await list(),'staff');assert.equal(initial.items.length,0);assert.equal(initial.recipient?.userId,id(4));
  const recipient=initial.recipient!;
  await assert.rejects(rpc('open',[thread,id(8),recipient.linkedAt,'Synthetic coach']));
  const args=[thread,recipient.userId,recipient.linkedAt,'Synthetic coach'];
  assert.equal((await rpc('open',args)).replayed,false);assert.equal((await rpc('open',args)).replayed,true);
  await assert.rejects(rpc('open',[id(9971),recipient.userId,recipient.linkedAt,'Synthetic coach']));
  await assert.rejects(send('staff',9972,'Unsolicited'));
  await login(f,7,0);await assert.rejects(read('staff',[org,client,id(7)]));assert.equal((await list('staff',[org,client,id(7)])).items.length,0);
  await login(f,4,0);const incoming=parseConnectList(await list('student',student),'student');assert.equal(incoming.recipient,null);assert.equal(incoming.items[0].id,thread);
  await assert.rejects(rpc('open',args,student));assert.equal((await send('student',9973,'Question',student)).seq,1);
  assert.equal((await send('student',9973,'Question',student)).replayed,true);await assert.rejects(send('student',9973,'Changed',student));
  await login(f,2,0);assert.equal((await send('staff',9974,'Reply')).seq,2);
  assert.equal(parseConnectPage(await read(),thread,null).items[0].body,'Reply');
  await login(f,8,0);await assert.rejects(read('student',[org,id(101),id(8)]));await assert.rejects(read('student',student));
  await login(f,4,0);
  for(let n=0;n<19;n++)await send('student',9980+n,'Synthetic '+n,student);
  await assert.rejects(send('student',10001,'Rate limit',student));
  await f.db.exec("reset role;update app_private.connect_messages_v1 set sent_at=now()-interval '2 minutes'");
  await login(f,4,0);for(let n=0;n<7;n++)await send('student',10010+n,'Older page fixture '+n,student);
  const first=parseConnectPage(await read('student',student),thread,null);assert.equal(first.items.length,25);assert.ok(first.nextBefore);
  const older=parseConnectPage(await read('student',student,first.nextBefore),thread,first.nextBefore);assert.equal(older.items.length,3);assert.equal(older.nextBefore,null);
  assert.equal((await rpc('close',['student',thread],student)).closed,true);assert.equal((await rpc('close',['student',thread],student)).closed,true);
  await assert.rejects(send('student',10020,'After close',student));assert.equal((await send('student',9973,'Question',student)).replayed,true);
  await login(f,2,0);await assert.rejects(send('staff',10021,'After close'));assert.equal((await read()).closed,true);
  await f.db.exec(`reset role;update client_users set revoked_at=now() where user_id='${id(4)}';`);
  await login(f,4,0);await assert.rejects(read('student',student));await login(f,2,0);await assert.rejects(read());
  await f.db.exec(`reset role;update client_users set revoked_at=null,linked_at=linked_at+interval '1 second' where user_id='${id(4)}';`);
  await login(f,4,0);assert.deepEqual((await list('student',student)).items,[]);await assert.rejects(read('student',student));await assert.rejects(f.db.query('select * from app_private.connect_messages_v1'));
  await f.db.exec('reset role;set role anon');await assert.rejects(list());
 }finally{await f.db.close();}
});

test('Check-in exact invitation, voluntary partial response, review, expiry, refusal and revocation',async()=>{
 const {parseCheckinList,parseCheckinCounts}=await import('../lib/checkin-periodic');
 const {addDays}=await import('../lib/care');
 const f=await fixture(),org=id(10),client=id(100),today=businessToday(),staff=[org,client,id(2)],student=[org,client,id(4)],checkin=id(10100);
 const rpc=async(name:string,args:unknown[]=[],p:unknown[]=staff)=>(await f.db.query<{x:any}>('select aura_checkin_'+name+'_v1('+[...p,...args].map((_,i)=>'$'+(i+1)).join(',')+') x',[...p,...args])).rows[0].x;
 const list=(a='staff',p=staff)=>rpc('list',[a,null],p);
 const action=(a:string,tid:string,n:number,op:string,expected:number,b:unknown,p=staff)=>rpc('action',[a,tid,id(n),op,expected,JSON.stringify(b)],p);
 const counts=()=>rpc('counts',[[client,id(101)]],[org,id(2)]);
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  for(const name of ['training-native-v1.sql','recovery-personal-v1.sql','student-training-recovery-rpc-v1.sql','connect-private-messaging-v1.sql','checkin-periodic-v1.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8')+'commit;');
  await f.db.exec(`insert into public.client_assignments values('${org}','${client}','${id(2)}'),('${org}','${client}','${id(7)}') on conflict do nothing;
  insert into public.staff_capabilities values('${org}','${id(2)}','profile',true),('${org}','${id(2)}','followup',true),('${org}','${id(7)}','followup',true) on conflict(organization_id,user_id,module) do update set can_write=excluded.can_write;
  insert into auth.mfa_factors(user_id,status,factor_type) values('${id(2)}','verified','totp'),('${id(7)}','verified','totp');`);
  await login(f,2,86400);await assert.rejects(list());await login(f,2,0);
  const initial=parseCheckinList(await list(),'staff',null);assert.equal(initial.items.length,0);assert.equal(initial.recipient?.userId,id(4));
  const recipient=initial.recipient!,invitation={recipient:recipient.userId,linkedAt:recipient.linkedAt,professionalLabel:'Synthetic coach',opensOn:today,dueOn:today};
  await assert.rejects(action('staff',checkin,10101,'invite',0,{...invitation,recipient:id(8)}));
  await assert.rejects(action('staff',checkin,10101,'invite',0,{...invitation,dueOn:addDays(today,32)}));
  assert.equal((await action('staff',checkin,10101,'invite',0,invitation)).revision,1);
  assert.equal((await action('staff',checkin,10101,'invite',0,invitation)).replayed,true);
  await assert.rejects(action('staff',id(10102),10103,'invite',0,invitation));
  await assert.rejects(action('staff',checkin,10104,'review',1,'Too early'));
  assert.deepEqual(parseCheckinCounts(await counts(),[client,id(101)]),[{clientId:client,pendingReview:0,overdue:0}]);
  await login(f,7,0);assert.equal((await list('staff',[org,client,id(7)])).items.length,0);await assert.rejects(action('staff',checkin,10104,'cancel',1,{},[org,client,id(7)]));
  await login(f,4,0);const incoming=parseCheckinList(await list('student',student),'student',null);assert.equal(incoming.recipient,null);assert.equal(incoming.items[0].id,checkin);assert.equal(incoming.items[0].answers,null);
  const answers={training:4,nutrition:null,energy:3,satisfaction:null,note:'Synthetic private response'};
  await assert.rejects(action('student',checkin,10105,'submit',1,{...answers,energy:6},student));await assert.rejects(action('student',checkin,10105,'submit',1,{training:null,nutrition:null,energy:null,satisfaction:null,note:null},student));
  assert.equal((await action('student',checkin,10105,'submit',1,answers,student)).state,'submitted');
  assert.equal((await action('student',checkin,10105,'submit',1,answers,student)).replayed,true);
  await assert.rejects(action('student',checkin,10105,'submit',1,{...answers,training:5},student));
  await login(f,8,0);await assert.rejects(list('student',student));assert.equal((await list('student',[org,id(101),id(8)])).items.length,0);
  await login(f,2,0);assert.equal((await list()).items[0].answers.note,'Synthetic private response');
  assert.deepEqual(await counts(),[{clientId:client,pendingReview:1,overdue:0}]);assert.ok(!JSON.stringify(await counts()).includes('Synthetic private response'));
  assert.equal((await action('staff',checkin,10106,'review',2,'Synthetic review')).state,'reviewed');
  await login(f,4,0);assert.equal((await list('student',student)).items[0].feedback,'Synthetic review');
  assert.equal((await action('student',checkin,10105,'submit',1,answers,student)).replayed,true);
  await login(f,2,0);const future=id(10107);
  await action('staff',future,10108,'invite',0,{...invitation,opensOn:addDays(today,1),dueOn:addDays(today,7)});
  await login(f,4,0);await assert.rejects(action('student',future,10109,'submit',1,answers,student));assert.equal((await action('student',future,10110,'decline',1,{},student)).state,'declined');
  await login(f,2,0);const late=id(10111);await action('staff',late,10112,'invite',0,invitation);
  await f.db.exec(`reset role;update app_private.checkins_v1 set opens_on=current_date-2,due_on=current_date-1 where id='${late}';`);
  await login(f,2,0);assert.equal((await counts())[0].overdue,1);
  await login(f,4,0);await action('student',late,10113,'submit',1,answers,student);
  await f.db.exec(`reset role;update public.client_users set revoked_at=now() where user_id='${id(4)}';`);
  await login(f,4,0);await assert.rejects(list('student',student));await login(f,2,0);assert.equal((await list()).items.length,0);assert.equal((await counts())[0].pendingReview,0);
  await f.db.exec(`reset role;update public.client_users set revoked_at=null,linked_at=linked_at+interval '1 second' where user_id='${id(4)}';`);
  await login(f,4,0);assert.deepEqual((await list('student',student)).items,[]);await assert.rejects(f.db.query('select * from app_private.checkins_v1'));await assert.rejects(f.db.query('select * from app_private.checkin_receipts_v1'));
 }finally{await f.db.close();}
});

test('Progress private photo, exact shared contact, revision, withdrawn access and detached account deletion',async()=>{
 const {parseProgressList,decodeProgressJpeg}=await import('../lib/progress-private');
 const {syntheticProgressJpeg:jpeg}=await import('./progress-fixture');
 const f=await fixture(),org=id(10),client=id(100),today=businessToday(),tid=id(10200),pid=id(10201),student=[org,client,id(4)],staff=[org,client,id(2)],privacy=[null,null,id(4)];
 const rpc=async(name:string,args:unknown[]=[],p:unknown[]=student)=>(await f.db.query<{x:any}>('select '+name+'('+[...p,...args].map((_,i)=>'$'+(i+1)).join(',')+') x',[...p,...args])).rows[0].x;
 const list=(a='student',p:unknown[]=student)=>rpc('aura_progress_list_v1',[a],p);
 const read=(a='student',p:unknown[]=student)=>rpc('aura_progress_read_v1',[a,pid],p);
 const action=(a:string,rid:number,op:string,expected:number,b:unknown,p:unknown[]=student,photo=pid)=>rpc('aura_progress_action_v1',[a,photo,id(rid),op,expected,JSON.stringify(b)],p);
 const body={day:today,pose:'front',jpeg,adultConfirmed:true};
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  for(const name of ['training-native-v1.sql','recovery-personal-v1.sql','student-training-recovery-rpc-v1.sql','connect-private-messaging-v1.sql','progress-private-photos-v1.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8')+'commit;');
  await f.db.exec(`insert into public.client_assignments values('${org}','${client}','${id(2)}'),('${org}','${client}','${id(7)}') on conflict do nothing;
  insert into public.staff_capabilities values('${org}','${id(2)}','followup',true),('${org}','${id(7)}','followup',true) on conflict(organization_id,user_id,module) do update set can_write=excluded.can_write;
  insert into auth.mfa_factors(user_id,status,factor_type) values('${id(2)}','verified','totp'),('${id(7)}','verified','totp');`);
  await login(f,2,0);
  const contact=(await rpc('aura_connect_list_v1',['staff'],staff)).recipient;
  await rpc('aura_connect_open_v1',[tid,contact.userId,contact.linkedAt,'Synthetic coach'],staff);
  await login(f,4,86400);await assert.rejects(list());await login(f,4,0);
  assert.deepEqual((await list()).contacts,[]);
  await assert.rejects(action('student',10202,'create',0,{...body,adultConfirmed:false}));
  await assert.rejects(action('student',10202,'create',0,{...body,jpeg:'AAAA'}));
  assert.equal((await action('student',10202,'create',0,body)).revision,1);
  assert.equal((await action('student',10202,'create',0,body)).replayed,true);
  await assert.rejects(action('student',10202,'create',0,{...body,pose:'side'}));
  const own=parseProgressList(await list(),'student');assert.equal(own.items.length,1);assert.equal(own.items[0].shared,false);assert.equal(own.items[0].bytes,decodeProgressJpeg(jpeg).length);assert.ok(!JSON.stringify(own).includes(jpeg));
  assert.equal((await read()).jpeg,jpeg);
  await assert.rejects(action('student',10203,'share',1,{threadId:tid}));
  await login(f,2,0);assert.deepEqual((await list('staff',staff)).items,[]);await assert.rejects(read('staff',staff));
  await login(f,4,0);await rpc('aura_connect_send_v1',['student',tid,id(10204),'general','Synthetic initiation'],student);
  assert.deepEqual((await list()).contacts,[{id:tid,label:'Synthetic coach'}]);
  await assert.rejects(action('student',10203,'share',1,{threadId:id(10205)}));
  assert.equal((await action('student',10203,'share',1,{threadId:tid})).revision,2);
  await login(f,2,0);assert.equal(parseProgressList(await list('staff',staff),'staff').items[0].threadId,null);assert.equal((await read('staff',staff)).jpeg,jpeg);
  await assert.rejects(action('staff',10206,'delete',2,{},staff));
  // Explicit capability loss must permanently remove only the affected photo share.
  await f.db.exec(`reset role;update public.staff_capabilities set can_write=false where organization_id='${org}' and user_id='${id(2)}' and module='followup';`);
  await login(f,2,0);await assert.rejects(read('staff',staff));
  await f.db.exec(`reset role;update public.staff_capabilities set can_write=true where organization_id='${org}' and user_id='${id(2)}' and module='followup';`);
  await login(f,2,0);assert.deepEqual((await list('staff',staff)).items,[]);await assert.rejects(read('staff',staff));
  await login(f,4,0);let item=parseProgressList(await list(),'student').items[0];assert.equal(item.revision,3);assert.equal(item.shared,false);assert.equal(item.threadId,null);assert.equal((await read()).jpeg,jpeg);
  // A stale share receipt acknowledges the old operation, but cannot restore access.
  assert.equal((await action('student',10203,'share',1,{threadId:tid})).replayed,true);assert.equal((await list()).items[0].shared,false);
  await assert.rejects(action('student',10211,'share',2,{threadId:tid}));
  assert.equal((await action('student',10211,'share',3,{threadId:tid})).revision,4);
  // Revoking unrelated staff assignment must not affect the current recipient.
  await f.db.exec(`reset role;delete from public.client_assignments where organization_id='${org}' and client_id='${client}' and user_id='${id(7)}';`);
  await login(f,4,0);assert.equal((await list()).items[0].revision,4);assert.equal((await list()).items[0].shared,true);
  await f.db.exec(`reset role;delete from public.client_assignments where organization_id='${org}' and client_id='${client}' and user_id='${id(2)}';insert into public.client_assignments values('${org}','${client}','${id(2)}'),('${org}','${client}','${id(7)}') on conflict do nothing;`);
  await login(f,2,0);await assert.rejects(read('staff',staff));
  await login(f,4,0);item=parseProgressList(await list(),'student').items[0];assert.equal(item.revision,5);assert.equal(item.threadId,null);assert.equal(item.shared,false);
  assert.equal((await action('student',10212,'share',5,{threadId:tid})).revision,6);

  await login(f,7,0);assert.deepEqual((await list('staff',[org,client,id(7)])).items,[]);await assert.rejects(read('staff',[org,client,id(7)]));
  await login(f,8,0);await assert.rejects(read('privacy',[null,null,id(8)]));await assert.rejects(read('student',student));
  await login(f,4,0);assert.equal((await action('student',10207,'withdraw',6,{})).revision,7);await assert.rejects(action('student',10208,'share',6,{threadId:tid}));
  await login(f,2,0);await assert.rejects(read('staff',staff));
  await login(f,4,0);await action('student',10208,'share',7,{threadId:tid});
  await f.db.exec(`reset role;update public.client_users set revoked_at=now() where user_id='${id(4)}';`);
  await login(f,2,0);await assert.rejects(read('staff',staff));
  await login(f,4,0);await assert.rejects(list());assert.equal((await list('privacy',privacy)).items[0].shared,false);assert.equal((await read('privacy',privacy)).jpeg,jpeg);
  assert.equal((await action('privacy',10209,'delete',8,{},privacy)).deleted,true);assert.equal((await action('privacy',10209,'delete',8,{},privacy)).replayed,true);
  assert.deepEqual((await list('privacy',privacy)).items,[]);await assert.rejects(read('privacy',privacy));
  await assert.rejects(f.db.query('select * from app_private.progress_photos_v1'));
  await f.db.exec(`reset role;update public.client_users set revoked_at=null,linked_at=linked_at+interval '1 second' where user_id='${id(4)}';`);
  const erased=(await f.db.query<{jpeg:null;captured_on:null;pose:null;thread_id:null;deleted:boolean}>('select jpeg,captured_on,pose,thread_id,deleted from app_private.progress_photos_v1 where id=$1',[pid])).rows[0];
  assert.deepEqual(erased,{jpeg:null,captured_on:null,pose:null,thread_id:null,deleted:true});
  await login(f,4,0);assert.deepEqual((await list()).items,[]);await assert.rejects(action('student',10210,'create',0,body));
  await f.db.exec('reset role;set role anon');await assert.rejects(list('privacy',privacy));
 }finally{await f.db.close();}
});

test('Business commercial catalogue preserves agreed prices and terms, prevents overlaps and isolates manager authority',async()=>{
 const {parseBusinessPage,serviceEnd}=await import('../lib/business-management');
 const f=await fixture(),org=id(10),client=id(100),owner=id(1),today=businessToday(),sid=id(10300),aid=id(10301),next=id(10302);
 const rpc=async(name:string,args:unknown[]=[],p:unknown[]=[org,owner])=>(await f.db.query<{x:any}>('select aura_business_'+name+'_v1('+[...p,...args].map((_,i)=>'$'+(i+1)).join(',')+') x',[...p,...args])).rows[0].x;
 const read=(who=owner,selected:string|null=client,o=org)=>rpc('read',['',selected,null],[o,who]);
 const action=(eid:string,n:number,op:string,rev:number,b:unknown,who=owner)=>rpc('action',[eid,id(n),op,rev,JSON.stringify(b)],[org,who]);
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  await f.db.exec('begin;'+await readFile(new URL('../supabase/review/business-management-v1.sql',import.meta.url),'utf8')+'commit;');
  await f.db.exec(`insert into auth.mfa_factors(user_id,status,factor_type) values('${id(1)}','verified','totp'),('${id(2)}','verified','totp'),('${id(3)}','verified','totp'),('${id(5)}','verified','totp');`);
  await login(f,1,86400);await assert.rejects(read());await login(f,1,0);
  assert.equal(parseBusinessPage(await read(),org,client,null).services.length,0);
  const service={name:'Synthetic service',priceCents:4900,months:1,active:true};
  assert.equal((await action(sid,10303,'service',0,service)).revision,1);
  assert.equal((await action(sid,10303,'service',0,service)).replayed,true);
  await assert.rejects(action(sid,10303,'service',0,{...service,priceCents:5000}));
  const agreement={clientId:client,serviceId:sid,serviceRevision:1,startsOn:today};
  await assert.rejects(action(aid,10304,'agreement',0,{...agreement,clientId:id(200)}));
  assert.equal((await action(aid,10304,'agreement',0,agreement)).revision,1);
  await assert.rejects(action(id(10309),10305,'agreement',0,agreement));
  await action(sid,10306,'service',1,{...service,priceCents:6900});
  let p=parseBusinessPage(await read(),org,client,null);assert.equal(p.services[0].priceCents,6900);assert.equal(p.agreements[0].priceCents,4900);assert.equal(p.agreements[0].endsBefore,serviceEnd(today,1));assert.equal(p.summary.contractedCents,4900);assert.equal(p.summary.active,1);
  await assert.rejects(action(next,10307,'agreement',0,{...agreement,startsOn:p.agreements[0].endsBefore}));
  assert.equal((await action(next,10307,'agreement',0,{...agreement,serviceRevision:2,startsOn:p.agreements[0].endsBefore})).revision,1);
  p=parseBusinessPage(await read(),org,client,null);assert.equal(p.summary.scheduled,1);assert.equal(p.summary.renewals,0);assert.equal(p.agreements.find(x=>x.id===next)?.priceCents,6900);
  await login(f,3,0);assert.equal((await read(id(3))).canManage,false);await assert.rejects(action(sid,10308,'service',2,service,id(3)));
  await login(f,2,0);await assert.rejects(read(id(2)));await login(f,4,0);await assert.rejects(read(id(4)));
  await login(f,5,0);await assert.rejects(read(id(5)));assert.equal((await read(id(5),id(200),id(20))).services.length,0);
  await login(f,1,0);await assert.rejects(read(owner,id(200)));assert.equal((await action(aid,10308,'cancel',1,{})).revision,2);assert.equal((await action(aid,10308,'cancel',1,{})).replayed,true);
  p=parseBusinessPage(await read(),org,client,null);assert.equal(p.summary.active,0);assert.equal(p.summary.cancelled,1);assert.equal(p.summary.contractedCents,0);assert.equal(p.summary.scheduled,1);
  await action(sid,10310,'service',2,{...service,active:false});
  await assert.rejects(action(id(10311),10312,'agreement',0,{...agreement,serviceRevision:3}));
  await assert.rejects(f.db.query('select * from app_private.business_services_v1'));await assert.rejects(f.db.query('select * from app_private.business_agreements_v1'));
  await f.db.exec('reset role;set role anon');await assert.rejects(read());
 }finally{await f.db.close();}
});

test('Finance explicit obligation, partial receipts, exact replay, correction and void preserve scope and history',async()=>{
 const {parseFinancePage}=await import('../lib/finance-ledger');
 const {addDays}=await import('../lib/care');
 const f=await fixture(),org=id(10),client=id(100),owner=id(1),today=businessToday(),sid=id(10400),aid=id(10401),other=id(10402);
 const rpc=async(name:string,args:unknown[]=[],p:unknown[]=[org,owner])=>(await f.db.query<{x:any}>('select '+name+'('+[...p,...args].map((_,i)=>'$'+(i+1)).join(',')+') x',[...p,...args])).rows[0].x;
 const business=(eid:string,n:number,op:string,rev:number,b:unknown)=>rpc('aura_business_action_v1',[eid,id(n),op,rev,JSON.stringify(b)]);
 const read=(who=owner,selected:string|null=aid,c:string|null=client,o=org)=>rpc('aura_finance_read_v1',['',c,null,selected],[o,who]);
 const action=(n:number,op:string,rev:number,b:unknown,who=owner,agreement=aid)=>rpc('aura_finance_action_v1',[agreement,id(n),op,rev,JSON.stringify(b)],[org,who]);
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  for(const name of ['business-management-v1.sql','finance-ledger-v1.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8')+'commit;');
  await f.db.exec(`insert into auth.mfa_factors(user_id,status,factor_type) values('${id(1)}','verified','totp'),('${id(2)}','verified','totp'),('${id(3)}','verified','totp'),('${id(5)}','verified','totp');`);
  await login(f,1,0);await business(sid,10403,'service',0,{name:'Synthetic service',priceCents:4900,months:1,active:true});
  await business(aid,10404,'agreement',0,{clientId:client,serviceId:sid,serviceRevision:1,startsOn:today});
  await business(other,10405,'agreement',0,{clientId:id(101),serviceId:sid,serviceRevision:1,startsOn:today});
  let p=parseFinancePage(await read(),org,client,null,aid);assert.equal(p.obligations.length,0);assert.equal(p.summary.unassessed,2);assert.equal(p.summary.outstandingCents,0);
  const due={dueOn:addDays(today,-1)},receipt={amountCents:2000,receivedOn:today,method:'transfer'};
  await assert.rejects(action(10406,'receipt',0,receipt));
  assert.equal((await action(10407,'open',0,due)).revision,1);assert.equal((await action(10407,'open',0,due)).replayed,true);
  await assert.rejects(action(10407,'open',0,{dueOn:today}));
  await assert.rejects(action(10408,'receipt',1,{...receipt,amountCents:4901}));await assert.rejects(action(10408,'receipt',1,{...receipt,receivedOn:addDays(today,1)}));
  assert.equal((await action(10408,'receipt',1,receipt)).revision,2);assert.equal((await action(10408,'receipt',1,receipt)).replayed,true);
  await assert.rejects(action(10409,'receipt',1,receipt));await assert.rejects(action(10409,'void',2,{reason:'Incorrect'}));
  p=parseFinancePage(await read(),org,client,null,aid);assert.equal(p.summary.receivedCents,2000);assert.equal(p.summary.outstandingCents,2900);assert.equal(p.summary.overdueCents,2900);
  await action(10409,'receipt',2,{...receipt,amountCents:2900,method:'mbway'});
  p=parseFinancePage(await read(),org,client,null,aid);assert.equal(p.summary.outstandingCents,0);assert.equal(p.entries.length,2);
  await action(10410,'reverse',3,{entryId:id(10408),reason:'Incorrect registration'});
  await assert.rejects(action(10411,'reverse',4,{entryId:id(10408),reason:'Already corrected'}));
  p=parseFinancePage(await read(),org,client,null,aid);assert.equal(p.summary.receivedCents,2900);assert.equal(p.summary.outstandingCents,2000);assert.equal(p.entries[2].amountCents,-2000);
  await business(aid,10412,'cancel',1,{});p=parseFinancePage(await read(),org,client,null,aid);assert.equal(p.summary.outstandingCents,2000);
  await login(f,3,0);assert.equal((await read(id(3))).business.canManage,false);await assert.rejects(action(10413,'reverse',4,{entryId:id(10409),reason:'No access'},id(3)));
  await login(f,2,0);await assert.rejects(read(id(2)));await login(f,4,0);await assert.rejects(read(id(4)));
  await login(f,5,0);await assert.rejects(read(id(5)));assert.equal((await read(id(5),null,null,id(20))).summary.outstandingCents,0);
  await login(f,1,86400);await assert.rejects(read());await login(f,1,0);await assert.rejects(read(owner,other,client));
  await action(10413,'reverse',4,{entryId:id(10409),reason:'Incorrect second record'});
  assert.equal((await action(10414,'void',5,{reason:'Incorrect obligation'})).revision,6);assert.equal((await action(10414,'void',5,{reason:'Incorrect obligation'})).replayed,true);
  p=parseFinancePage(await read(),org,client,null,aid);assert.equal(p.obligations[0].voided,true);assert.equal(p.entries.length,5);assert.equal(p.summary.assessedCents,0);assert.equal(p.summary.receivedCents,0);assert.equal(p.summary.outstandingCents,0);
  await assert.rejects(action(10415,'receipt',6,receipt));await assert.rejects(action(10415,'open',6,due));
  await assert.rejects(f.db.query('select * from app_private.finance_entries_v1'));await assert.rejects(f.db.query('select * from app_private.finance_obligations_v1'));
  await f.db.exec('reset role;set role anon');await assert.rejects(read());
 }finally{await f.db.close();}
});

test('CRM exact contact, manual followup, immutable proposal, explicit conversion, suspension and erasure',async()=>{
 const {parseCrmPage}=await import('../lib/crm-opportunities');
 const {addDays}=await import('../lib/care');
 const f=await fixture(),org=id(10),client=id(100),owner=id(1),today=businessToday(),sid=id(10500),aid=id(10501),lead=id(10502),other=id(10503);
 const rpc=async(name:string,args:unknown[]=[],p:unknown[]=[org,owner])=>(await f.db.query<{x:any}>('select '+name+'('+[...p,...args].map((_,i)=>'$'+(i+1)).join(',')+') x',[...p,...args])).rows[0].x;
 const business=(eid:string,n:number,op:string,rev:number,b:unknown)=>rpc('aura_business_action_v1',[eid,id(n),op,rev,JSON.stringify(b)]);
 const read=(who=owner,selected:string|null=lead,c:string|null=client,o=org,filter='all')=>rpc('aura_crm_read_v1',['',filter,null,selected,'',c,null],[o,who]);
 const action=(n:number,op:string,rev:number,b:unknown,who=owner,lid=lead)=>rpc('aura_crm_action_v1',[lid,id(n),op,rev,JSON.stringify(b)],[org,who]);
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  for(const name of ['business-management-v1.sql','crm-opportunities-v1.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8')+'commit;');
  await f.db.exec(`insert into auth.mfa_factors(user_id,status,factor_type) values('${id(1)}','verified','totp'),('${id(2)}','verified','totp'),('${id(3)}','verified','totp'),('${id(5)}','verified','totp');`);
  await login(f,1,0);await business(sid,10504,'service',0,{name:'Synthetic service',priceCents:4900,months:1,active:true});
  await business(aid,10505,'agreement',0,{clientId:client,serviceId:sid,serviceRevision:1,startsOn:today});
  const contact={name:'Synthetic prospect',channel:'email',contact:'example@example.invalid',source:'website'};
  await assert.rejects(action(10506,'create',0,{...contact,contact:'not-an-email'}));
  assert.equal((await action(10506,'create',0,contact)).revision,1);assert.equal((await action(10506,'create',0,contact)).replayed,true);
  await assert.rejects(action(10506,'create',0,{...contact,name:'Changed'}));
  let p=parseCrmPage(await read(),org,null,lead,client,null);assert.equal(p.items[0].contact,null);assert.equal(p.selected?.contact?.value,contact.contact);
  assert.ok(!JSON.stringify(p.items).includes(contact.contact));assert.equal(p.summary.new,1);
  await assert.rejects(action(10507,'proposal',1,{serviceId:sid,serviceRevision:1}));await assert.rejects(action(10507,'win',1,{agreementId:aid}));
  await action(10507,'contact',1,{});await assert.rejects(action(10508,'schedule',2,{day:addDays(today,-1)}));
  await action(10508,'schedule',2,{day:today});assert.equal((await read(owner,lead,client,org,'due')).summary.due,1);
  await action(10509,'proposal',3,{serviceId:sid,serviceRevision:1});
  await business(sid,10510,'service',1,{name:'Synthetic service',priceCents:6900,months:1,active:true});
  p=parseCrmPage(await read(),org,null,lead,client,null);assert.equal(p.selected?.proposal?.priceCents,4900);assert.equal(p.business.services[0].priceCents,6900);
  await assert.rejects(action(10511,'proposal',4,{serviceId:sid,serviceRevision:1}));await assert.rejects(action(10511,'win',4,{agreementId:id(999)}));
  await action(10511,'win',4,{agreementId:aid});p=parseCrmPage(await read(),org,null,lead,client,null);assert.equal(p.selected?.stage,'won');assert.equal(p.summary.due,0);assert.equal(p.summary.won,1);
  await assert.rejects(action(10512,'erase',5,{}));
  await action(10512,'create',0,{...contact,name:'Other synthetic prospect'},owner,other);await action(10513,'contact',1,{},owner,other);await action(10514,'proposal',2,{serviceId:sid,serviceRevision:2},owner,other);
  await assert.rejects(action(10515,'win',3,{agreementId:aid},owner,other));
  await action(10515,'schedule',3,{day:today},owner,other);await action(10516,'stop',4,{},owner,other);await assert.rejects(action(10517,'schedule',5,{day:today},owner,other));
  assert.equal((await read(owner,other)).summary.due,0);await action(10517,'lose',5,{reason:'withdrawn'},owner,other);
  await login(f,3,0);assert.equal((await read(id(3))).business.canManage,false);await assert.rejects(action(10518,'erase',6,{},id(3),other));
  await login(f,2,0);await assert.rejects(read(id(2)));await login(f,4,0);await assert.rejects(read(id(4)));
  await login(f,5,0);await assert.rejects(read(id(5)));assert.equal((await read(id(5),null,null,id(20))).summary.won,0);
  await login(f,1,86400);await assert.rejects(read());await login(f,1,0);
  assert.equal((await action(10518,'erase',6,{},owner,other)).revision,7);assert.equal((await action(10518,'erase',6,{},owner,other)).replayed,true);
  await assert.rejects(read(owner,other));assert.equal((await read(owner,null)).summary.lost,0);
  await assert.rejects(f.db.query('select * from app_private.crm_leads_v1'));await assert.rejects(f.db.query('select * from app_private.crm_events_v1'));
  await f.db.exec('reset role');const erased=(await f.db.query<{name:null;contact:null;service_id:null;erased:boolean}>('select name,contact,service_id,erased from app_private.crm_leads_v1 where id=$1',[other])).rows[0];assert.deepEqual(erased,{name:null,contact:null,service_id:null,erased:true});
  await f.db.exec('set role anon');await assert.rejects(read());
 }finally{await f.db.close();}
});

test('Analytics aggregates retained cohorts, distinct active clients, consecutive terms and corrected receipts without exposing identities',async()=>{
 const {parseAnalytics,ratio}=await import('../lib/business-analytics');
 const {serviceEnd}=await import('../lib/business-management');
 const {addDays}=await import('../lib/care');
 const f=await fixture(),org=id(10),owner=id(1),client=id(100),today=businessToday(),sid=id(10600),sid2=id(10601),old=id(10602),next=id(10603),parallel=id(10604),cancelled=id(10605);
 const start=addDays(today,-45),end=serviceEnd(start,1),finish=serviceEnd(end,1);
 const rpc=async(name:string,args:unknown[]=[],p:unknown[]=[org,owner])=>(await f.db.query<{x:any}>('select '+name+'('+[...p,...args].map((_,i)=>'$'+(i+1)).join(',')+') x',[...p,...args])).rows[0].x;
 const read=(days=30,who=owner,o=org)=>rpc('aura_analytics_business_v1',[days],[o,who]);
 const business=(eid:string,n:number,op:string,rev:number,b:unknown)=>rpc('aura_business_action_v1',[eid,id(n),op,rev,JSON.stringify(b)]);
 const crm=(lid:string,n:number,op:string,rev:number,b:unknown)=>rpc('aura_crm_action_v1',[lid,id(n),op,rev,JSON.stringify(b)]);
 const finance=(aid:string,n:number,op:string,rev:number,b:unknown)=>rpc('aura_finance_action_v1',[aid,id(n),op,rev,JSON.stringify(b)]);
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  for(const name of ['business-management-v1.sql','finance-ledger-v1.sql','crm-opportunities-v1.sql','business-analytics-v1.sql'])await f.db.exec('begin;'+await readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8')+'commit;');
  await f.db.exec(`insert into auth.mfa_factors(user_id,status,factor_type) values('${id(1)}','verified','totp'),('${id(2)}','verified','totp'),('${id(3)}','verified','totp'),('${id(5)}','verified','totp');`);
  await login(f,1,0);const zero=parseAnalytics(await read(),org,30);assert.equal(zero.buckets.length,5);assert.equal(ratio(zero.cohort.won,zero.cohort.total),null);assert.equal(zero.finance.outstandingCents,0);
  await business(sid,10610,'service',0,{name:'Synthetic service',priceCents:4900,months:1,active:true});
  await business(sid2,10611,'service',0,{name:'Parallel service',priceCents:2900,months:1,active:true});
  // Historical records in the disposable fixture only; normal business RPC does not backdate starts.
  await f.db.exec('reset role');
  for(const [aid,s,from,to,price,name] of [[old,sid,start,end,4900,'Synthetic service'],[next,sid,end,finish,4900,'Synthetic service'],[parallel,sid2,today,serviceEnd(today,1),2900,'Parallel service']] as const){
   await f.db.query("insert into app_private.business_agreements_v1(id,organization_id,client_id,service_id,service_name,price_cents,months,starts_on,ends_before,revision,created_at) values($1,$2,$3,$4,$5,$6,1,$7,$8,1,($7::date+time '12:00') at time zone 'Europe/Lisbon')",[aid,org,client,s,name,price,from,to]);
  }
  await login(f,1,0);
  await business(cancelled,10612,'agreement',0,{clientId:id(101),serviceId:sid,serviceRevision:1,startsOn:addDays(today,1)});
  await business(cancelled,10613,'cancel',1,{});
  const lead=id(10620),lost=id(10621),prior=id(10622),erased=id(10623),contact={name:'Synthetic prospect',channel:'email',contact:'example@example.invalid',source:'website'};
  await crm(lead,10630,'create',0,contact);await crm(lead,10631,'contact',1,{});await crm(lead,10632,'proposal',2,{serviceId:sid,serviceRevision:1});await crm(lead,10633,'win',3,{agreementId:next});
  await crm(lost,10634,'create',0,{...contact,source:'referral'});await crm(lost,10635,'lose',1,{reason:'price'});
  await crm(prior,10636,'create',0,{...contact,source:'social'});
  await crm(erased,10637,'create',0,contact);await crm(erased,10638,'erase',1,{});
  await f.db.exec('reset role');await f.db.query("update app_private.crm_leads_v1 set created_at=($2::date+time '12:00') at time zone 'Europe/Lisbon' where id=$1",[prior,addDays(today,-40)]);
  await login(f,1,0);
  await finance(next,10640,'open',0,{dueOn:addDays(today,-1)});
  await finance(next,10641,'receipt',1,{amountCents:2000,receivedOn:today,method:'transfer'});
  await finance(next,10642,'receipt',2,{amountCents:1000,receivedOn:addDays(today,-40),method:'cash'});
  await finance(next,10643,'receipt',3,{amountCents:500,receivedOn:addDays(today,-2),method:'mbway'});
  await finance(next,10644,'reverse',4,{entryId:id(10643),reason:'Incorrect record'});
  const p=parseAnalytics(await read(),org,30);
  assert.equal(p.cohort.total,2);assert.equal(p.cohort.won,1);assert.equal(p.cohort.lost,1);assert.equal(p.cohort.sources.referral,1);assert.equal(p.cohort.losses.price,1);assert.equal(ratio(p.cohort.won,p.cohort.total),0.5);
  assert.deepEqual(p.membership,{activeClients:1,activeAgreements:2,starts:2,cancellations:1,eligibleRenewals:1,renewed:1});
  assert.deepEqual(p.finance,{assessedCents:4900,receivedCents:3000,outstandingCents:1900,overdueCents:1900,periodReceivedCents:2000});
  assert.equal(p.buckets.at(-1)?.activeClients,1);
  const extended=parseAnalytics(await read(90),org,90);assert.equal(extended.cohort.total,3);assert.equal(extended.membership.starts,3);assert.equal(extended.finance.periodReceivedCents,3000);assert.equal(extended.buckets.length,13);
  for(const secret of [client,sid,next,contact.name,contact.contact,'Synthetic service','Incorrect record'])assert.ok(!JSON.stringify(extended).includes(secret));
  // Disposable fixture: 6,000 retained synthetic prospects split across tenants,
  // with 120 Lisbon calendar days and records at both edges of each day.
  await f.db.exec('reset role');
  await f.db.query(`insert into app_private.crm_leads_v1(id,organization_id,name,channel,source,stage,revision,created_at)
   select gen_random_uuid(),case when g<=3000 then $1::uuid else $2::uuid end,'Synthetic prospect','other','website','new',1,
    (($3::date-(g%120)::integer)::timestamp+case when g%2=0 then interval '0 seconds' else interval '23 hours 59 minutes 59 seconds' end) at time zone 'Europe/Lisbon'
   from generate_series(1,6000) g`,[org,id(20),today]);
  // Use an independently stated expected count rather than the optimized projection.
  const baseline=async(days:number)=>(await f.db.query<{day:string;n:number}>(`select ((created_at at time zone 'Europe/Lisbon')::date)::text as "day",count(*)::int n
   from app_private.crm_leads_v1 where organization_id=$1 and not erased and (created_at at time zone 'Europe/Lisbon')::date between $2::date-($3::int-1) and $2::date group by 1 order by 1`,[org,today,days])).rows;
  const counts30=await baseline(30),counts90=await baseline(90);
  await f.db.exec('analyze app_private.crm_leads_v1');
  const plan=async()=>{
   const q=await f.db.query<{['QUERY PLAN']:unknown}>(`explain (format json) select count(*) from app_private.crm_leads_v1 where organization_id=$1 and not erased and created_at>=($2::date::timestamp at time zone 'Europe/Lisbon') and created_at<(($2::date+1)::timestamp at time zone 'Europe/Lisbon')`,[org,today]);
   const value=q.rows[0]['QUERY PLAN'];const parsed=typeof value==='string'?JSON.parse(value):value;
   const root=parsed[0].Plan;return {estimatedCost:Number(root['Total Cost']),mentionsCandidateIndex:JSON.stringify(root).includes('aura_perf_crm_retained_created_v1')};
  };
  const beforeIndex=await plan();
  const indexSql=await readFile(new URL('../supabase/review/performance-indexes-v1.sql',import.meta.url),'utf8');
  const crmIndex=indexSql.split('\n').find(line=>line.startsWith('create index aura_perf_crm_retained_created_v1 '));assert.ok(crmIndex);await f.db.exec(crmIndex);
  await f.db.exec('analyze app_private.crm_leads_v1');
  const afterIndex=await plan();assert.ok(Number.isFinite(beforeIndex.estimatedCost)&&Number.isFinite(afterIndex.estimatedCost));
  console.log(JSON.stringify({scope:'disposable-crm-query-plan',beforeIndex,afterIndex}));
  await login(f,1,0);
  for(const [days,counts] of [[30,counts30],[90,counts90]] as const){
   const times:number[]=[];
   for(let i=0;i<5;i++){
    const t=performance.now();const actual=parseAnalytics(await read(days),org,days);times.push(performance.now()-t);
    assert.equal(actual.cohort.total,counts.reduce((s,row)=>s+row.n,0));
    for(const bucket of actual.buckets)assert.equal(bucket.leads,counts.filter(row=>row.day>=bucket.from&&row.day<=bucket.to).reduce((s,row)=>s+row.n,0));
    assert.deepEqual(actual.finance,{...p.finance,periodReceivedCents:days===30?2000:3000});
   }
   times.sort((a,b)=>a-b);
   console.log(JSON.stringify({scope:'disposable-analytics-smoke',rows:6000,days,iterations:times.length,medianMs:Math.round(times[2]),maxMs:Math.round(times[4])}));
  }
  // Return to the small baseline for the existing role/tenant assertions.
  await f.db.exec("reset role;delete from app_private.crm_leads_v1 where name='Synthetic prospect' and channel='other';");
  await login(f,1,0);

  await assert.rejects(read(31));await login(f,3,0);assert.deepEqual(parseAnalytics(await read(30,id(3)),org,30),p);
  await login(f,2,0);await assert.rejects(read(30,id(2)));await login(f,4,0);await assert.rejects(read(30,id(4)));
  await login(f,5,0);await assert.rejects(read(30,id(5)));assert.equal(parseAnalytics(await read(30,id(5),id(20)),id(20),30).cohort.total,0);
  await login(f,1,86400);await assert.rejects(read());await f.db.exec('reset role;set role anon');await assert.rejects(read());
 }finally{await f.db.close();}
});

test('Integrated release rehearsal: all 22 candidate SQL sources coexist; effective ACL and live-session boundaries',async()=>{
 const {createHash}=await import('node:crypto');
 const inventory=JSON.parse(await readFile(new URL('../docs/review/aura-release-inventory.json',import.meta.url),'utf8')) as {version:number;scope:string;sources:{file:string;blobSha:string}[];tables:string[];functions:string[];authenticatedFunctions:string[]};
 assert.equal(inventory.version,1);assert.equal(inventory.scope,'disposable-review-only');
 assert.equal(inventory.sources.length,22);assert.equal(inventory.tables.length,29);assert.equal(inventory.functions.length,136);assert.equal(inventory.authenticatedFunctions.length,90);
 const f=await fixture(),org=id(10),client=id(100),owner=id(1),student=id(4),today=businessToday();
 const rpc=async(name:string,args:unknown[])=>(await f.db.query<{x:unknown}>('select '+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') x',args)).rows[0].x;
 try{
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  const baselineTables=(await f.db.query<{name:string}>("select n.nspname||'.'||c.relname name from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','app_private') and c.relkind in ('r','p','v','m','f')")).rows.map(x=>x.name);
  const baselineFunctions=(await f.db.query<{name:string;signature:string}>("select n.nspname||'.'||p.proname name,pg_get_function_identity_arguments(p.oid) signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app_private')")).rows;
  for(const s of inventory.sources){
   assert.match(s.file,/^[a-z0-9-]+-v1\.sql$/);const bytes=await readFile(new URL('../supabase/review/'+s.file,import.meta.url));
   // Git blob identity, not a claim that the file has been independently audited.
   assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),s.blobSha,s.file);
   await f.db.exec('begin;'+bytes.toString('utf8')+'commit;');
  }
  const tables=(await f.db.query<{name:string;rls:boolean;anon:boolean;authenticated:boolean}>(`select n.nspname||'.'||c.relname name,c.relrowsecurity rls,
    (has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')) anon,
    (has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')) authenticated
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','app_private') and c.relkind in ('r','p','v','m','f')`)).rows.filter(x=>!baselineTables.includes(x.name));
  assert.deepEqual(tables.map(t=>t.name).sort(),inventory.tables);
  const performanceIndexes=(await f.db.query<{name:string;valid:boolean}>(`select c.relname name,i.indisvalid valid from pg_index i join pg_class c on c.oid=i.indexrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='app_private' and c.relname like 'aura_perf_%' order by c.relname`)).rows;
  assert.deepEqual(performanceIndexes.map(i=>i.name),['aura_perf_checkin_student_v1','aura_perf_crm_retained_created_v1','aura_perf_photo_owner_history_v1','aura_perf_publication_recipient_v1','aura_perf_recovery_owner_v1','aura_perf_thread_student_v1','aura_perf_training_student_v1']);
  assert.ok(performanceIndexes.every(i=>i.valid));

  for(const t of tables){assert.ok(t.rls,t.name+' requires RLS');assert.equal(t.anon,false,t.name+' anonymous raw access');assert.equal(t.authenticated,false,t.name+' authenticated raw access');}
  const functions=(await f.db.query<{name:string;signature:string;definer:boolean;config:string|null;anon:boolean;authenticated:boolean}>(`select n.nspname||'.'||p.proname name,pg_get_function_identity_arguments(p.oid) signature,p.prosecdef definer,array_to_string(p.proconfig,',') config,
    has_function_privilege('anon',p.oid,'EXECUTE') anon,has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app_private')`)).rows.filter(x=>!baselineFunctions.some(b=>b.name===x.name&&b.signature===x.signature));
  assert.deepEqual(functions.map(x=>x.name).sort(),inventory.functions);
  for(const x of functions){
   assert.equal(x.anon,false,x.name+' anonymous execute');
   assert.equal(x.authenticated,inventory.authenticatedFunctions.includes(x.name),x.name+' effective execute');
   assert.ok(x.config?.split(',').some(v=>v==='search_path=""'||v==='search_path='),x.name+' fixed search path');
   if(x.name.startsWith('public.'))assert.equal(x.definer,false,x.name+' public invoker');
  }
  await f.db.exec(`insert into auth.mfa_factors(user_id,status,factor_type) values('${owner}','verified','totp');`);
  const studentCalls:[string,unknown[]][]=[
   ['aura_student_training_plans_v1',[org,client,student]],
   ['aura_student_recovery_day_v1',[org,client,student,today]],
   ['aura_student_shared_results_v1',[org,client,student]],
   ['aura_connect_list_v1',[org,client,student,'student']],
   ['aura_checkin_list_v1',[org,client,student,'student',null]],
   ['aura_progress_list_v1',[org,client,student,'student']]
  ];
  const managerCalls:[string,unknown[]][]=[
   ['aura_business_read_v1',[org,owner,'',null,null]],
   ['aura_finance_read_v1',[org,owner,'',null,null,null]],
   ['aura_crm_read_v1',[org,owner,'','all',null,null,'',null,null]],
   ['aura_analytics_business_v1',[org,owner,30]]
  ];
  await login(f,4,0);for(const [name,args] of studentCalls)await rpc(name,args);
  const {parseOwnRecords}=await import('../lib/privacy-own-records');
  const recoveryBody={contractVersion:1,scaleVersion:'aura-recovery-2026-12-09-v1',scope:{organizationId:org,clientId:client},day:today,sleepMinutes:420,napMinutes:null,sleepQuality:null,fatigue:null,soreness:null,recovery:null};
  await rpc('aura_student_recovery_write_v1',[org,client,student,today,0,id(10800),JSON.stringify(recoveryBody)]);
  await f.db.exec(`reset role;insert into public.client_assignments values('${org}','${client}','${id(2)}') on conflict do nothing;insert into public.staff_capabilities values('${org}','${id(2)}','followup',true) on conflict(organization_id,user_id,module) do update set can_write=true;insert into auth.mfa_factors(user_id,status,factor_type) values('${id(2)}','verified','totp');`);
  await login(f,2,0);
  const contact=await rpc('aura_connect_list_v1',[org,client,id(2),'staff']) as {recipient:{userId:string;linkedAt:string}};
  const tid=id(10801);
  await rpc('aura_connect_open_v1',[org,client,id(2),tid,contact.recipient.userId,contact.recipient.linkedAt,'Synthetic coach']);
  await login(f,4,0);await rpc('aura_connect_send_v1',[org,client,student,'student',tid,id(10802),'general','Own synthetic message']);
  await login(f,2,0);await rpc('aura_connect_send_v1',[org,client,id(2),'staff',tid,id(10803),'general','Third party synthetic reply']);
  const checkinId=id(10805),answers={training:4,nutrition:null,energy:3,satisfaction:null,note:'Own synthetic check-in'};
  await rpc('aura_checkin_action_v1',[org,client,id(2),'staff',checkinId,id(10806),'invite',0,JSON.stringify({recipient:contact.recipient.userId,linkedAt:contact.recipient.linkedAt,professionalLabel:'Synthetic coach',opensOn:today,dueOn:today})]);
  await login(f,4,0);await rpc('aura_checkin_action_v1',[org,client,student,'student',checkinId,id(10807),'submit',1,JSON.stringify(answers)]);
  await login(f,2,0);await rpc('aura_checkin_action_v1',[org,client,id(2),'staff',checkinId,id(10808),'review',2,JSON.stringify('Third party synthetic review')]);


  const {parseTrainingPlan,trainingSlots}=await import('../lib/training-contract');
  const {trainingCatalogVersion}=await import('../lib/training-catalog');
  const planId=id(10810),scope={organizationId:org,clientId:client};
  const plan=parseTrainingPlan({contractVersion:1,catalogVersion:trainingCatalogVersion,scope,planId,revision:1,title:'Third party synthetic plan',from:'2000-01-01',to:'2100-12-31',sessions:[{id:id(10811),title:'Synthetic session',blocks:[{id:id(10812),title:'Synthetic block',kind:'single',rounds:1,restSeconds:90,items:[{id:id(10813),exerciseId:'squat',mode:'reps',counting:'total',target:{min:8,max:12},loadKg:5,rir:2}]}]}]});
  await f.db.exec(`reset role;insert into app_private.training_capabilities_v1 values('${org}','${id(2)}',true);`);
  await login(f,2,0);
  await rpc('aura_professional_training_write_v1',[org,client,id(2),planId,id(10814),'save-draft',0,JSON.stringify(plan)]);
  await rpc('aura_professional_training_write_v1',[org,client,id(2),planId,id(10815),'publish',1,JSON.stringify({recipientUserId:student})]);
  const execution={contractVersion:1,scope,requestId:id(10816),planId,planRevision:1,sessionId:id(10811),performedOn:today,outcome:'completed',note:null,results:trainingSlots(plan.sessions[0]).map(s=>({...s,status:'performed',amount:9,loadKg:5,rir:2}))};
  await login(f,4,0);await rpc('aura_student_training_record_v1',[org,client,student,planId,id(10816),2,JSON.stringify(execution)]);
  await login(f,2,0);await rpc('aura_professional_training_write_v1',[org,client,id(2),planId,id(10817),'review',null,JSON.stringify({executionId:id(10816),feedback:'Third party training feedback'})]);
  await login(f,8,0);await rpc('aura_student_recovery_write_v1',[org,id(101),id(8),today,0,id(10804),JSON.stringify({...recoveryBody,scope:{organizationId:org,clientId:id(101)},sleepMinutes:999})]);
  await assert.rejects(rpc('aura_privacy_own_records_v1',[student]));
  await login(f,4,0);
  const own=()=>rpc('aura_privacy_own_records_v1',[student]).then(x=>parseOwnRecords(x,student));
  const result=await own();assert.deepEqual(result.counts,{recovery:1,training:1,messages:1,checkins:1});assert.deepEqual(result.data.recovery[0].body,recoveryBody);assert.deepEqual(result.data.training[0].body,execution);assert.ok(!JSON.stringify(result).includes('Third party training feedback'));assert.ok(!JSON.stringify(result).includes('Third party synthetic plan'));assert.equal(result.data.messages[0].body,'Own synthetic message');assert.deepEqual(result.data.checkins[0].answers,answers);assert.ok(!JSON.stringify(result).includes('Third party synthetic review'));assert.ok(!JSON.stringify(result).includes('Third party synthetic reply'));assert.ok(!JSON.stringify(result).includes(id(8)));assert.equal(result.completeAccountExport,false);
  await f.db.exec(`reset role;update public.client_users set revoked_at=now() where organization_id='${org}' and client_id='${client}' and user_id='${student}';`);
  await login(f,4,0);assert.deepEqual((await own()).counts,result.counts);await assert.rejects(rpc('aura_student_recovery_day_v1',[org,client,student,today]));
  const {parsePrivacyCases}=await import('../lib/privacy-cases');
  const caseId=id(10900),erasureId=id(10901);
  const cases=(actor=student,o:string|null=null,selected:string|null=null)=>rpc('aura_privacy_cases_read_v1',[actor,o,null,selected]);
  const act=(actor:string,manager:boolean,cid:string,n:number,expected:number,op:string,b:unknown,o=org)=>rpc('aura_privacy_case_action_v1',[actor,o,manager,cid,id(n),expected,op,JSON.stringify(b)]) as Promise<{id:string;requestId:string;revision:number;replayed:boolean}>;
  // Former participant can file a verified case without an active link.
  const initial=parsePrivacyCases(await cases(),null,null,null);assert.ok(initial.organizations.some(x=>x.id===org));
  await assert.rejects(act(student,false,caseId,10902,0,'create',{kind:'export'},id(20)));
  assert.equal((await act(student,false,caseId,10902,0,'create',{kind:'export'})).revision,1);
  assert.equal((await act(student,false,caseId,10902,0,'create',{kind:'export'})).replayed,true);
  await assert.rejects(act(student,false,caseId,10902,0,'create',{kind:'erasure'}));
  await assert.rejects(act(student,false,id(10903),10904,0,'create',{kind:'export'}));
  await assert.rejects(act(student,false,caseId,10904,1,'respond',{outcome:'provided',reference:'case_123'}));
  await act(student,false,erasureId,10905,0,'create',{kind:'erasure'});
  const {parseErasurePreview,parseConsentHistory}=await import('../lib/privacy-data-lifecycle');
  const preview=(actor=owner,o=org,cid=erasureId,revision=2)=>rpc('aura_privacy_erasure_preview_v1',[o,actor,cid,revision]);
  const consent=(actor=student)=>rpc('aura_privacy_consent_history_v1',[actor,null]);
  // Use historical self-recorded declarations in the disposable fixture only.
  await f.db.exec(`reset role;insert into app_private.consent_records(organization_id,client_id,actor_id,purpose,document_version,accepted) values('${org}','${client}','${student}','progress_photos','fixture-v1',true),('${org}','${client}','${student}','progress_photos','fixture-v1',false),('${org}','${id(101)}','${id(8)}','optional_notifications','foreign-fixture',true);`);
  await login(f,4,0);const declarations=parseConsentHistory(await consent(),student,null);assert.equal(declarations.items.length,2);assert.equal(declarations.items.filter(e=>e.accepted).length,1);assert.ok(declarations.items.every(e=>e.documentVersion==='fixture-v1'));assert.equal(declarations.historicalOnly,true);
  await assert.rejects(preview(student));
  await login(f,8,0);await assert.rejects(consent());
  await login(f,1,0);await assert.rejects(preview());await assert.rejects(preview(owner,org,caseId,1));await assert.rejects(consent());
  await act(owner,true,erasureId,11000,1,'review',{});
  const inventoryPreview=parseErasurePreview(await preview(),org,erasureId,2);
  assert.equal(inventoryPreview.complete,false);assert.equal(inventoryPreview.executionAllowed,false);
  assert.equal(inventoryPreview.own.links,1);assert.equal(inventoryPreview.own.recoveryValues,1);assert.equal(inventoryPreview.own.trainingExecutions,1);assert.equal(inventoryPreview.own.trainingPublications,1);assert.equal(inventoryPreview.own.trainingReviews,1);
  assert.equal(inventoryPreview.own.threads,1);assert.equal(inventoryPreview.own.messagesSent,1);assert.equal(inventoryPreview.own.messagesReceived,1);assert.equal(inventoryPreview.own.checkins,1);assert.equal(inventoryPreview.own.legacyConsentEvents,2);assert.equal(inventoryPreview.own.assistedCases,2);
  assert.equal(inventoryPreview.linkedCandidates.profiles,1);assert.equal(inventoryPreview.staffMembership,false);
  assert.ok(!JSON.stringify(inventoryPreview).includes(student));assert.ok(!JSON.stringify(inventoryPreview).includes('Own synthetic message'));assert.ok(!JSON.stringify(inventoryPreview).includes('fixture-v1'));
  await assert.rejects(preview(owner,org,erasureId,1));
  const {parseRetentionProposals}=await import('../lib/privacy-retention-proposals');
  const retentionRead=(actor=owner,o=org)=>rpc('aura_privacy_retention_proposals_read_v1',[o,actor]);
  const retentionSave=(n:number,expected:number,b:unknown,actor=owner,o=org,cat='photos')=>rpc('aura_privacy_retention_proposal_save_v1',[o,actor,cat,id(n),expected,JSON.stringify(b)]) as Promise<{revision:number;replayed:boolean}>;
  const manual={mode:'manual-review',days:null,anchor:null,reference:'fixture_review'};
  const timed={mode:'time-limited',days:30,anchor:'end-of-service',reference:'fixture_review_2'};
  assert.deepEqual(parseRetentionProposals(await retentionRead(),org).items,[]);
  await assert.rejects(retentionSave(11001,0,{...manual,days:30}));
  await assert.rejects(retentionSave(11001,0,{...timed,days:0}));
  await assert.rejects(retentionSave(11001,0,{...timed,reference:'person@example.invalid'}));
  await assert.rejects(retentionSave(11001,0,manual,owner,org,'unknown'));
  assert.equal((await retentionSave(11001,0,manual)).revision,1);
  assert.equal((await retentionSave(11001,0,manual)).replayed,true);
  await assert.rejects(retentionSave(11001,0,timed));await assert.rejects(retentionSave(11002,0,timed));
  assert.equal((await retentionSave(11002,1,timed)).revision,2);
  assert.equal((await retentionSave(11001,0,manual)).replayed,true);
  const proposed=parseRetentionProposals(await retentionRead(),org);
  assert.equal(proposed.effective,false);assert.equal(proposed.items.length,1);assert.equal(proposed.items[0].revision,2);assert.equal(proposed.items[0].days,30);
  await assert.rejects(f.db.query('select * from app_private.retention_policies'));
  assert.deepEqual(parseErasurePreview(await preview(),org,erasureId,2).legacyRetentionConfigured,inventoryPreview.legacyRetentionConfigured);
  await assert.rejects(f.db.query('select * from app_private.privacy_retention_proposals_v1'));

  await login(f,4,0);assert.deepEqual((await own()).counts,result.counts);

  await login(f,8,0);await assert.rejects(cases(id(8),null,caseId));await assert.rejects(act(id(8),false,caseId,10906,1,'withdraw',{}));
  await login(f,2,0);await assert.rejects(cases(id(2),org));
  await f.db.exec(`reset role;insert into auth.mfa_factors(user_id,status,factor_type) values('${id(3)}','verified','totp'),('${id(5)}','verified','totp');`);
  await login(f,3,0);await assert.rejects(retentionRead(id(3)));await assert.rejects(retentionSave(11003,2,manual,id(3)));await assert.rejects(preview(id(3)));await assert.rejects(cases(id(3),org));await assert.rejects(act(id(3),true,caseId,10906,1,'review',{}));
  await login(f,5,0);assert.deepEqual(parseRetentionProposals(await retentionRead(id(5),id(20)),id(20)).items,[]);await assert.rejects(retentionRead(id(5)));await assert.rejects(preview(id(5),id(20)));await assert.rejects(cases(id(5),org,caseId));assert.equal(parsePrivacyCases(await cases(id(5),id(20)),id(20),null,null).items.length,0);
  await assert.rejects(act(id(5),true,caseId,10906,1,'review',{},id(20)));

  await login(f,1,0);const queue=parsePrivacyCases(await cases(owner,org,caseId),org,null,caseId);assert.equal(queue.selected?.subjectId,student);assert.equal(queue.items.length,2);
  await assert.rejects(act(owner,true,caseId,10906,1,'respond',{outcome:'provided',reference:'case_123'}));
  await act(owner,true,caseId,10906,1,'review',{});
  await assert.rejects(act(owner,true,caseId,10907,1,'block',{reason:'retention'}));
  await act(owner,true,caseId,10907,2,'block',{reason:'retention'});
  await act(owner,true,caseId,10908,3,'review',{});
  await assert.rejects(act(owner,true,caseId,10909,4,'respond',{outcome:'partial',reference:'person@example.invalid'}));
  assert.equal((await act(owner,true,caseId,10909,4,'respond',{outcome:'partial',reference:'case_123'})).revision,5);
  assert.equal((await act(owner,true,caseId,10909,4,'respond',{outcome:'partial',reference:'case_123'})).replayed,true);
  await assert.rejects(act(owner,true,caseId,10910,5,'review',{}));
  await login(f,4,0);const completed=parsePrivacyCases(await cases(student,null,caseId),null,null,caseId);
  assert.equal(completed.selected?.status,'responded');assert.equal(completed.selected?.outcome,'partial');assert.equal(completed.selected?.reference,null);assert.equal(completed.selected?.subjectId,null);assert.equal(completed.events.length,5);assert.ok(!JSON.stringify(completed).includes('case_123'));
  await act(student,false,erasureId,10910,2,'withdraw',{});assert.equal(parsePrivacyCases(await cases(student,null,erasureId),null,null,erasureId).selected?.status,'withdrawn');
  // Neither the response nor withdrawal deletes any actual authored data.
  assert.deepEqual((await own()).counts,result.counts);
  await assert.rejects(f.db.query('select * from app_private.privacy_cases_v1'));

  await login(f,4,86400);await assert.rejects(own());await assert.rejects(cases());await assert.rejects(consent());
  await f.db.exec(`reset role;update public.client_users set revoked_at=null,linked_at=linked_at+interval '1 second' where organization_id='${org}' and client_id='${client}';`);
  await login(f,4,0);

  for(const [name,args] of managerCalls)await assert.rejects(rpc(name,args),name);
  await login(f,1,0);for(const [name,args] of managerCalls)await rpc(name,args);await assert.rejects(preview());
  for(const [name,args] of studentCalls)await assert.rejects(rpc(name,args),name);

  // Archive only this synthetic disposable database, not any real Supabase project.
  // Restored sessions must never be treated as fresh authentication.
  const {snapshotLocalDevelopment,restoreLocalDevelopment}=await import('../scripts/local-recovery');
  await f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
  const backupStarted=performance.now(),backup=await snapshotLocalDevelopment(f.db);
  const backupMs=Math.round(performance.now()-backupStarted);
  const damaged=backup.bytes.slice();damaged[0]^=1;await assert.rejects(restoreLocalDevelopment(damaged,backup.manifest),/integrity/);
  const restoreStarted=performance.now(),restored=await restoreLocalDevelopment(backup.bytes,backup.manifest);
  try{
   const restoredRpc=async(name:string,args:unknown[])=>(await restored.query<{x:unknown}>('select '+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') x',args)).rows[0].x;
   const restoredLogin=async(n:number,sid:string)=>{
    const actor=id(n),claims={sub:actor,session_id:sid,exp:Math.floor(Date.now()/1000)+900,aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)}]};
    await restored.exec('reset role;set role authenticated;');
    await restored.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[actor,JSON.stringify(claims)]);
   };
   // This is a PGlite test fixture, NOT a recipe for provider Auth session management.
   await restored.exec("reset role;delete from auth.sessions;");
   await restoredLogin(4,id(9004));await assert.rejects(restoredRpc('aura_privacy_own_records_v1',[student]));
   await restoredLogin(1,id(9001));await assert.rejects(restoredRpc('aura_analytics_business_v1',[org,owner,30]));
   await restored.exec('reset role');
   const tables=(await restored.query<{name:string}>(`select n.nspname||'.'||c.relname name from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='app_private' and c.relkind='r'`)).rows.map(x=>x.name);
   assert.ok(inventory.tables.every(t=>tables.includes(t)));
   const indexes=(await restored.query<{n:number}>(`select count(*)::int n from pg_index i join pg_class c on c.oid=i.indexrelid where c.relname like 'aura_perf_%' and i.indisvalid`)).rows[0].n;assert.equal(indexes,7);
   // Fresh synthetic session rows allow SQL-level authorization checks, not real Auth.
   for(const n of [1,4,8])await restored.query("insert into auth.sessions(id,user_id,created_at,aal,factor_id) select $1,$2,now(),'aal2',id from auth.mfa_factors where user_id=$2 and status='verified' limit 1",[id(12000+n),id(n)]);
   await restoredLogin(4,id(12004));
   const recovered=parseOwnRecords(await restoredRpc('aura_privacy_own_records_v1',[student]),student);
   assert.deepEqual(recovered.data,result.data);assert.deepEqual(recovered.counts,result.counts);
   const recoveredCase=parsePrivacyCases(await restoredRpc('aura_privacy_cases_read_v1',[student,null,null,caseId]),null,null,caseId);
   assert.deepEqual(recoveredCase.selected,completed.selected);assert.deepEqual(recoveredCase.events,completed.events);assert.equal(recoveredCase.items.find(x=>x.id===erasureId)?.status,'withdrawn');
   await assert.rejects(restored.query('select * from app_private.privacy_cases_v1'));
   await assert.rejects(restoredRpc('aura_analytics_business_v1',[org,owner,30]));
   await restoredLogin(8,id(12008));await assert.rejects(restoredRpc('aura_privacy_own_records_v1',[student]));
   await restoredLogin(1,id(12001));assert.deepEqual(parseRetentionProposals(await restoredRpc('aura_privacy_retention_proposals_read_v1',[org,owner]),org),proposed);
   await assert.rejects(restoredRpc('aura_privacy_own_records_v1',[student]));
   await restored.exec("reset role;set role anon");
   await assert.rejects(restoredRpc('aura_privacy_own_records_v1',[student]));
   console.log(JSON.stringify({scope:'synthetic-integrated-recovery',candidateSources:inventory.sources.length,archiveBytes:backup.bytes.length,backupMs,restoreAndVerifyMs:Math.round(performance.now()-restoreStarted),tamperRejected:true,oldSessionsDenied:true,recordsVerified:true}));
  }finally{await restored.close();}
  await f.db.exec(`reset role;delete from auth.sessions where user_id in ('${owner}','${student}');`);
  await login(f,4,0);for(const [name,args] of studentCalls)await assert.rejects(rpc(name,args),name+' revoked session');await assert.rejects(rpc('aura_privacy_own_records_v1',[student]));await assert.rejects(cases());
  await login(f,1,0);for(const [name,args] of managerCalls)await assert.rejects(rpc(name,args),name+' revoked session');
  await f.db.exec('reset role;set role anon');for(const [name,args] of [...studentCalls,...managerCalls])await assert.rejects(rpc(name,args),name+' anonymous');await assert.rejects(rpc('aura_privacy_own_records_v1',[student]));await assert.rejects(cases());await assert.rejects(consent());await assert.rejects(preview());await assert.rejects(retentionRead());
 }finally{await f.db.close();}
});


test('minimal B2B review prefix installs atomically on populated synthetic baseline without enabling deferred modules',async()=>{
 const {createHash}=await import('node:crypto');
 const expected=['training-native-v1.sql','recovery-personal-v1.sql','student-training-recovery-rpc-v1.sql','student-connected-reads-v1.sql','professional-training-rpc-v1.sql','training-access-management-v1.sql','assessment-context-v1.sql','professional-assessment-rpc-v1.sql','student-goals-composition-sharing-v1.sql'];
 const inventory=JSON.parse(await readFile(new URL('../docs/review/aura-release-inventory.json',import.meta.url),'utf8')) as {scope:string;sources:{file:string;blobSha:string}[]};
 assert.equal(inventory.scope,'disposable-review-only');
 const sources=inventory.sources.slice(0,expected.length);
 assert.deepEqual(sources.map(s=>s.file),expected);
 const sql=(await Promise.all(sources.map(async s=>{
  const bytes=await readFile(new URL('../supabase/review/'+s.file,import.meta.url));
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),s.blobSha,s.file);
  return bytes.toString('utf8');
 }))).join('\n');
 const f=await fixture(),org=id(10),client=id(100),student=id(4);
 const reset=()=>f.db.exec("reset role;select set_config('request.jwt.claim.sub','',false);select set_config('request.jwt.claims','{}',false);");
 const ledger=async()=>(await f.db.query('select name,checksum from app_private.aura_migrations order by name')).rows;
 const tables=async()=>(await f.db.query<{name:string}>("select relname name from pg_class where relnamespace='app_private'::regnamespace and relkind='r' order by relname")).rows.map(r=>r.name);
 try{
  await login(f,4,0);
  const beforePlan=(await call(f,'aura_student_nutrition_plan_read')).rows;
  assert.equal(beforePlan.length,1);
  await reset();
  const baselineLedger=await ledger(),baselineTables=await tables();
  assert.equal(baselineLedger.length,19);
  assert.ok(!baselineTables.includes('training_heads_v1'));
  // Force a late failure after applying the prefix: PostgreSQL must roll back all DDL.
  await assert.rejects(f.db.exec('begin;\n'+sql+'\nselect 1/0;\ncommit;'),/division by zero/);
  await f.db.exec('rollback;');
  assert.deepEqual(await tables(),baselineTables);
  assert.deepEqual(await ledger(),baselineLedger);
  // A separate successful rehearsal, still only in this ephemeral fixture.
  await f.db.exec('begin;\n'+sql+'\ncommit;');
  const installed=await tables();
  assert.ok(installed.includes('training_heads_v1'));
  assert.ok(installed.includes('assessment_context_versions_v1'));
  for(const name of ['progress_photos_v1','connect_threads_v1','business_services_v1','finance_entries_v1','crm_leads_v1','privacy_cases_v1'])assert.ok(!installed.includes(name),name);
  assert.deepEqual(await ledger(),baselineLedger); // no promotion into the historical ledger
  await login(f,4,0);
  assert.deepEqual((await call(f,'aura_student_nutrition_plan_read')).rows,beforePlan);
  const plans=()=>f.db.query('select aura_student_training_plans_v1($1,$2,$3)',[org,client,student]);
  await plans();
  await assert.rejects(f.db.query('select * from app_private.training_heads_v1'));
  await login(f,8,0);await assert.rejects(plans());
  await f.db.exec('reset role;set role anon');await assert.rejects(plans());
 }finally{await f.db.close();}
});
