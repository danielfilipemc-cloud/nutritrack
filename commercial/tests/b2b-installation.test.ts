// Disposable PGlite rehearsal ONLY. No generated deployment SQL, remote client,
// provider Auth modifications, or promotion of historical migration records.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {migrationBundle} from '../scripts/migration-bundle';
import {foundationFixture,id} from './foundation-fixture';

const prepared=[
 ['20261113225824_nutrition_personal_access.sql','b94c7bcc78a4a55fe349e55cd0b662ff4471bdcc'],
 ['20261113225825_nutrition_personal_targets.sql','df7cd2db6f7984325d41033855d87d50cb6b3a60'],
 ['20261114003207_nutrition_personal_export.sql','e077f788572ca3227c31067d040570a0a22fe68b'],
 ['20261114234627_nutrition_personal_plan_reference.sql','fbce3cb127e401e7c2c1401e45d2ad3869f687fc'],
 ['20261115004835_nutrition_personal_plan_changes.sql','cc95c27a7abc24168875d79e4bd2660bf62dcf61'],
 ['20261115235255_private_participant_daily_session.sql','cee2fdc7e605a84ca57e202627167d8227b2a896'],
 ['20261116154212_participant_thirty_day_sessions.sql','6df3ff040347872b6741d44ba2dc4c3391c6127d'],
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
async function sources(){
 const inventory=JSON.parse(await readFile(new URL('../docs/review/aura-release-inventory.json',import.meta.url),'utf8')) as {version:number;scope:string;sources:{file:string;blobSha:string}[]};
 assert.equal(inventory.version,1);assert.equal(inventory.scope,'disposable-review-only');
 const prefix=inventory.sources.slice(0,review.length);
 assert.deepEqual(prefix.map(s=>s.file),review);
 const manifest=[...prepared.map(([file,blobSha])=>({name:'prepared/'+file,blobSha})),...prefix.map(s=>({name:'review/'+s.file,blobSha:s.blobSha}))];
 assert.equal(new Set(manifest.map(s=>s.name)).size,16);
 return Promise.all(manifest.map(async s=>verifiedSource(s.name,s.blobSha,await readFile(new URL('../supabase/'+s.name,import.meta.url)))));
}
const historical=async(db:PGlite)=>(await db.query<{name:string;checksum:string}>('select name,checksum from app_private.aura_migrations order by name')).rows;
const entries=async(db:PGlite)=>(await db.query<Entry>('select position,name,checksum from '+ledger+' order by position')).rows;
const expectedEntries=(files:Source[]):Entry[]=>files.map((s,i)=>({position:i+1,name:s.name,checksum:s.checksum}));
async function syntheticAuth(db:PGlite){
 await db.exec("create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz,aal text,factor_id uuid);create table auth.mfa_factors(user_id uuid,status text,factor_type text,id uuid default gen_random_uuid());alter table auth.users add column banned_until timestamptz;");
}
// The only accepted rehearsal states are zero or all 16 entries. No partial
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
