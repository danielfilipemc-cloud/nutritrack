// Disposable PGlite rehearsal ONLY. No generated deployment SQL, remote client,
// provider Auth modifications, or promotion of historical migration records.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {migrationBundle} from '../scripts/migration-bundle';
import {foundationFixture,id} from './foundation-fixture';
import {nutritionAccess,deny} from './nutrition-db-fixture';
import {documentCommand,planBody,recipeBody} from './native-document-fixture';
import {waterCommand} from './native-water-fixture';
import {personalCommand} from './nutrition-personal-fixture';
import {businessToday} from '../lib/care';
import {projectPublishedPlanForReview} from '../lib/nutrition-plan-handoff';

const prepared=[
 ['20261113225824_nutrition_personal_access.sql','b94c7bcc78a4a55fe349e55cd0b662ff4471bdcc'],
 ['20261113225825_nutrition_personal_targets.sql','df7cd2db6f7984325d41033855d87d50cb6b3a60'],
 ['20261114003207_nutrition_personal_export.sql','e077f788572ca3227c31067d040570a0a22fe68b'],
 ['20261114234627_nutrition_personal_plan_reference.sql','fbce3cb127e401e7c2c1401e45d2ad3869f687fc'],
 ['20261115004835_nutrition_personal_plan_changes.sql','cc95c27a7abc24168875d79e4bd2660bf62dcf61'],
 ['20261115235255_private_participant_daily_session.sql','cee2fdc7e605a84ca57e202627167d8227b2a896'],
 ['20261116154212_participant_thirty_day_sessions.sql','6df3ff040347872b6741d44ba2dc4c3391c6127d'],
] as const;
const professionalNutrition=[
 ['prepared/20261028140720_nutrition_water_native.sql','5cf43c81b1ef37f4c2d9dd314399ab20004a547e'],
 ['prepared/20261028160819_nutrition_documents_native.sql','8cb9a2eede38f1d741fcff327ceb1ea0c28de8d1'],
] as const;
const nutritionGuards=[
 ['review/nutrition-new-meal-mass.sql','6145534693dba8b6cb3973cbbc3104129d852b21'],
 ['review/nutrition-new-document-mass.sql','fb7f11cae8057761154e3ce1f8bdb440b9d85fab'],
] as const;
const review=['training-native-v1.sql','recovery-personal-v1.sql','student-training-recovery-rpc-v1.sql','student-connected-reads-v1.sql','professional-training-rpc-v1.sql','training-access-management-v1.sql','assessment-context-v1.sql','professional-assessment-rpc-v1.sql','student-goals-composition-sharing-v1.sql'];
const ledger='app_private.aura_b2b_rehearsal_migrations';
type Source={name:string;blobSha:string;checksum:string;sql:string};
type Entry={position:number;name:string;checksum:string};
const sha256=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
function verifiedSource(name:string,blobSha:string,bytes:Buffer):Source{
 assert.match(blobSha,/^[0-9a-f]{40}$/);
 assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),blobSha,name+' blob identity');
 assert.ok(!bytes.includes(13),name+' canonical LF');
 return {name,blobSha,checksum:sha256(bytes),sql:bytes.toString('utf8')};
}
async function sources(withProfessionalNutrition=false){
 const inventory=JSON.parse(await readFile(new URL('../docs/review/aura-release-inventory.json',import.meta.url),'utf8')) as {version:number;scope:string;sources:{file:string;blobSha:string}[]};
 assert.equal(inventory.version,1);assert.equal(inventory.scope,'disposable-review-only');
 const prefix=inventory.sources.slice(0,review.length);
 assert.deepEqual(prefix.map(s=>s.file),review);
 const manifest=[...prepared.map(([file,blobSha])=>({name:'prepared/'+file,blobSha})),...prefix.map(s=>({name:'review/'+s.file,blobSha:s.blobSha}))];
 if(withProfessionalNutrition){
  manifest.unshift(...professionalNutrition.map(([name,blobSha])=>({name,blobSha})));
  manifest.push(...nutritionGuards.map(([name,blobSha])=>({name,blobSha})));
 }
 assert.equal(new Set(manifest.map(s=>s.name)).size,withProfessionalNutrition?20:16);
 return Promise.all(manifest.map(async s=>verifiedSource(s.name,s.blobSha,await readFile(new URL('../supabase/'+s.name,import.meta.url)))));
}
const historical=async(db:PGlite)=>(await db.query<{name:string;checksum:string}>('select name,checksum from app_private.aura_migrations order by name')).rows;
const entries=async(db:PGlite)=>(await db.query<Entry>('select position,name,checksum from '+ledger+' order by position')).rows;
const expectedEntries=(files:Source[]):Entry[]=>files.map((s,i)=>({position:i+1,name:s.name,checksum:s.checksum}));
async function syntheticAuth(db:PGlite){
 await db.exec("create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz,aal text,factor_id uuid);create table auth.mfa_factors(user_id uuid,status text,factor_type text,id uuid default gen_random_uuid());alter table auth.users add column banned_until timestamptz;");
}
// The only accepted rehearsal states are zero or the full selected manifest. No partial
// replay, no repair of checksums, and no touching app_private.aura_migrations.
async function install(db:PGlite,files:Source[],baseline:Awaited<ReturnType<typeof historical>>){
 const expected=expectedEntries(files);
 await db.exec('begin;');
 try{
  assert.deepEqual(await historical(db),baseline,'historical ledger mismatch');
  await db.exec('create table if not exists '+ledger+'(position integer primary key,name text unique not null,checksum text not null);revoke all on '+ledger+' from public,anon,authenticated;');
  const current=await entries(db);
  if(current.length){
   assert.deepEqual(current,expected,'candidate rehearsal ledger mismatch');
  }else{
   for(const [i,s] of files.entries()){
    await db.exec(s.sql);
    await db.query('insert into '+ledger+'(position,name,checksum) values($1,$2,$3)',[i+1,s.name,s.checksum]);
   }
  }
  assert.deepEqual(await historical(db),baseline);
  assert.deepEqual(await entries(db),expected);
  await db.exec('commit;');
 }catch(e){await db.exec('rollback;');throw e;}
}
async function emptyBase(){
 const db=new PGlite();
 try{
  await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema public,auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;");
  await db.exec((await migrationBundle()).replace('create extension if not exists pgcrypto;',''));
  await syntheticAuth(db);
  return db;
 }catch(e){await db.close();throw e;}
}
async function catalog(db:PGlite){
 const relations=(await db.query("select n.nspname,c.relname,c.relkind,c.relrowsecurity,c.relacl::text acl from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','app_private') and c.relkind in ('r','v','m','p') order by 1,2")).rows;
 const functions=(await db.query("select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args,p.prosecdef,p.proconfig::text config,p.proacl::text acl,pg_get_functiondef(p.oid) definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app_private') and p.prokind='f' order by 1,2,3")).rows;
 const policies=(await db.query("select schemaname,tablename,policyname,permissive,roles::text roles,cmd,qual,with_check from pg_policies where schemaname in ('public','app_private') order by 1,2,3")).rows;
 const columns=(await db.query("select table_schema,table_name,column_name,ordinal_position,data_type,is_nullable,column_default from information_schema.columns where table_schema in ('public','app_private') order by 1,2,4")).rows;
 return {relations,functions,policies,columns};
}
test('B2B rehearsal clean install and populated upgrade converge; repeat, rollback and ledger drift are safe',async()=>{
 const files=await sources();
 const damaged=Buffer.from(files[0].sql+'\n');
 assert.throws(()=>verifiedSource(files[0].name,files[0].blobSha,damaged),/blob identity/);
 const clean=await emptyBase();
 try{
  const baseline=await historical(clean);
  assert.equal(baseline.length,19);
  await install(clean,files,baseline);
  const cleanCatalog=await catalog(clean);
  await install(clean,files,baseline);
  assert.deepEqual(await catalog(clean),cleanCatalog);
  assert.equal((await entries(clean)).length,16);
  const f=await foundationFixture();
  try{
   await syntheticAuth(f.db);
   assert.deepEqual(await historical(f.db),baseline);
   const clients=async()=>(await f.db.query('select id,organization_id,full_name from public.clients order by id')).rows;
   const before=await clients();assert.equal(before.length,3);
   // Deliberate collision late in the candidate sequence, after prepared SQL.
   await f.db.exec('create table app_private.training_heads_v1(dummy integer);');
   await assert.rejects(install(f.db,files,baseline));
   assert.deepEqual(await clients(),before);
   assert.deepEqual(await historical(f.db),baseline);
   const rolledBack=(await f.db.query<{candidate:string|null;prepared:string|null}>("select to_regclass('"+ledger+"')::text candidate,to_regclass('app_private.participant_session_policy')::text prepared")).rows[0];
   assert.deepEqual(rolledBack,{candidate:null,prepared:null});
   await f.db.exec('drop table app_private.training_heads_v1;');
   await install(f.db,files,baseline);
   assert.deepEqual(await catalog(f.db),cleanCatalog);
   assert.deepEqual(await clients(),before);
   await install(f.db,files,baseline);
   assert.deepEqual(await entries(f.db),expectedEntries(files));
   await f.db.query('update '+ledger+' set checksum=$1 where position=1',['0'.repeat(64)]);
   await assert.rejects(install(f.db,files,baseline),/candidate rehearsal ledger mismatch/);
   assert.equal((await entries(f.db))[0].checksum,'0'.repeat(64));
   assert.deepEqual(await clients(),before);
   assert.deepEqual(await historical(f.db),baseline);
   await f.db.query('update '+ledger+' set checksum=$1 where position=1',[files[0].checksum]);
   await f.asUser(4);
   await assert.rejects(f.db.query('select * from '+ledger));
   await f.db.exec('reset role;set role anon');
   await assert.rejects(f.db.query('select * from '+ledger));
   await f.db.exec('reset role');
   assert.equal((await f.db.query('select id from public.clients where id=$1',[id(100)])).rows.length,1);
  }finally{await f.db.close();}
 }finally{await clean.close();}
});


