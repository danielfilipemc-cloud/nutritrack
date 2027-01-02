/** PREPARE ONLY. Builds the SQL that takes an EXISTING database to the reviewed delivery schema. No connection, no accounts, no data.
 * Accepts exactly two starting points, 17 or 19 historical migrations, recognised by ledger and by structure.
 * Everything runs in one transaction and is only committed if the final structure is the reviewed one. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
import {fingerprintCategories,fingerprintQuery} from './delivery-fingerprint';
import {migrationBundle} from './migration-bundle';
import {offerSqlBundle} from './personal-offers-sources';
export type Fingerprint=Record<typeof fingerprintCategories[number],string>;
const quote=(s:string)=>"'"+s.replaceAll("'","''")+"'",json=(v:unknown)=>quote(JSON.stringify(v))+'::jsonb';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
export const seventeen='20261016233912_sensitive_reads_aal2.sql';
/** Only what the sources need from the provider's own auth schema, for the in-memory reference. */
export const authStub=`create role anon;create role authenticated;create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,banned_until timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz,aal text,factor_id uuid);
create table auth.mfa_factors(user_id uuid,status text,factor_type text,id uuid default gen_random_uuid());
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema public,auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;`;
export const memoryMigrations=async(through?:string)=>(await migrationBundle({through})).replace('create extension if not exists pgcrypto;','');
const ledgerOf=(bundle:string)=>Object.fromEntries([...bundle.matchAll(/insert into app_private\.aura_migrations\(name,checksum\) values \('([^']+)','([a-f0-9]{64})'\)/g)].map(m=>[m[1],m[2]]));
export async function readFingerprint(db:PGlite){
 await db.exec('begin;set local search_path=pg_catalog');
 try{return Object.values((await db.query<Record<string,Fingerprint>>(fingerprintQuery)).rows[0])[0];}finally{await db.exec('rollback');}
}
/** Restoring a backup makes PostgreSQL read each rule again and print it with other parentheses. This reproduces that exact form. */
export const rereadRules=`do $reread$ declare c record; begin
 for c in select conrelid::regclass::text as t,conname,pg_get_constraintdef(oid) as d from pg_constraint where contype='c' and connamespace in ('public'::regnamespace,'app_private'::regnamespace) loop
  execute format('alter table %s drop constraint %I',c.t,c.conname);execute format('alter table %s add constraint %I %s',c.t,c.conname,c.d);
 end loop;end;$reread$;`;
export type StartingPoint={migrations:17|19;restored:boolean;start:Fingerprint;final:Fingerprint};
async function startingPoints(){
 const sources='begin;'+(await offerSqlBundle()).map(s=>s.sql).join('\n')+'\ncommit;',points:StartingPoint[]=[];
 for(const migrations of [17,19] as const)for(const restored of [false,true]){
  const db=new PGlite();
  try{
   await db.exec(authStub);await db.exec(await memoryMigrations(migrations===17?seventeen:undefined));if(restored)await db.exec(rereadRules);
   const start=await readFingerprint(db);await db.exec(await memoryMigrations());await db.exec(sources);points.push({migrations,restored,start,final:await readFingerprint(db)});
  }finally{await db.close();}
 }
 return points;
}
export async function deliveryPackage(){
 const history=await migrationBundle(),ledger17=ledgerOf(await migrationBundle({through:seventeen})),ledger19=ledgerOf(history);
 assert.equal(Object.keys(ledger17).length,17);assert.equal(Object.keys(ledger19).length,19);
 const body=history.replace(/^begin;\n/,'').replace(/commit;\n$/,'');assert.equal(body.length,history.length-'begin;\n'.length-'commit;\n'.length);
 const sources=await offerSqlBundle(),points=await startingPoints();
 for(const s of sources)assert.doesNotMatch(s.sql.replace(/\$([a-z_]*)\$[\s\S]*?\$\1\$/gi,''),/^\s*(begin|commit|rollback)\s*;/im,s.name+' must not control the transaction');
 const manifest={scope:'aura-delivery-existing-database',startingPoints:points,migrations:ledger19,sources:sources.map(({name,sha256})=>({name,sha256})),createsAccounts:false,includesPersonalContent:false};
 const sql=`-- AURA delivery schema for an EXISTING database with exactly 17 or 19 historical migrations.
-- The installation is ONE statement: PostgreSQL applies all of it or none of it, even if the client reconnects or ignores errors.
-- Run: psql -X -v ON_ERROR_STOP=1 -f install.sql  (as the postgres role, with the application stopped).
-- Take and restore a backup first. Confirm the project by hand: SQL cannot tell one project from another.
-- Success: no error AND the final row, with ${sources.length} sources and the time of this run. If the connection drops, repeat only the last query.
-- Not compared, check by hand: the definition of auth.uid(), event triggers, service_role rights, other schemas and roles,
-- CREATE on schema public for other roles, and any right of roles named supabase_*.
rollback;
do $aura_package$ begin execute $aura_body$
set local lock_timeout='5s';
select pg_advisory_xact_lock(hashtextextended('aura-delivery-package',0));
create function pg_temp.aura_fingerprint() returns jsonb language sql set search_path=pg_catalog as $aura_fingerprint$
${fingerprintQuery}
$aura_fingerprint$;
create function pg_temp.aura_difference(found jsonb,wanted jsonb) returns text language sql set search_path=pg_catalog as
$$select string_agg(key,', ' order by key) from jsonb_each(wanted) where value is distinct from found->key$$;
create function pg_temp.aura_points() returns jsonb language sql as $aura_points$select ${json(points)}$aura_points$;
do $aura_guard$
declare ledger jsonb; found jsonb; point jsonb; difference text; foreign_owner text; exposure text; applied integer;
begin
 if to_regclass('app_private.aura_delivery_installation') is not null then raise exception 'AURA package: already installed, or its record exists. Nothing was changed.';end if;
 if to_regclass('app_private.aura_migrations') is null then raise exception 'AURA package refused: no migration ledger. Nothing was changed.';end if;
 if to_regclass('auth.users') is null or to_regclass('auth.sessions') is null or to_regclass('auth.mfa_factors') is null then raise exception 'AURA package refused: authentication tables missing. Nothing was changed.';end if;
 lock table app_private.aura_migrations in share row exclusive mode;
 select jsonb_object_agg(name,checksum) into ledger from app_private.aura_migrations;
 if ledger=${json(ledger17)} then applied:=17;
 elsif ledger=${json(ledger19)} then applied:=19;
 else raise exception 'AURA package refused: the migration ledger is not one of the two reviewed starting points. Nothing was changed.';end if;
 found:=pg_temp.aura_fingerprint();
 select p into point from jsonb_array_elements(pg_temp.aura_points()) p where (p->>'migrations')::integer=applied and p->'start'=found;
 if point is null then
  select pg_temp.aura_difference(found,p->'start') into difference from jsonb_array_elements(pg_temp.aura_points()) p where (p->>'migrations')::integer=applied order by (select count(*) from jsonb_each(p->'start') e where e.value is distinct from found->e.key) limit 1;
  raise exception 'AURA package refused: the structure differs from the reviewed one in: %. Nothing was changed.',difference;
 end if;
 select string_agg(name,', ' order by name) into foreign_owner from (
  select c.oid::regclass::text as name from pg_class c where c.relnamespace in ('public'::regnamespace,'app_private'::regnamespace) and c.relkind in ('r','p','v','m') and c.relowner<>(select oid from pg_roles where rolname=current_user) and not exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e')
  union all select p.oid::regprocedure::text from pg_proc p where p.pronamespace in ('public'::regnamespace,'app_private'::regnamespace) and p.proowner<>(select oid from pg_roles where rolname=current_user) and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')) o;
 if foreign_owner is not null then raise exception 'AURA package refused: objects belong to another role: %. Nothing was changed.',left(foreign_owner,300);end if;
 select string_agg(distinct problem,', ' order by problem) into exposure from (
  select 'schema owner '||nspname as problem from pg_namespace where nspname='app_private' and nspowner<>(select oid from pg_roles where rolname=current_user)
  union all select 'attributes of '||rolname from pg_roles where rolname in ('anon','authenticated') and (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication)
  union all select 'memberships of '||r.rolname from pg_auth_members m join pg_roles r on r.oid=m.member where r.rolname in ('anon','authenticated')
  union all select 'trigger on '||tgrelid::regclass::text from pg_trigger where not tgisinternal and tgrelid in (to_regclass('auth.users'),to_regclass('auth.sessions'),to_regclass('auth.mfa_factors'))
  union all select 'view outside the application: '||v.oid::regclass::text from pg_rewrite w join pg_class v on v.oid=w.ev_class join pg_depend d on d.classid='pg_rewrite'::regclass and d.objid=w.oid and d.refclassid='pg_class'::regclass join pg_class t on t.oid=d.refobjid where v.relkind in ('v','m') and v.relnamespace not in ('public'::regnamespace,'app_private'::regnamespace) and t.relnamespace in ('public'::regnamespace,'app_private'::regnamespace) and not exists(select 1 from pg_depend e where e.deptype='e' and (e.classid='pg_class'::regclass and e.objid in (v.oid,t.oid)))
  union all select 'inheritance between '||i.inhrelid::regclass::text||' and '||i.inhparent::regclass::text from pg_inherits i join pg_class c on c.oid in (i.inhrelid,i.inhparent) where c.relkind in ('r','p','f') and c.relnamespace in ('public'::regnamespace,'app_private'::regnamespace)
  union all select 'rights of '||g.rolname from (select c.relacl acl,c.oid,'pg_class'::regclass class from pg_class c where c.relnamespace in ('public'::regnamespace,'app_private'::regnamespace) union all select a.attacl,a.attrelid,'pg_class'::regclass from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace in ('public'::regnamespace,'app_private'::regnamespace) union all select p.proacl,p.oid,'pg_proc'::regclass from pg_proc p where p.pronamespace in ('public'::regnamespace,'app_private'::regnamespace) union all select n.nspacl,n.oid,'pg_namespace'::regclass from pg_namespace n where n.nspname='app_private') o cross join lateral aclexplode(o.acl) x join pg_roles g on g.oid=x.grantee where g.rolname not in (current_user,'postgres','anon','authenticated','service_role') and g.rolname not like 'supabase\\_%' and not exists(select 1 from pg_depend e where e.deptype='e' and e.classid=o.class and e.objid=o.oid)) p;
 if exposure is not null then raise exception 'AURA package refused: unexpected access: %. Nothing was changed.',left(exposure,300);end if;
 perform set_config('aura.delivery_base',applied::text,true);
 perform set_config('aura.delivery_final',(point->'final')::text,true);
end;$aura_guard$;
${body}
${sources.map(s=>`do $aura_step$begin raise notice 'installing ${s.name}';end$aura_step$;\n`+s.sql).join('\n')}
create table app_private.aura_delivery_installation(id boolean primary key default true check(id),starting_migrations integer not null check(starting_migrations in (17,19)),sources jsonb not null,installed_at timestamptz not null default statement_timestamp());
alter table app_private.aura_delivery_installation enable row level security;
revoke all on app_private.aura_delivery_installation from public,anon,authenticated;
insert into app_private.aura_delivery_installation(starting_migrations,sources) values(current_setting('aura.delivery_base')::integer,${json(manifest.sources)});
do $aura_result$
declare difference text;
begin
 if (select jsonb_object_agg(name,checksum) from app_private.aura_migrations) is distinct from ${json(ledger19)} then raise exception 'AURA package refused: unexpected final ledger. Nothing was installed.';end if;
 difference:=pg_temp.aura_difference(pg_temp.aura_fingerprint(),current_setting('aura.delivery_final')::jsonb);
 if difference is not null then raise exception 'AURA package refused: the final structure differs in: %. Nothing was installed.',difference;end if;
end;$aura_result$;
drop function pg_temp.aura_points();
drop function pg_temp.aura_difference(jsonb,jsonb);
drop function pg_temp.aura_fingerprint();
notify pgrst,'reload schema';
$aura_body$;end;$aura_package$;
-- Keeps the installation in tools that do not save by themselves; elsewhere it only gives a harmless warning.
commit;
select 'installed' as result,starting_migrations,jsonb_array_length(sources) as sources,installed_at from app_private.aura_delivery_installation;
`;
 assert.equal(sql.split('$aura_body$').length,3);assert.equal(sql.split('$aura_package$').length,3);
 return {sql,manifest:{...manifest,packageSha256:sha(sql)}};
}
if(process.argv.includes('--prepare')&&resolve(process.argv[1]||'')===fileURLToPath(import.meta.url))void(async()=>{
 const plan=await deliveryPackage(),root=new URL('../.aura-integration/delivery-package/',import.meta.url);await mkdir(root,{recursive:true});
 await writeFile(new URL('install.sql',root),plan.sql);await writeFile(new URL('install.json',root),JSON.stringify(plan.manifest,null,2)+'\n');
 console.log(JSON.stringify({preparedOnly:true,packageSha256:plan.manifest.packageSha256,sources:plan.manifest.sources.length,bytes:plan.sql.length}));
})().catch(error=>{console.error('Delivery package preparation failed. No database was contacted.',error instanceof Error?error.message:'');process.exitCode=1;});
