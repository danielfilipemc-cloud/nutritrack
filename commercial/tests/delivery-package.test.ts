// In-memory databases only. The generated SQL is never sent anywhere by these tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {authStub,deliveryPackage,memoryMigrations,readFingerprint,rereadRules,seventeen} from '../scripts/delivery-package';
import {upgradeBoundFiles} from '../scripts/delivery-upgrade-local';
import {sha256Lf} from '../scripts/personal-recipes-sources';
import {id} from './foundation-fixture';
const built=deliveryPackage();
async function populated(through?:string){
 const db=new PGlite();await db.exec(authStub);await db.exec(await memoryMigrations(through));
 await db.exec(`insert into auth.users(id,email,email_confirmed_at) values('${id(1)}','owner@example.invalid',now()),('${id(2)}','coach@example.invalid',now()),('${id(4)}','student@example.invalid',now());
 insert into organizations(id,name) values('${id(10)}','Synthetic A'),('${id(20)}','Synthetic B');
 insert into organization_members(organization_id,user_id,role) values('${id(10)}','${id(1)}','owner'),('${id(10)}','${id(2)}','coach'),('${id(20)}','${id(1)}','owner');
 insert into clients(id,organization_id,full_name) values('${id(100)}','${id(10)}','Synthetic pupil A'),('${id(200)}','${id(20)}','Synthetic pupil B');`);
 if(!through)await db.exec(`begin;insert into nutrition_meals(id,organization_id,client_id,current_revision,created_by) values('${id(300)}','${id(10)}','${id(100)}',1,'${id(2)}');
  insert into nutrition_meal_versions(meal_id,organization_id,client_id,revision,consumed_on,meal_kind,recorded_by) values('${id(300)}','${id(10)}','${id(100)}',1,'2026-12-01','lunch','${id(2)}');commit;`);
 return db;
}
/** Columns added by the package are allowed only when empty; every earlier column must keep its value. */
function kept(after:Record<string,unknown>,before:Record<string,unknown>){
 for(const [table,rows] of Object.entries(before)){
  const now=after[table] as {row:Record<string,unknown>}[],old=rows as {row:Record<string,unknown>}[];assert.equal(now.length,old.length,table);
  const names=Object.keys(old[0]?.row||{}),seen=now.map(r=>{for(const [k,v] of Object.entries(r.row))if(!names.includes(k))assert.equal(v,null,table+'.'+k);return JSON.stringify(names.map(k=>r.row[k]));});
  assert.deepEqual(seen.sort(),old.map(r=>JSON.stringify(names.map(k=>r.row[k]))).sort(),table);
 }
}
const tablesOf=async(db:PGlite)=>(await db.query<{t:string}>("select c.oid::regclass::text t from pg_class c where c.relnamespace in ('public'::regnamespace,'app_private'::regnamespace,'auth'::regnamespace) and c.relkind='r' order by 1")).rows.map(r=>r.t);
async function records(db:PGlite,tables:string[]){
 const out:Record<string,unknown>={};
 for(const t of tables)out[t]=(await db.query(`select to_jsonb(x) as row from ${t} x order by to_jsonb(x)::text`)).rows;
 return out;
}
const settled=async(db:PGlite)=>{await db.exec('rollback');};
async function refused(db:PGlite,sql:string,reason:RegExp){
 const tables=await tablesOf(db),before=[await readFingerprint(db),await records(db,tables)];
 await assert.rejects(db.exec(sql),reason,String(reason));await settled(db);
 assert.deepEqual(await tablesOf(db),tables);assert.deepEqual([await readFingerprint(db),await records(db,tables)],before);
}
test('delivery package takes populated databases with 17 or 19 migrations to the same reviewed schema and keeps every record',async()=>{
 const {sql,manifest}=await built;assert.equal((await deliveryPackage()).sql,sql);
 const [first,restoredFirst]=manifest.startingPoints;assert.equal(manifest.startingPoints.length,4);assert.notEqual(first.start.constraints,restoredFirst.start.constraints);assert.deepEqual({...first.start,constraints:''},{...restoredFirst.start,constraints:''});
 for(const {migrations:count,restored,start,final} of manifest.startingPoints){
  const db=await populated(count===17?seventeen:undefined);
  try{
   if(restored)await db.exec(rereadRules);assert.deepEqual(await readFingerprint(db),start);
   const tables=(await tablesOf(db)).filter(t=>t!=='app_private.aura_migrations'),before=await records(db,tables);
   assert.ok((before.clients as unknown[]).length===2);
   await db.exec(sql);
   assert.deepEqual(await readFingerprint(db),final);kept(await records(db,tables),before);if(count===19)assert.equal((before.nutrition_meals as unknown[]).length,1);
   assert.deepEqual((await db.query('select starting_migrations,sources from app_private.aura_delivery_installation')).rows,[{starting_migrations:count,sources:manifest.sources}]);
   for(const role of ['anon','authenticated']){await db.exec('set role '+role);await assert.rejects(db.query('select * from app_private.aura_delivery_installation'),/permission denied/);await db.exec('reset role');}
   await refused(db,sql,/already installed/);
  }finally{await db.close();}
 }
});
test('delivery package refuses anything it does not recognise and names what differs',async()=>{
 const {sql}=await built,db=await populated();
 const cases:[string,RegExp][]=[
  ["update app_private.aura_migrations set checksum=repeat('0',64) where name='schema.sql'",/ledger is not one/],
  ["insert into app_private.aura_migrations(name,checksum) values('unknown.sql',repeat('0',64))",/ledger is not one/],
  ["delete from app_private.aura_migrations where name='migrations/20261018204504_nutrition_transactions.sql'",/ledger is not one/],
  ['alter table public.clients add column extra text',/differs from the reviewed one in: columns/],
  ['grant select on app_private.aura_migrations to authenticated',/reviewed one in: rights/],
  ['alter table public.clients disable row level security',/reviewed one in: relations/],
  ['create policy extra on public.clients for select to anon using(true)',/reviewed one in: policies/],
  ['create table public.leftover(id integer)',/reviewed one in: .*relations/],
  ['create function public.leftover() returns integer language sql as $$select 1$$',/reviewed one in: functions/],
  ['create index leftover on public.clients(full_name)',/reviewed one in: indexes/],
  ['create rule leftover as on update to public.clients do also select 1',/reviewed one in: rules/],
  ["create type public.leftover as enum('a')",/reviewed one in: types/],
  ['create role helper bypassrls;grant select on public.clients to helper',/unexpected access: rights of helper/],
  ['create role helper;grant select(full_name) on public.clients to helper',/unexpected access: rights of helper/],
  ['alter role anon bypassrls',/unexpected access: attributes of anon/],
  ['create role helper;grant helper to authenticated',/unexpected access: memberships of authenticated/],
  ['create role helper;alter schema app_private owner to helper',/unexpected access: .*schema owner app_private/],
  ['create function auth.leftover() returns trigger language plpgsql as $$begin return new;end$$;create trigger leftover before insert on auth.users for each row execute function auth.leftover()',/unexpected access: trigger on auth.users/],
  ['create schema other;create view other.leftover as select * from public.clients',/unexpected access: view outside the application: other.leftover/],
  ['create schema other;create table other.parent(id uuid not null,full_name text not null);alter table public.clients inherit other.parent;grant usage on schema other to anon;grant select on other.parent to anon',/unexpected access: inheritance between clients and other.parent/],
  ['create schema other;create table other.child() inherits(public.clients)',/unexpected access: inheritance between other.child and clients/],
  ['grant maintain on public.clients to anon',/reviewed one in: rights/],
  ['create role someone_else;alter table public.clients owner to someone_else',/belong to another role: .*clients/],
  ['create table app_private.aura_delivery_installation(id integer)',/already installed, or its record exists/],
  ['drop table auth.sessions',/authentication tables missing/],
  ['drop table app_private.aura_migrations',/no migration ledger/],
 ];
 try{
  for(const [change,reason] of cases){
   // The package begins with rollback, so each change is committed in a copy of the database.
   const copy=await PGlite.create({loadDataDir:await db.dumpDataDir('none')});
   try{const changed=await copy.exec(change);if(/^(update|delete|insert)/.test(change))assert.equal(changed[0].affectedRows,1,change);if(/drop table auth|drop table app/.test(change)){await assert.rejects(copy.exec(sql),reason,change);await settled(copy);}else await refused(copy,sql,reason);}finally{await copy.close();}
  }
 }finally{await db.close();}
});
test('a tool that opens a transaction before every statement and never saves still keeps a successful installation',async()=>{
 const {sql,manifest}=await built,db=await populated(seventeen),start=sql.indexOf('do $aura_package$'),end=sql.indexOf('$aura_package$;',start)+'$aura_package$;'.length,rest=sql.slice(end).replace(/^--.*$/gm,'').trim();
 assert.match(sql.slice(0,start).replace(/^--.*$/gm,'').trim(),/^rollback;$/);assert.match(rest,/^commit;\s*select 'installed'[^;]*;$/);
 try{
  await db.exec('begin');await db.exec('rollback');await db.exec('begin');await db.exec(sql.slice(start,end));await db.exec('commit');
  await db.exec('begin');await db.exec(rest.slice('commit;'.length));await db.exec('rollback');
  assert.equal((await db.query('select 1 from app_private.aura_delivery_installation')).rows.length,1);assert.deepEqual(await readFingerprint(db),manifest.startingPoints[0].final);
 }finally{await db.close();}
});
test('a failure at any step of the delivery package leaves the database exactly as it was, and it installs afterwards',async()=>{
 const {sql,manifest}=await built,db=await populated(seventeen);
 try{
  const fail="do $f$begin raise exception 'synthetic failure';end$f$;\n";
  for(const s of manifest.sources){const mark=`do $aura_step$begin raise notice 'installing ${s.name}';`;assert.equal(sql.split(mark).length,2);await refused(db,sql.replace(mark,()=>fail+mark),/synthetic failure/);}
  await refused(db,sql.replace('do $aura_result$',()=>fail+'do $aura_result$'),/synthetic failure/);
  await refused(db,sql.replace('do $aura_result$',()=>'create table public.unexpected(id integer);\ndo $aura_result$'),/final structure differs in: .*relations/);
  await db.exec(sql);assert.deepEqual(await readFingerprint(db),manifest.startingPoints[0].final);
 }finally{await db.close();}
});
// The rehearsal writes this file only after a real local PASS. Never edit its hashes by hand.
test('delivery upgrade evidence matches this exact package and rehearsal, without credentials',async()=>{
 const e=JSON.parse(await readFile(new URL('../docs/review/delivery-upgrade-evidence.json',import.meta.url),'utf8')),{manifest}=await built;
 assert.equal(e.scope,'synthetic-local-delivery-upgrade');assert.equal(e.status,'PASS');assert.equal(e.target,'http://127.0.0.1:64321');assert.equal(e.packageSha256,manifest.packageSha256);assert.equal(e.checks.length,9);
 assert.deepEqual(Object.keys(e.files),[...upgradeBoundFiles]);
 for(const [path,digest] of Object.entries(e.files))assert.equal(sha256Lf(await readFile(new URL('../'+path,import.meta.url),'utf8')),digest,path);
 assert.ok(!/access_token|refresh_token|sb_secret_|eyJ|@example\.invalid/.test(JSON.stringify(e)));
});