test('extended B2B nutrition rehearses both stores, frozen recipes and private plan handoff without widening grants',async()=>{
 const files=await sources(true),f=await foundationFixture(),org=id(10),client=id(100),student=id(4),today=businessToday();
 const rpc=async(name:string,args:unknown[]) => (await f.db.query<{x:any}>('select '+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') x',args)).rows[0].x;
 const save=(c:unknown)=>rpc('aura_nutrition_document_save',[org,client,JSON.stringify(c)]);
 const planRead=()=>rpc('aura_student_nutrition_plan_read',[org,client]);
 const studentMeal=(c:unknown)=>rpc('aura_student_nutrition_meal_save',[org,client,JSON.stringify(c)]);
 const staffMeal=(c:unknown)=>rpc('aura_nutrition_meal_save',[org,client,JSON.stringify(c)]);
 const badMeal=(request:number)=>{const command=personalCommand(request);command.items[0].composition.nutrients={calories:null,protein:80,carbs:80,fat:80};return command;};
 const feedback={contractVersion:1,requestId:id(13009),expectedRevision:1,operation:'feedback',body:null,comment:'Synthetic private feedback'};
 const saveFeedback=()=>rpc('aura_student_nutrition_plan_change',[org,client,JSON.stringify(feedback)]);
 const login=async(n:number)=>{
  await f.asUser(n);
  const claims={sub:id(n),session_id:id(9000+n),exp:Math.floor(Date.now()/1000)+900,aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)}]};
  await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(claims)]);
 };
 try{
  await syntheticAuth(f.db);
  const baseline=await historical(f.db);
  await install(f.db,files,baseline);
  assert.equal((await entries(f.db)).length,20);
  await nutritionAccess(f);
  // Preserve the professional contract: recipe publication, frozen plan and water.
  const recipe=await save(documentCommand(13001));
  const recipePublish={...documentCommand(13002),documentId:recipe.documentId,expectedRevision:recipe.revision,operation:'publish',body:null,reason:'Synthetic recipe publication'};
  const publishedRecipe=await save(recipePublish);
  assert.equal(publishedRecipe.revision,2);
  const body=planBody();
  body.meals[0].primary={source:'recipe',recipeId:recipe.documentId,revision:publishedRecipe.revision};
  const draft=await save({...documentCommand(13003,'plan'),body});
  const publication={...documentCommand(13004,'plan'),documentId:draft.documentId,expectedRevision:draft.revision,operation:'publish',body:null,reason:'Synthetic plan publication'};
  const published=await save(publication);
  assert.equal(published.revision,2);
  assert.deepEqual(await save(publication),{...published,replayed:true});
  assert.equal((await rpc('aura_nutrition_water_save',[org,client,JSON.stringify(waterCommand(13005))])).revision,1);
  const staffReceipt=await staffMeal(personalCommand(13006));
  assert.equal(staffReceipt.revision,1);
  await deny(staffMeal(badMeal(13010)),'22023');
  // Read only the currently published, exact scope/revision as a privileged
  // synthetic operator. This is NOT a browser grant or a production transfer API.
  await f.db.exec('reset role;');
  const frozen=(await f.db.query<{body:any}>("select v.body from public.nutrition_documents h join public.nutrition_document_versions v on v.document_id=h.id and v.revision=h.published_revision where h.id=$1 and h.organization_id=$2 and h.client_id=$3 and h.kind='plan' and v.status='published' and v.revision=$4",[published.documentId,org,client,published.revision])).rows[0].body;
  assert.equal(frozen.meals[0].primary.source,'recipe');
  const portions=frozen.meals[0].primary.snapshot.items;
  assert.ok(portions.length>0);
  // Personal SQL accepts only manual portions; the exact published frozen items
  // can be projected without looking up mutable recipes. No private data flows back.
  const projection=projectPublishedPlanForReview({documentId:published.documentId,revision:published.revision,kind:'plan',status:'published',body:frozen},{documentId:published.documentId,revision:published.revision});
  const privateBody=projection.body;
  assert.deepEqual(privateBody.meals[0].primary.items,portions);
  assert.equal(projection.recipeReferences.length,1);
  assert.equal(projection.recipeReferences[0].recipeId,recipe.documentId);
  assert.equal(projection.recipeReferences[0].revision,publishedRecipe.revision);
  await f.db.exec("insert into auth.mfa_factors(user_id,status,factor_type) values('"+id(2)+"','verified','totp'),('"+student+"','verified','totp'),('"+id(8)+"','verified','totp');");
  await f.db.exec("insert into auth.sessions(id,user_id,created_at,aal,factor_id) select ('00000000-0000-0000-0000-'||lpad((9000+case user_id when '"+id(2)+"' then 2 when '"+student+"' then 4 else 8 end)::text,12,'0'))::uuid,user_id,now(),'aal2',id from auth.mfa_factors;");
  await f.db.query('insert into public.client_users(organization_id,client_id,user_id) values($1,$2,$3),($1,$4,$5)',[org,client,student,id(101),id(8)]);
  await f.db.query('insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values($1,true,1,$2)',[org,id(1)]);
  await login(4);
  // A staff publication alone must not silently expose the document to a pupil.
  assert.equal((await planRead()).status,'none');
  await deny(rpc('aura_nutrition_document_list',[org,client,'plan',null]));
  await deny(rpc('aura_nutrition_water_diary',[org,client,today,null]));
  assert.equal((await studentMeal(personalCommand(13007))).revision,1);
  await deny(studentMeal(badMeal(13011)),'22023');
  const pupilMeals=(await f.db.query<{id:string}>('select id from public.nutrition_meals order by id')).rows;
  assert.equal(pupilMeals.length,1);
  assert.notEqual(pupilMeals[0].id,staffReceipt.mealId);
  await deny(f.db.query('select * from app_private.nutrition_personal_plan_versions'));
  await f.db.exec('reset role;');
  const transfer=()=>f.db.query('insert into app_private.nutrition_personal_plan_versions(organization_id,client_id,personal_user_id,revision,status,body,source_label,reason) values($1,$2,$3,1,$4,$5::jsonb,$6,$7)',[org,client,student,'available',JSON.stringify(privateBody),'Synthetic reviewed reference','Synthetic explicit assisted handoff']);
  await transfer();
  await login(4);
  const received=await planRead();
  assert.equal(received.status,'available');assert.equal(received.revision,1);
  assert.deepEqual(received.body,privateBody);
  const feedbackReceipt=await saveFeedback();
  assert.equal(feedbackReceipt.planRevision,1);
  assert.equal(feedbackReceipt.entryRevision,1);
  assert.deepEqual(await saveFeedback(),{...feedbackReceipt,replayed:true});
  await login(8);await deny(planRead());
  await login(2);
  const staffMeals=(await f.db.query<{id:string}>('select id from public.nutrition_meals order by id')).rows;
  assert.deepEqual(staffMeals,[{id:staffReceipt.mealId}]);
  await deny(planRead());
  await deny(f.db.query('select * from app_private.nutrition_personal_plan_versions'));
  await deny(saveFeedback());
  await deny(f.db.query('select * from app_private.nutrition_personal_plan_entries'));
  const withdrawal={...documentCommand(13012,'plan'),documentId:published.documentId,expectedRevision:published.revision,operation:'withdraw',body:null,reason:'Synthetic staff withdrawal'};
  assert.equal((await save(withdrawal)).revision,3);
  // Distinct stores: withdrawal of the staff document alone is NOT a recipient
  // withdrawal. The explicit assisted fixture operation below is required.
  await login(4);assert.equal((await planRead()).revision,1);assert.equal((await planRead()).status,'available');
  await f.db.exec('reset role;');
  await f.db.query('insert into app_private.nutrition_personal_plan_versions(organization_id,client_id,personal_user_id,revision,status,body,source_label,reason) values($1,$2,$3,2,$4,null,$5,$6)',[org,client,student,'withdrawn','Synthetic reviewed reference','Synthetic explicit assisted withdrawal']);
  await login(4);const removed=await planRead();assert.equal(removed.status,'withdrawn');assert.equal(removed.revision,2);assert.equal(removed.body,null);
  await f.db.exec('reset role;');
  const preserved=(await f.db.query<{status:string;body:unknown}>('select status,body from app_private.nutrition_personal_plan_versions where organization_id=$1 and client_id=$2 and personal_user_id=$3 order by revision',[org,client,student])).rows;
  assert.deepEqual(preserved,[{status:'available',body:privateBody},{status:'withdrawn',body:null}]);
  assert.equal((await f.db.query('select * from app_private.nutrition_personal_plan_entries where organization_id=$1 and client_id=$2 and personal_user_id=$3',[org,client,student])).rows.length,1);
  await f.db.query('update public.client_users set revoked_at=now() where organization_id=$1 and client_id=$2 and user_id=$3',[org,client,student]);
  await login(4);await deny(planRead());await deny(studentMeal(personalCommand(13008)));
  await f.db.exec('reset role;set role anon');
  await deny(planRead());await deny(rpc('aura_nutrition_document_list',[org,client,'plan',null]));
  await f.db.exec('reset role');
  assert.deepEqual(await historical(f.db),baseline);
  assert.equal((await entries(f.db)).length,20);
 }finally{await f.db.close();}
});


