/** Synthetic-only rehearsal of the delivery package over a COPY of a populated local database, with real PostgreSQL, Auth and API.
 * The source stack is only read. The copy lives in its own disposable stack. Never accepts a cloud target. */
import assert from 'node:assert/strict';
import {execFile,execFileSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {createClient} from '@supabase/supabase-js';
import {fingerprintQuery} from './delivery-fingerprint';
import {deliveryPackage} from './delivery-package';
import {sha256Lf} from './personal-recipes-sources';
const app=new URL('../',import.meta.url),target='http://127.0.0.1:64321',source='supabase_db_aura-foundations-local',copy='supabase_db_aura-delivery-upgrade-local';
export const upgradeBoundFiles=['scripts/delivery-upgrade-local.ts','scripts/delivery-package.ts','scripts/delivery-fingerprint.ts','scripts/migration-bundle.ts','scripts/personal-offers-sources.ts','scripts/start-delivery-upgrade-wsl.sh','supabase/local-validation/config.toml'];
const docker=['-d','AURA-Dev','--','docker','--host=unix:///var/run/docker.sock'],checks:string[]=[];
let phase='guard';
const pass=(name:string)=>{checks.push(name);console.log('PASS '+checks.length+': '+name);};
const psql=(container:string,user:string,stop=true)=>[...docker,'exec','-i','-e','PGOPTIONS='+(user==='supabase_admin'?'-c session_replication_role=replica':''),container,'psql','-U',user,'-d','postgres','-X','-q','-A','-t','-v','ON_ERROR_STOP='+(stop?1:0)];
const run=(args:string[],input='')=>execFileSync('wsl.exe',args,{input,encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:2**28,stdio:['pipe','pipe','pipe']}).trim();
const sql=(input:string)=>run(psql(copy,'postgres'),input);
/** Runs a whole package file; returns whether psql succeeded and its messages. */
const file=(input:string,stop=true)=>new Promise<{ok:boolean;out:string;error:string}>(resolve=>{const child=execFile('wsl.exe',psql(copy,'postgres',stop),{windowsHide:true,timeout:120000,maxBuffer:2**28},(error,stdout,stderr)=>resolve({ok:!error,out:stdout.trim(),error:stderr}));child.stdin!.on('error',()=>undefined);child.stdin!.end(input);});
const fingerprint=()=>JSON.parse(sql('begin read only;set local search_path=pg_catalog;'+fingerprintQuery+';rollback;'));
const tables=(container:string)=>run(psql(container,'postgres'),"select n.nspname||'.'||quote_ident(c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','app_private') and c.relkind='r' or n.nspname='auth' and c.relname in ('users','identities') order by 1").split(/\r?\n/);
/** Number of rows and digest of every record, table by table. */
const records=(container:string,names:string[])=>JSON.parse(run(psql(container,'postgres'),'begin read only;set local timezone=\'UTC\';select jsonb_build_object('+names.map(t=>`'${t}',(select count(*)||':'||coalesce(encode(sha256(convert_to(string_agg(r,E'\\n' order by r collate "C"),'UTF8')),'hex'),'') from (select to_jsonb(x)::text r from ${t} x) y)`).join(',')+');rollback;')) as Record<string,string>;
async function main(){
 assert.equal(process.env.AURA_UPGRADE_CONFIRM,'aura-delivery-upgrade-local');
 for(const name of ['DATABASE_URL','SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','DOCKER_HOST','DOCKER_CONTEXT'])assert.ok(!process.env[name],'Override forbidden: '+name);
 const status=JSON.parse(await readFile(new URL('.aura-integration/local-runtime/upgrade/status.private.json',app),'utf8')) as Record<string,string>;assert.equal(status.API_URL,target);
 const {sql:install,manifest}=await deliveryPackage(),synthetic="select count(*) from auth.users where email is null or email not like '%@example.invalid'";

 const point=manifest.startingPoints.find(p=>p.migrations===17&&p.restored)!;
 phase='copy';assert.equal(run(psql(source,'postgres'),synthetic),'0');
 assert.equal(sql("select to_regclass('app_private.aura_migrations') is null and not exists(select 1 from auth.users)"),'t','The copy must start empty: recreate the dedicated stack');
 const dump=(args:string[])=>run([...docker,'exec',source,'pg_dump','-U','supabase_admin','-d','postgres',...args]);
 const accounts=dump(['--data-only','--schema=auth','--exclude-table=auth.schema_migrations']),schema=dump(['--schema=public','--schema=app_private']).replace(/^CREATE SCHEMA public;$/m,'');
 // A new project grants its tables to visitors by default and a plain restore keeps those grants: remove the defaults first.
 run(psql(copy,'supabase_admin'),['supabase_admin','postgres'].flatMap(r=>['tables','functions','sequences'].map(k=>`alter default privileges for role ${r} in schema public revoke all on ${k} from anon,authenticated,service_role;`)).join('\n'));
 run(psql(copy,'supabase_admin'),accounts);run(psql(copy,'supabase_admin'),schema);
 const names=tables(source),original=records(source,names);
 assert.deepEqual(tables(copy),names);assert.deepEqual(records(copy,names),original);assert.deepEqual(fingerprint(),point.start);assert.equal(sql(synthetic),'0');
 const count=(t:string)=>Number(original[t].split(':')[0]);assert.ok(count('auth.users')>=100&&count('public.clients')>=40);
 pass(`a backup of the populated local database with 17 migrations is restored in a separate stack: ${names.length} tables with identical records, ${count('auth.users')} synthetic accounts, ${count('public.clients')} pupils, and the recognised structure`);

 phase='session-before';
 const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}},admin=createClient(target,status.SECRET_KEY||status.SERVICE_ROLE_KEY,options),owner=createClient(target,status.PUBLISHABLE_KEY||status.ANON_KEY,options);
 const email=`synthetic-upgrade-${randomUUID()}@example.invalid`,password=randomBytes(24).toString('base64url'),org=randomUUID(),pupil=randomUUID();
 const created=await admin.auth.admin.createUser({email,password,email_confirm:true,app_metadata:{synthetic:true}});assert.equal(created.error,null);
 sql(`insert into organizations(id,name) values('${org}','Synthetic upgrade');insert into organization_members(organization_id,user_id,role) values('${org}','${created.data.user!.id}','owner');insert into clients(id,organization_id,full_name) values('${pupil}','${org}','Synthetic pupil upgrade');`);
 assert.equal((await owner.auth.signInWithPassword({email,password})).error,null);
 const view=async()=>{const r=await owner.from('clients').select('id,full_name,revision').order('id');assert.equal(r.error,null);const s=await owner.rpc('aura_security_context',{p_org:org});assert.equal(s.error,null);return {clients:r.data,security:s.data};};
 sql("notify pgrst,'reload schema';");
 for(let i=0;(await owner.from('clients').select('id')).error;i++){assert.ok(i<100,'API did not load the restored schema');await new Promise(r=>setTimeout(r,100));}
 const seen=await view();assert.equal(seen.clients!.length,1);
 const before=records(copy,names),missing=async()=>{const r=await owner.rpc('aura_student_nutrition_plan_read',{p_org:org,p_client:pupil});return r.error?.code;};assert.equal(await missing(),'PGRST202');
 const untouched=async()=>{assert.deepEqual(tables(copy),names);assert.deepEqual(fingerprint(),point.start);assert.deepEqual(records(copy,names),before);assert.deepEqual(await view(),seen);};

 phase='failures';const mark=(n:number)=>`do $aura_step$begin raise notice 'installing ${manifest.sources[n].name}';`,fail="do $f$begin raise exception 'synthetic failure';end$f$;\n";
 const inject=(at:string,text:string)=>{assert.equal(install.split(at).length,2);return install.replace(at,()=>text+at);};
 for(const at of [mark(0),mark(9),mark(20),mark(27),'do $aura_result$']){const r=await file(inject(at,fail));assert.equal(r.ok,false);assert.match(r.error,/synthetic failure/);await untouched();}
 pass('an error at five different points, from the first source to the final check, leaves structure, records and the open session exactly as they were');
 const careless=await file(inject(mark(14),fail),false);assert.match(careless.error,/synthetic failure/);assert.doesNotMatch(careless.out,/installed/);await untouched();
 pass('the same happens when the tool ignores the error and keeps sending the rest of the file');
 const cut=await file(inject(mark(14),'select pg_terminate_backend(pg_backend_pid());\n'));assert.equal(cut.ok,false);await untouched();
 pass('losing the connection half way installs nothing');
 // First the ledger, before any change; then a pupil record being edited, which stops the package after it has already created objects.
 for(const [hold,seen] of [['lock table app_private.aura_migrations in access exclusive mode','AccessExclusiveLock'],["update public.clients set full_name=full_name where id='"+pupil+"'",'RowExclusiveLock']] as const){
  const relation=seen==='RowExclusiveLock'?'public.clients':'app_private.aura_migrations',holder=file(`begin;${hold};select pg_sleep(9);rollback;`);
  for(let i=0;;i++){await new Promise(r=>setTimeout(r,100));if(sql(`select count(*) from pg_locks where relation='${relation}'::regclass and mode='${seen}' and granted`)==='1')break;assert.ok(i<40,'Lock synchronization failed');}
  const busy=await file(install);assert.equal(busy.ok,false);assert.match(busy.error,/lock timeout/);await holder;await untouched();
 }
 pass('a locked ledger, or a pupil record being edited by someone else, makes the package give up after five seconds of waiting without installing');

 phase='install';const started=Date.now(),both=await Promise.all([file(install),file(install)]),seconds=(Date.now()-started)/1000;
 assert.equal(both.filter(r=>r.ok).length,1);assert.match(both.find(r=>r.ok)!.out,/^installed\|17\|28\|/m);assert.match(both.find(r=>!r.ok)!.error,/already installed|lock timeout/);
 assert.deepEqual(fingerprint(),point.final);
 const kept=names.filter(t=>t!=='app_private.aura_migrations');assert.deepEqual(records(copy,kept),Object.fromEntries(kept.map(t=>[t,before[t]])));assert.equal(sql('select count(*) from app_private.aura_migrations'),'19');
 pass(`two simultaneous installations end with exactly one: the 2 missing migrations and 28 sources, the reviewed structure and every earlier record unchanged in ${kept.length} tables`);
 const again=await file(install);assert.equal(again.ok,false);assert.match(again.error,/already installed/);assert.deepEqual(fingerprint(),point.final);
 pass('running it again changes nothing');
 for(let i=0;await missing()==='PGRST202';i++){assert.ok(i<50,'API did not reload');await new Promise(r=>setTimeout(r,100));}
 assert.deepEqual(await view(),seen);assert.equal((await owner.auth.refreshSession()).error,null);assert.deepEqual(await view(),seen);
 const anonymous=createClient(target,status.PUBLISHABLE_KEY||status.ANON_KEY,options);assert.equal((await anonymous.rpc('aura_student_nutrition_plan_read',{p_org:org,p_client:pupil})).error?.code,'42501');assert.equal((await owner.from('aura_delivery_installation').select('*')).error?.code,'PGRST205');
 pass('the session opened before the installation keeps working and sees the same data, the API finds the new functions without a restart, and visitors without a session are refused');
 assert.deepEqual(records(source,names),original);
 pass('the source database was only read');
 const evidence={scope:'synthetic-local-delivery-upgrade',status:'PASS',completedAt:new Date().toISOString(),target,packageSha256:manifest.packageSha256,startingMigrations:17,tables:names.length,installSeconds:Math.round(seconds*10)/10,checks,
  files:Object.fromEntries(await Promise.all(upgradeBoundFiles.map(async f=>[f,sha256Lf(await readFile(new URL(f,app),'utf8'))]))),
  limits:['local PostgreSQL 17 stack, not the cloud project','synthetic records only','a starting point of 19 migrations is only tested in memory','the default grants of a new project are removed before restoring','auth.uid(), event triggers, service role rights and other schemas are not compared']};
 await writeFile(new URL('docs/review/delivery-upgrade-evidence.json',app),JSON.stringify(evidence,null,1)+'\n');
 console.log('PASS: delivery package over a populated copy.');
}
if(process.argv.includes('--run'))void main().catch(error=>{console.error('Delivery upgrade rehearsal failed at '+phase+'. '+String(error?.stderr||error?.message||'').replace(/eyJ[\w.-]+|sb_secret_\w+/g,'[PRIVATE]').slice(0,900));process.exitCode=1;});