test('B2B nutrition offers enforce recipient consent, recent MFA, exact publication, replay and private revision protection',async()=>{
 const files=await sources(true),f=await foundationFixture(),org=id(10),client=id(100),staff=id(2),student=id(4),other=id(8);
 const offerPath='review/nutrition-plan-offer-v1.sql';
 files.push(verifiedSource(offerPath,'efb1197c145f849eb2cf7cb4b89d9b5f2706ae13',await readFile(new URL('../supabase/'+offerPath,import.meta.url))));
 const discoveryPath='review/nutrition-plan-offer-discovery-v1.sql';
 files.push(verifiedSource(discoveryPath,'a4d385a5ee9b2d0731c22060666b04a8fa5d410e',await readFile(new URL('../supabase/'+discoveryPath,import.meta.url))));
 const rpc=async(name:string,args:unknown[])=>(await f.db.query<{x:any}>('select '+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') x',args)).rows[0].x;
 const save=(c:unknown)=>rpc('aura_nutrition_document_save',[org,client,JSON.stringify(c)]);
 const linkedAt='2026-01-01T00:00:00Z';
 const create=(doc:string,rev:number,req:number,recipient=student,actor=staff,epoch=linkedAt)=>rpc('aura_nutrition_offer_create_v1',[org,client,actor,recipient,epoch,doc,rev,id(req)]);
 const read=(actor=student)=>rpc('aura_nutrition_offer_read_v1',[org,client,actor]);
 const provenance=(actor=student)=>rpc('aura_nutrition_offer_accepted_v1',[org,client,actor]);
 const recipients=(actor=staff)=>rpc('aura_nutrition_offer_recipients_v1',[org,client,actor]);
 const staffOffers=(actor=staff,after:string|null=null)=>rpc('aura_nutrition_offer_staff_list_v1',[org,client,actor,after]);
 const staffStatus=(request:number,actor=staff)=>rpc('aura_nutrition_offer_request_status_v1',[org,client,actor,id(request)]);
 const studentStatus=(request:number,actor=student)=>rpc('aura_nutrition_offer_decision_status_v1',[org,client,actor,id(request)]);
 const cancel=(offer:string,actor=staff)=>rpc('aura_nutrition_offer_cancel_v1',[org,client,actor,offer]);
 const decide=(offer:{offerId:string;sourceHash:string},req:number,expected:number,op='accept',actor=student)=>rpc('aura_nutrition_offer_decide_v1',[org,client,actor,offer.offerId,id(req),op,expected,offer.sourceHash]);
 const own=()=>rpc('aura_student_nutrition_plan_read',[org,client]);
 const login=async(n:number,age=0)=>{
  await f.asUser(n);
  const claims={sub:id(n),session_id:id(9500+n),exp:Math.floor(Date.now()/1000)+900,aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)-age}]};
  await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(claims)]);
 };
 try{
  await syntheticAuth(f.db);const baseline=await historical(f.db);await install(f.db,files,baseline);
  assert.equal((await entries(f.db)).length,22);
  await nutritionAccess(f);
  const recipe=await save(documentCommand(15001));
  const recipePub=await save({...documentCommand(15002),documentId:recipe.documentId,expectedRevision:1,operation:'publish',body:null,reason:'Synthetic recipe publication'});
  const body=planBody();body.meals[0].primary={source:'recipe',recipeId:recipe.documentId,revision:recipePub.revision};
  const draft=await save({...documentCommand(15003,'plan'),body});
  const publish=async(expected:number,request:number)=>save({...documentCommand(request,'plan'),documentId:draft.documentId,expectedRevision:expected,operation:'publish',body:null,reason:'Synthetic publication'});
  const revise=async(expected:number,request:number)=>save({...documentCommand(request,'plan'),documentId:draft.documentId,expectedRevision:expected,body:{...body,title:'Synthetic plan '+expected},reason:'Synthetic revision'});
  const firstPub=await publish(1,15004);
  await f.db.exec('reset role;');
  for(const n of [2,4,8,7]){
   await f.db.query("insert into auth.mfa_factors(user_id,status,factor_type) values($1,'verified','totp')",[id(n)]);
   await f.db.query("insert into auth.sessions(id,user_id,created_at,aal,factor_id) select $1,user_id,now(),'aal2',id from auth.mfa_factors where user_id=$2",[id(9500+n),id(n)]);
  }
  await f.db.query('insert into public.client_users(organization_id,client_id,user_id) values($1,$2,$3),($1,$4,$5)',[org,client,student,id(101),other]);
  await f.db.query('insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values($1,true,1,$2)',[org,id(1)]);
  await f.db.query('update public.client_users set linked_at=$1 where organization_id=$2 and client_id=$3 and user_id=$4',[linkedAt,org,client,student]);
  await login(2,3600);await deny(create(draft.documentId,firstPub.revision,15005),'PT403');
  await login(7);await deny(create(draft.documentId,firstPub.revision,15005,student,id(7)));
  await login(2);await deny(create(draft.documentId,firstPub.revision,15005,other));
  const links=await recipients();assert.equal(links.recipients.length,1);assert.equal(links.recipients[0].recipientId,student);assert.equal(links.recipients[0].emailHint,'s***@e***');
  assert.deepEqual(await staffOffers(),{offers:[],nextCursor:null});assert.equal(await staffStatus(15005),null);
  await deny(create(draft.documentId,firstPub.revision,15005,student,staff,'2026-01-01T00:00:01Z'),'PT409');
  await deny(create(draft.documentId,firstPub.revision,15005,student,id(7)));
  await deny(create(draft.documentId,1,15005),'PT409');
  const offer=await create(draft.documentId,firstPub.revision,15005);
  assert.deepEqual(await create(draft.documentId,firstPub.revision,15005),{...offer,replayed:true});
  assert.deepEqual(await staffStatus(15005),{offerId:offer.offerId,recipientId:student,documentId:draft.documentId,documentRevision:2});await deny(studentStatus(15006,staff));
  const staffBefore=await staffOffers();assert.equal(staffBefore.offers.length,1);assert.equal(staffBefore.offers[0].offerId,offer.offerId);assert.equal(staffBefore.offers[0].requestId,id(15005));
  assert.deepEqual(Object.keys(staffBefore.offers[0]).sort(),['cancelled','createdAt','documentId','documentRevision','offerId','recipientId','requestId','sourceAvailable'].sort());
  assert.deepEqual(await staffOffers(staff,offer.offerId),{offers:[],nextCursor:null});
  await deny(read(staff));await deny(provenance(staff));await deny(f.db.query('select * from app_private.nutrition_plan_offer_receipts_v1'));
  await login(8);await deny(read(other));await deny(decide({...offer,sourceHash:'0'.repeat(64)},15006,0,'accept',other));
  await login(4);assert.equal((await own()).status,'none');assert.equal(await provenance(),null);
  await deny(recipients(student));await deny(staffOffers(student));await deny(staffStatus(15005,student));assert.equal(await studentStatus(15006),null);
  const preview=await read();assert.equal(preview.offerId,offer.offerId);assert.equal(preview.documentRevision,2);
  assert.deepEqual(preview.personalBody,projectPublishedPlanForReview({documentId:draft.documentId,revision:2,kind:'plan',status:'published',body:preview.source},{documentId:draft.documentId,revision:2}).body);
  await deny(decide({...preview,sourceHash:'0'.repeat(64)},15006,0),'PT409');
  await deny(decide(preview,15006,1),'PT409');
  await login(4,3600);await deny(decide(preview,15006,0),'PT403');
  await login(4);
  const accepted=await decide(preview,15006,0);
  assert.deepEqual(await studentStatus(15006),{offerId:offer.offerId,operation:'accept',personalRevision:1,expectedRevision:0});
  assert.equal(accepted.personalRevision,1);assert.deepEqual(await decide(preview,15006,0),{...accepted,replayed:true});
  assert.equal(await read(),null);assert.deepEqual((await own()).body,preview.personalBody);
  const recovered=await provenance();assert.equal(recovered.offerId,offer.offerId);assert.equal(recovered.acceptedRevision,1);assert.equal(recovered.isCurrent,true);assert.equal(recovered.sourceAvailable,true);assert.deepEqual(recovered.source,preview.source);
  await deny(decide(preview,15007,1),'PT409');
  const withdrawn=await decide(preview,15008,1,'withdraw');
  assert.equal(withdrawn.personalRevision,2);assert.equal((await own()).status,'withdrawn');
  assert.deepEqual(await decide(preview,15008,1,'withdraw'),{...withdrawn,replayed:true});assert.equal((await provenance()).isCurrent,false);
  await login(2);
  assert.deepEqual(await staffOffers(),staffBefore); // acceptance/withdrawal cannot be inferred from staff projection
  assert.deepEqual(await cancel(offer.offerId),{offerId:offer.offerId,cancelled:true});
  assert.deepEqual(await cancel(offer.offerId),{offerId:offer.offerId,cancelled:true});
  assert.equal((await staffOffers()).offers[0].cancelled,true);
  const next=await revise(2,15009);const secondPub=await publish(next.revision,15010);
  const second=await create(draft.documentId,secondPub.revision,15011);
  await login(4);const preview2=await read();assert.equal(preview2.offerId,second.offerId);
  await login(2);const edit=await revise(secondPub.revision,15012);const thirdPub=await publish(edit.revision,15013);
  const third=await create(draft.documentId,thirdPub.revision,15014);
  await login(4);await deny(decide(preview2,15015,2),'PT409');
  const preview3=await read();assert.equal(preview3.offerId,third.offerId);
  assert.equal((await decide(preview3,15016,2)).personalRevision,3);
  const privateBody={...preview3.personalBody,title:'Synthetic private revision'};
  assert.equal((await rpc('aura_student_nutrition_plan_change',[org,client,JSON.stringify({contractVersion:1,requestId:id(15017),expectedRevision:3,operation:'revise',body:privateBody,comment:'Synthetic private change'})])).planRevision,4);
  await deny(decide(preview3,15018,4,'withdraw'),'PT409');
  await login(2);await cancel(third.offerId);
  await deny(own());await deny(f.db.query('select * from app_private.nutrition_plan_offer_receipts_v1'));
  const later=await revise(thirdPub.revision,15019);const fourthPub=await publish(later.revision,15020);
  const fourth=await create(draft.documentId,fourthPub.revision,15021);
  await login(4);const preview4=await read();assert.equal(preview4.offerId,fourth.offerId);
  const previous=await provenance();assert.equal(previous.offerId,third.offerId);assert.equal(previous.isCurrent,false);assert.equal(previous.sourceAvailable,false);
  assert.deepEqual((await own()).body,privateBody);
  await login(2);await cancel(fourth.offerId);
  await login(4);assert.equal(await read(),null);await deny(decide(preview4,15022,4),'PT409');
  assert.deepEqual((await own()).body,privateBody);
  await f.db.exec('reset role;');
  await f.db.query('update public.client_users set linked_at=linked_at+interval \'1 second\' where organization_id=$1 and client_id=$2 and user_id=$3',[org,client,student]);
  await login(4);assert.equal(await provenance(),null);assert.equal(await studentStatus(15016),null);await deny(decide(preview3,15016,2));
  await f.db.exec('reset role;');
  await f.db.query('delete from auth.sessions where user_id=$1',[student]);
  await login(4);await deny(read(),'PT403');await deny(decide(preview3,15016,2),'PT403');await deny(studentStatus(15016),'PT403');
  await f.db.exec('reset role;set role anon');await deny(read());await deny(decide(preview3,15016,2));await deny(recipients());await deny(staffOffers());
  await f.db.exec('reset role;');
  assert.deepEqual(await historical(f.db),baseline);
  assert.equal((await f.db.query('select * from app_private.nutrition_plan_offer_receipts_v1')).rows.length,3);
  assert.equal((await f.db.query('select * from app_private.nutrition_personal_plan_versions')).rows.length,4);
  // RN-03 reproduction: an ordinary Auth row deletion is blocked. Always
  // rollback this synthetic probe even if a future schema permits deletion.
  for(const user of [student,staff]){
   await f.db.exec('begin;');
   try{await deny(f.db.query('delete from auth.users where id=$1',[user]),'23503');}
   finally{await f.db.exec('rollback;');}
  }
 }finally{await f.db.close();}
});

test('RN-01/RN-02: revoked authority is permanent for old offers; reissue does not reveal student consent',async()=>{
 const files=await sources(true),f=await foundationFixture(),org=id(10),client=id(100),staff=id(2),student=id(4),other=id(8);
 const offerPath='review/nutrition-plan-offer-v1.sql';
 files.push(verifiedSource(offerPath,'efb1197c145f849eb2cf7cb4b89d9b5f2706ae13',await readFile(new URL('../supabase/'+offerPath,import.meta.url))));
 const discoveryPath='review/nutrition-plan-offer-discovery-v1.sql';
 files.push(verifiedSource(discoveryPath,'a4d385a5ee9b2d0731c22060666b04a8fa5d410e',await readFile(new URL('../supabase/'+discoveryPath,import.meta.url))));
 const lifecyclePath='review/nutrition-plan-offer-lifecycle-v2.sql';
 files.push(verifiedSource(lifecyclePath,'b5562d63908d9003239314493b314b59b22e25aa',await readFile(new URL('../supabase/'+lifecyclePath,import.meta.url))));
 const frozenPath='review/nutrition-personal-frozen-recipes-v2.sql';
 files.push(verifiedSource(frozenPath,'2857f350ae22226fea91d7610135b5f5247b6cc4',await readFile(new URL('../supabase/'+frozenPath,import.meta.url))));
 const rpc=async(name:string,args:unknown[])=>(await f.db.query<{x:any}>('select '+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') x',args)).rows[0].x;
 const save=(c:unknown)=>rpc('aura_nutrition_document_save',[org,client,JSON.stringify(c)]);
 const linkedAt='2026-01-01T00:00:00Z';
 const create=(doc:string,rev:number,req:number,recipient=student,actor=staff,epoch=linkedAt)=>rpc('aura_nutrition_offer_create_v1',[org,client,actor,recipient,epoch,doc,rev,id(req)]);
 const read=(actor=student)=>rpc('aura_nutrition_offer_read_v1',[org,client,actor]);
 const provenance=(actor=student)=>rpc('aura_nutrition_offer_accepted_v1',[org,client,actor]);
 const recipients=(actor=staff)=>rpc('aura_nutrition_offer_recipients_v1',[org,client,actor]);
 const staffOffers=(actor=staff,after:string|null=null)=>rpc('aura_nutrition_offer_staff_list_v1',[org,client,actor,after]);
 const staffStatus=(request:number,actor=staff)=>rpc('aura_nutrition_offer_request_status_v1',[org,client,actor,id(request)]);
 const studentStatus=(request:number,actor=student)=>rpc('aura_nutrition_offer_decision_status_v1',[org,client,actor,id(request)]);
 const cancel=(offer:string,actor=staff)=>rpc('aura_nutrition_offer_cancel_v1',[org,client,actor,offer]);
 const decide=(offer:{offerId:string;sourceHash:string},req:number,expected:number,op='accept',actor=student)=>rpc('aura_nutrition_offer_decide_v1',[org,client,actor,offer.offerId,id(req),op,expected,offer.sourceHash]);
 const own=()=>rpc('aura_student_nutrition_plan_read',[org,client]);
 const login=async(n:number,age=0)=>{
  await f.asUser(n);
  const claims={sub:id(n),session_id:id(9500+n),exp:Math.floor(Date.now()/1000)+900,aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)-age}]};
  await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(claims)]);
 };
 try{
  await syntheticAuth(f.db);const baseline=await historical(f.db);await install(f.db,files,baseline);
  assert.equal((await entries(f.db)).length,24);
  await nutritionAccess(f);
  const recipe=await save({...documentCommand(15001),body:{...recipeBody(),notes:'Synthetic recipe preparation: no added salt'}});
  const recipePub=await save({...documentCommand(15002),documentId:recipe.documentId,expectedRevision:1,operation:'publish',body:null,reason:'Synthetic recipe publication'});
  const body=planBody();body.meals[0].primary={source:'recipe',recipeId:recipe.documentId,revision:recipePub.revision};
  const draft=await save({...documentCommand(15003,'plan'),body});
  const publish=async(expected:number,request:number)=>save({...documentCommand(request,'plan'),documentId:draft.documentId,expectedRevision:expected,operation:'publish',body:null,reason:'Synthetic publication'});
  const revise=async(expected:number,request:number)=>save({...documentCommand(request,'plan'),documentId:draft.documentId,expectedRevision:expected,body:{...body,title:'Synthetic plan '+expected},reason:'Synthetic revision'});
  const firstPub=await publish(1,15004);
  await f.db.exec('reset role;');
  for(const n of [2,4,8,7]){
   await f.db.query("insert into auth.mfa_factors(user_id,status,factor_type) values($1,'verified','totp')",[id(n)]);
   await f.db.query("insert into auth.sessions(id,user_id,created_at,aal,factor_id) select $1,user_id,now(),'aal2',id from auth.mfa_factors where user_id=$2",[id(9500+n),id(n)]);
  }
  await f.db.query('insert into public.client_users(organization_id,client_id,user_id) values($1,$2,$3),($1,$4,$5)',[org,client,student,id(101),other]);
  await f.db.query('insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values($1,true,1,$2)',[org,id(1)]);
  await f.db.query('update public.client_users set linked_at=$1 where organization_id=$2 and client_id=$3 and user_id=$4',[linkedAt,org,client,student]);
  // Test all four independent losses and re-grants, not just removing all rights.
  const su=async(sql:string,args:unknown[]=[])=>{await f.db.exec('reset role;');return f.db.query(sql,args);};
  const expectLost=async(old:{offerId:string;sourceHash:string},request:number)=>{
   await login(4);assert.equal(await read(),null);await deny(decide(old,request,0),'PT409');
  };
  const make=async(request:number)=>{await login(2);const result=await create(draft.documentId,firstPub.revision,request);await login(4);const preview=await read();assert.equal(preview.offerId,result.offerId);return preview;};
  const restore=async()=>{
   await su("insert into public.staff_capabilities(organization_id,user_id,module,can_write) values($1,$2,'profile',true) on conflict do nothing",[org,staff]);
   await su('insert into public.client_assignments(organization_id,client_id,user_id) values($1,$2,$3) on conflict do nothing',[org,client,staff]);
   await su('insert into public.nutrition_capabilities(organization_id,user_id,can_write) values($1,$2,true) on conflict(organization_id,user_id) do update set can_write=true',[org,staff]);
  };
  const losses=[
   ["update public.nutrition_capabilities set can_write=false where organization_id=$1 and user_id=$2",[org,staff]],
   ["delete from public.client_assignments where organization_id=$1 and user_id=$2 and client_id=$3",[org,staff,client]],
   ["delete from public.staff_capabilities where organization_id=$1 and user_id=$2 and module='profile'",[org,staff]],
   ["delete from public.organization_members where organization_id=$1 and user_id=$2",[org,staff]]
  ] as const;
  for(let i=0;i<losses.length;i++){
   const old=await make(17000+i*10);
   await su(losses[i][0],[...losses[i][1]]);
   await expectLost(old,17001+i*10);
   await login(2);await deny(cancel(old.offerId));
   if(i===3)await su("insert into public.organization_members(organization_id,user_id,role) values($1,$2,'coach')",[org,staff]);
   await restore();
   await expectLost(old,17002+i*10);
   const invalidations=await su('select reason from app_private.nutrition_offer_authority_invalidations_v2 where offer_id=$1',[old.offerId]);
   assert.deepEqual(invalidations.rows,[{reason:'authority_lost'}]);
  }
  // Another authorized professional may cancel an offer; unassigned cannot.
  const old=await make(17100);
  await login(2);const single=await recipients();assert.deepEqual(single,{recipient:{recipientId:student,linkedAt:single.recipient.linkedAt,clientName:'Synthetic pupil A'}});assert.equal(Date.parse(single.recipient.linkedAt),Date.parse(linkedAt));
  await login(7);await deny(cancel(old.offerId,id(7)));
  await su('insert into public.client_assignments(organization_id,client_id,user_id) values($1,$2,$3)',[org,client,id(7)]);
  await su("insert into public.staff_capabilities(organization_id,user_id,module,can_write) values($1,$2,'profile',true)",[org,id(7)]);
  await su('insert into public.nutrition_capabilities(organization_id,user_id,can_write) values($1,$2,true)',[org,id(7)]);
  await login(7);assert.deepEqual(await cancel(old.offerId,id(7)),{offerId:old.offerId,cancelled:true});
  await login(4);assert.equal(await read(),null);await deny(decide(old,17101,0),'PT409');
  await login(7);
  const a=await create(draft.documentId,firstPub.revision,17102,student,id(7));
  const b=await create(draft.documentId,firstPub.revision,17103,student,id(7));
  assert.notEqual(a.offerId,b.offerId);assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort());
  assert.deepEqual(await create(draft.documentId,firstPub.revision,17102,student,id(7)),{...a,replayed:true});
  const beforeAccept=await staffOffers(id(7));assert.ok(beforeAccept.offers.every((x:any)=>x.documentTitle===body.title));
  await login(4);const pending=await read();assert.equal(pending.offerId,b.offerId);
  await deny(decide({...pending,offerId:a.offerId},17104,0),'PT409');
  assert.equal((await decide(pending,17105,0)).personalRevision,1);
  // New staff request behaves identically after acceptance; no receipt is read
  // or exposed by the create/list/cancel contract.
  await login(7);const afterAccept=await staffOffers(id(7));assert.deepEqual(afterAccept,beforeAccept);
  const c=await create(draft.documentId,firstPub.revision,17106,student,id(7));
  assert.notEqual(c.offerId,b.offerId);assert.deepEqual(Object.keys(c).sort(),Object.keys(b).sort());
  assert.equal(c.replayed,false);
  const beforeWithdraw=await staffOffers(id(7));
  assert.ok(afterAccept.offers.every((x:any)=>!('accepted' in x)&&!('personalRevision' in x)));
  await login(4);assert.equal((await own()).revision,1);
  assert.equal((await decide(pending,17107,1,'withdraw')).personalRevision,2);
  assert.equal((await own()).status,'withdrawn');
  await login(7);assert.deepEqual(await staffOffers(id(7)),beforeWithdraw);const d=await create(draft.documentId,firstPub.revision,17108,student,id(7));
  assert.notEqual(d.offerId,c.offerId);assert.deepEqual(Object.keys(d).sort(),Object.keys(b).sort());
  await login(4);const latest=await read();assert.equal(latest.offerId,d.offerId);
  assert.deepEqual(latest.personalBody,latest.source);
  assert.equal(latest.personalBody.meals[0].primary.snapshot.notes,'Synthetic recipe preparation: no added salt');
  assert.equal((await decide(latest,17109,2)).personalRevision,3);
  assert.deepEqual((await own()).body,latest.source);
  assert.deepEqual(await decide(latest,17109,2),{offerId:d.offerId,operation:'accept',personalRevision:3,replayed:true});
  await deny(decide(latest,17110,3),'PT409');
  assert.equal((await provenance()).sourceState,'available');
  await login(2);await save({...documentCommand(17111,'plan'),documentId:draft.documentId,expectedRevision:2,operation:'withdraw',body:null,reason:'Synthetic safety withdrawal'});
  await login(4);const withdrawnSource=await provenance();assert.equal(withdrawnSource.sourceState,'withdrawn');assert.equal(withdrawnSource.sourceAvailable,false);assert.equal(withdrawnSource.isCurrent,true);assert.equal((await own()).revision,3);
  const exportBefore=await rpc('aura_student_nutrition_plan_export',[org,client]);assert.deepEqual(exportBefore.versions[2].body,latest.source);
  const revisedBody={...latest.personalBody,title:'Synthetic private adjustment'};
  const revisionCommand={contractVersion:1,requestId:id(17112),expectedRevision:3,operation:'revise',body:revisedBody,comment:'Synthetic private edit'};
  const forged=structuredClone(revisedBody);forged.meals[0].primary.snapshot.notes='Forged professional note';
  await deny(rpc('aura_student_nutrition_plan_change',[org,client,JSON.stringify({...revisionCommand,body:forged})]),'22023');
  assert.equal((await own()).revision,3);
  assert.equal((await rpc('aura_student_nutrition_plan_change',[org,client,JSON.stringify(revisionCommand)])).planRevision,4);
  assert.deepEqual((await own()).body,revisedBody);
  const exportAfter=await rpc('aura_student_nutrition_plan_export',[org,client]);assert.deepEqual(exportAfter.versions[2].body,latest.source);assert.deepEqual(exportAfter.versions[3].body,revisedBody);
  await deny(f.db.query('select * from app_private.nutrition_offer_authority_invalidations_v2'));
  await f.db.exec('reset role;set role anon');await deny(read());await deny(f.db.query('select * from app_private.nutrition_offer_authority_invalidations_v2'));
  await f.db.exec('reset role');
  assert.deepEqual(await historical(f.db),baseline);
  assert.equal((await entries(f.db)).length,24);
  const surviving=await f.db.query<{id:string}>('select o.id from app_private.nutrition_plan_offers_v1 o where not exists(select 1 from app_private.nutrition_plan_offer_cancellations_v1 c where c.offer_id=o.id) and not exists(select 1 from app_private.nutrition_offer_authority_invalidations_v2 i where i.offer_id=o.id)');
  assert.deepEqual(surviving.rows,[{id:d.offerId}]);
  // RN-10: use actual writes, then compare keyset pages to exact SQL order.
  await login(2);
  const paginationDraft=await save({...documentCommand(17200,'plan'),body});
  const paginationPub=await save({...documentCommand(17201,'plan'),documentId:paginationDraft.documentId,expectedRevision:1,operation:'publish',body:null,reason:'Synthetic pagination'});
  for(let n=0;n<23;n++)await create(paginationDraft.documentId,paginationPub.revision,17202+n);
  const first=await staffOffers(),second=await staffOffers(staff,first.nextCursor);
  assert.equal(first.offers.length,20);assert.equal(first.nextCursor,first.offers[19].offerId);assert.equal(second.nextCursor,null);
  const ordered=[...first.offers,...second.offers].map((o:any)=>o.offerId);
  assert.equal(new Set(ordered).size,ordered.length);
  await deny(staffOffers(staff,d.offerId));await deny(staffOffers(staff,id(19999)));
  await f.db.exec('reset role;');
  const expectedOrder=await f.db.query<{id:string}>('select id from app_private.nutrition_plan_offers_v1 where organization_id=$1 and client_id=$2 and actor=$3 order by created_at desc,id desc',[org,client,staff]);
  assert.deepEqual(ordered,expectedOrder.rows.map(o=>o.id));
  await login(2);assert.deepEqual(await staffOffers(staff,ordered.at(-1)!),{offers:[],nextCursor:null});
 }finally{await f.db.close();}
});


test('RN-03: read-only schema inventory discovers direct, transitive and unkeyed personal-data candidates',async()=>{
 const files=await sources(true),f=await foundationFixture();
 const sql=await readFile(new URL('../scripts/privacy-schema-inventory.sql',import.meta.url),'utf8');
 type Row={relation:string;account_dependent:boolean;client_dependent:boolean;rls_enabled:boolean;
  identity_candidates:string[];content_candidates:string[];outbound_fks:{target:string;deleteAction:string}[];
  columns:{name:string;hasOutgoingFk:boolean}[];triggers:{name:string;definition:string}[]};
 const inventory=async()=> (await f.db.query<Row>(sql)).rows;
 const need=(rows:Row[],name:string)=>{const r=rows.find(x=>x.relation===name);assert.ok(r,name);return r;};
 try{
  await syntheticAuth(f.db);const baseline=await historical(f.db);
  for(const [name,blob] of [
   ['review/nutrition-plan-offer-v1.sql','efb1197c145f849eb2cf7cb4b89d9b5f2706ae13'],
   ['review/nutrition-plan-offer-discovery-v1.sql','a4d385a5ee9b2d0731c22060666b04a8fa5d410e'],
   ['review/nutrition-plan-offer-lifecycle-v2.sql','b5562d63908d9003239314493b314b59b22e25aa']
  ]) files.push(verifiedSource(name,blob,await readFile(new URL('../supabase/'+name,import.meta.url))));
  await install(f.db,files,baseline);
  const clientsBefore=(await f.db.query('select id from public.clients order by id')).rows;
  await f.db.exec('begin read only;');
  let rows:Row[];
  try{rows=await inventory();assert.deepEqual(await inventory(),rows);}
  finally{await f.db.exec('rollback;');}
  const plan=need(rows,'app_private.nutrition_personal_plan_versions');
  assert.equal(plan.account_dependent,true);assert.equal(plan.client_dependent,true);assert.equal(plan.rls_enabled,true);
  assert.ok(plan.outbound_fks.some(x=>x.target==='auth.users'&&x.deleteAction==='NO ACTION'));
  assert.ok(plan.content_candidates.includes('body'));assert.ok(plan.triggers.some(x=>/immutable/.test(x.name)));
  const receipt=need(rows,'app_private.nutrition_plan_offer_receipts_v1');
  assert.equal(receipt.account_dependent,true);
  assert.ok(receipt.outbound_fks.some(x=>x.target==='app_private.nutrition_personal_plan_versions'));
  assert.equal(need(rows,'app_private.nutrition_offer_authority_invalidations_v2').account_dependent,true);
  assert.equal(need(rows,'app_private.training_versions_v1').account_dependent,true);
  assert.equal(need(rows,'app_private.recovery_days_v1').account_dependent,true);
  assert.equal(need(rows,'public.assessments').client_dependent,true);
  const request=need(rows,'app_private.privacy_requests');
  assert.ok(request.identity_candidates.includes('requested_by'));
  assert.equal(request.columns.find(x=>x.name==='requested_by')?.hasOutgoingFk,false);
  // Unanticipated stores must appear; do not rely on a frozen table whitelist.
  await f.db.exec('begin;create table app_private.synthetic_unclassified_privacy_probe(subject_id uuid,body jsonb);');
  try{const probe=need(await inventory(),'app_private.synthetic_unclassified_privacy_probe');
   assert.equal(probe.account_dependent,false);assert.equal(probe.client_dependent,false);
   assert.ok(probe.identity_candidates.includes('subject_id'));assert.ok(probe.content_candidates.includes('body'));
  }finally{await f.db.exec('rollback;');}
  assert.deepEqual(await inventory(),rows);
  assert.deepEqual((await f.db.query('select id from public.clients order by id')).rows,clientsBefore);
  assert.deepEqual(await historical(f.db),baseline);assert.equal((await entries(f.db)).length,23);
 }finally{await f.db.close();}
});
