/** Synthetic-only browser rehearsal of frozen recipes. Never accepts a cloud target or credentials.
 * Requires the personal sandbox already prepared by personal-nutrition-browser-local.ts. Offers are out of scope. */
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createClient,type SupabaseClient} from '@supabase/supabase-js';
import {assertPersonalAuthRuntime,personalAuthContainer,personalAuthTarget} from './personal-nutrition-local-safety';
import {manualDish,recipeDish,recipePlan,recipeSqlBundle,sha256Lf} from './personal-recipes-sources';
const root=new URL('../.aura-integration/local-runtime/personal/',import.meta.url),app=new URL('../',import.meta.url);
const boundFiles=['scripts/personal-recipes-browser-local.ts','scripts/personal-recipes-sources.ts','scripts/personal-nutrition-local-safety.ts','e2e/auth-personal-recipes-local.spec.cjs','playwright.personal-recipes-local.config.cjs','playwright.personal-local.config.cjs','playwright.config.cjs','app/aluno/page.tsx','components/PersonalMealPlan.tsx','components/PersonalPlanControls.tsx','components/NutritionPlanEditor.tsx','components/NutritionFoodEditor.tsx','lib/nutrition-contract.ts','lib/nutrition-persistence.ts','lib/nutrition-plan-editor.ts','lib/nutrition-editor.ts','lib/nutrition-document-command.ts','lib/nutrition-personal-plan.ts','lib/nutrition-personal-plan-changes.ts'];
/** Personal SQL installed by the earlier rehearsals, each bound to its own local marker. */
const baselineSql=[['20261114003207_nutrition_personal_export.sql','export'],['20261114234627_nutrition_personal_plan_reference.sql','plan'],['20261115004835_nutrition_personal_plan_changes.sql','plan-changes'],['20261115235255_private_participant_daily_session.sql','daily'],['20261116154212_participant_thirty_day_sessions.sql','thirty']] as const;
const secrets:string[]=[];
let phase='guard',keeper:ReturnType<typeof spawn>|null=null;
const docker=(args:string[],input='')=>execFileSync('wsl.exe',['-d','AURA-Dev','--','docker','--host=unix:///var/run/docker.sock',...args],{input,encoding:'utf8',windowsHide:true,timeout:60000,stdio:['pipe','pipe','pipe']}).trim();
const sql=(input:string)=>docker(['exec','-i',personalAuthContainer,'psql','-U','postgres','-d','postgres','-X','-q','-A','-t','-v','ON_ERROR_STOP=1'],input);
const uid=(v:string)=>{assert.match(v,/^[a-f0-9-]{36}$/);return `'${v}'`;};
const json=(v:unknown)=>"'"+JSON.stringify(v).replaceAll("'","''")+"'::jsonb";
function totp(secret:string){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',bits=[...secret.replace(/=+$/,'')].map(c=>alphabet.indexOf(c).toString(2).padStart(5,'0')).join(''),bytes:number[]=[];
 for(let i=0;i+8<=bits.length;i+=8)bytes.push(parseInt(bits.slice(i,i+8),2));
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
 const d=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(),offset=d[d.length-1]&15;
 return String((d.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}
async function baselineSources(){
 const digest=async(name:string)=>sha256Lf(await readFile(new URL('supabase/prepared/'+name,app),'utf8')),marker=async(name:string)=>JSON.parse((await readFile(new URL(name+'prepared.json',root),'utf8')).replace(/^\uFEFF/,''));
 const names=['20261113225824_nutrition_personal_access.sql','20261113225825_nutrition_personal_targets.sql'],result:Record<string,string>={};
 for(const n of names)result['prepared/'+n]=await digest(n);assert.deepEqual((await marker('')).sources.candidates,Object.values(result));
 for(const [n,m] of baselineSql){const d=await digest(n);assert.equal((await marker(m+'-')).digest,d);result['prepared/'+n]=d;}
 return result;
}
/** Installs the four reviewed files once, atomically, and binds them to a local marker. */
async function installRecipes(){
 const bundle=await recipeSqlBundle(),sources=Object.fromEntries(bundle.map(s=>[s.name,s.sha256])),marker=new URL('recipes-prepared.json',root);
 assert.equal(sql("select to_regclass('app_private.participant_session_policy_versions') is not null and to_regprocedure('public.aura_student_nutrition_plan_change(uuid,uuid,jsonb)') is not null"),'t','Prepared personal sandbox required');
 if(sql("select to_regprocedure('app_private.personal_plan_frozen_revision_guard_v2()') is null")==='t'){
  sql('begin;'+bundle.map(s=>s.sql).join('\n')+'commit;');sql("notify pgrst,'reload schema';");
  await writeFile(marker,JSON.stringify({scope:'synthetic-local-frozen-recipes',sources}),{mode:0o600});
 }else{
  const old=JSON.parse(await readFile(marker,'utf8'));assert.equal(old.scope,'synthetic-local-frozen-recipes');assert.deepEqual(old.sources,sources);
 }
 return sources;
}
async function main(){
 assert.deepEqual(process.argv.slice(2),['--browser']);
 const status=JSON.parse(await readFile(new URL('status.private.json',root),'utf8'));assertPersonalAuthRuntime(status,process.env);
 for(const name of ['SECRET_KEY','SERVICE_ROLE_KEY','JWT_SECRET','PUBLISHABLE_KEY','ANON_KEY'])if(status[name])secrets.push(status[name]);
 // Keeps the guarded local WSL instance alive; closing stdin releases it.
 keeper=spawn('wsl.exe',['-d','AURA-Dev','--','sh','-c','cat >/dev/null'],{windowsHide:true,stdio:['pipe','ignore','ignore']});keeper.on('error',()=>{process.exitCode=1;});
 phase='local-container';
 assert.deepEqual(JSON.parse(docker(['inspect','--format','{{json .NetworkSettings.Ports}}',personalAuthContainer]))['5432/tcp'],[{HostIp:'127.0.0.1',HostPort:'62322'}]);
 assert.equal(sql("select count(*) from auth.users where email is null or email not like 'synthetic-personal-%@example.invalid'"),'0');
 phase='local-frozen-recipes';const baselineSqlSha256=await baselineSources(),sqlSha256=await installRecipes();
 // Plans stored by earlier rehearsals, before this installation, must still be canonical for the new parser.
 const earlier="from app_private.nutrition_personal_plan_versions where status='available' and body::text not like '%\"source\": \"recipe\"%' and recorded_at<'2026-12-26T16:40:00Z'";
 assert.ok(Number(sql('select count(*) '+earlier))>0);assert.equal(sql('select count(*) '+earlier+' and app_private.personal_plan_body(body) is distinct from body'),'0');
 const safeFetch:typeof fetch=(input,init)=>{const u=new URL(input instanceof Request?input.url:input.toString());assert.equal(u.origin,personalAuthTarget);assert.ok(u.pathname.startsWith('/auth/v1/')||u.pathname.startsWith('/rest/v1/'));return fetch(input,{...init,redirect:'error'});};
 const key=status.PUBLISHABLE_KEY||status.ANON_KEY,options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:safeFetch}};
 const admin=createClient(personalAuthTarget,status.SECRET_KEY||status.SERVICE_ROLE_KEY,options),run=randomUUID(),org=randomUUID();
 const accounts:{id:string;clientId:string;email:string;password:string;secret:string}[]=[],clients:SupabaseClient[]=[];
 phase='synthetic-identities';
 for(const index of [0,1]){
  const email=`synthetic-personal-${run}-recipes-${index}@example.invalid`,password=randomBytes(24).toString('base64url');secrets.push(password);
  const created=await admin.auth.admin.createUser({email,password,email_confirm:true,app_metadata:{synthetic:true}});assert.equal(created.error,null);
  const client=createClient(personalAuthTarget,key,options);assert.equal((await client.auth.signInWithPassword({email,password})).error,null);
  const enrolled=await client.auth.mfa.enroll({factorType:'totp',friendlyName:'Synthetic recipes factor'});assert.equal(enrolled.error,null);
  const factor=enrolled.data as {id:string;totp:{secret:string}};secrets.push(factor.totp.secret);
  assert.equal((await client.auth.mfa.challengeAndVerify({factorId:factor.id,code:totp(factor.totp.secret)})).error,null);
  clients.push(client);accounts.push({id:created.data.user!.id,clientId:randomUUID(),email,password,secret:factor.totp.secret});
 }
 const plan=recipePlan({manual:randomUUID(),frozen:randomUUID(),alternative:randomUUID(),recipe:randomUUID(),secondRecipe:randomUUID()});
 const manualPlan={title:'Synthetic manual-only plan',notes:null,meals:[{id:randomUUID(),label:'Synthetic manual meal',time:null,primary:manualDish(),alternatives:[]}]};
 phase='synthetic-plans';
 sql(`begin;insert into organizations(id,name) values(${uid(org)},'Synthetic frozen recipes');insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values(${uid(org)},true,1,${uid(accounts[0].id)});`
  +accounts.map((a,i)=>`insert into clients(id,organization_id,full_name) values(${uid(a.clientId)},${uid(org)},'Synthetic recipes ${i}');insert into client_users(organization_id,client_id,user_id) values(${uid(org)},${uid(a.clientId)},${uid(a.id)});insert into app_private.nutrition_personal_plan_versions(organization_id,client_id,personal_user_id,revision,status,body,source_label,reason) values(${uid(org)},${uid(a.clientId)},${uid(a.id)},1,'available',${json(i?manualPlan:plan)},'Synthetic reference','Synthetic assisted plan fixture');insert into app_private.participant_session_policy values(${uid(org)},${uid(a.clientId)},${uid(a.id)},true,2592000,1,'Synthetic thirty-day preference',now());`).join('')+'commit;');
 phase='forged-requests';
 const own={p_org:org,p_client:accounts[0].clientId},read=async()=>{const r=await clients[0].rpc('aura_student_nutrition_plan_read',own);assert.equal(r.error,null);return r.data;};
 assert.deepEqual((await read()).body,plan);
 const forgeries:((b:any)=>void)[]=[
  b=>{b.meals[1].primary.snapshot.notes='Forged professional note';},
  b=>{b.meals[1].primary.snapshot.items[0].quantity.amount=20;},
  b=>{b.meals[1].primary.revision=4;},
  b=>{b.meals[0].primary=recipeDish({recipe:randomUUID()},'Invented recipe',1);},
 ];
 for(const change of forgeries){
  const body=structuredClone(plan);change(body);
  const r=await clients[0].rpc('aura_student_nutrition_plan_change',{...own,p_command:{contractVersion:1,requestId:randomUUID(),expectedRevision:1,operation:'revise',body,comment:'Synthetic forged request'}});
  assert.equal(r.error?.code,'22023');assert.equal(r.error?.message,'Frozen recipe cannot be changed in a personal revision');const after=await read();assert.equal(after.revision,1);assert.deepEqual(after.body,plan);
 }
 assert.equal((await clients[1].rpc('aura_student_nutrition_plan_read',own)).error?.code,'42501');
 const directory=new URL('recipes-'+run+'/',root);await mkdir(directory,{recursive:true});
 const fixture=new URL('accounts.private.json',directory);await writeFile(fixture,JSON.stringify({scope:'synthetic-personal-recipes-browser',accounts,plan}),{mode:0o600});
 const env={...process.env,NEXT_PUBLIC_SUPABASE_URL:personalAuthTarget,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:key,NEXT_PUBLIC_AURA_NATIVE_NUTRITION:'1',NEXT_PUBLIC_AURA_PERSONAL_NUTRITION:'1',NEXT_PUBLIC_AURA_PRIVATE_PORTAL:'1',NEXT_PUBLIC_AURA_PERSONAL_PLAN:'1',NEXT_PUBLIC_AURA_PRIVATE_DAILY_SESSION:'1',NEXT_TELEMETRY_DISABLED:'1',AURA_E2E_AUTH:'1',AURA_PERSONAL_BROWSER_FILE:fileURLToPath(fixture)};
 let failureLog='';
 const node=(args:string[],timeout:number)=>{
  try{execFileSync(process.execPath,args,{env,cwd:fileURLToPath(app),stdio:'pipe',windowsHide:true,timeout});}
  catch(e){let text=String((e as {stdout?:unknown}).stdout||'')+String((e as {stderr?:unknown}).stderr||'');for(const s of secrets)text=text.replaceAll(s,'[PRIVATE]');failureLog=text;throw Error('Synthetic '+phase+' failed');}
 };
 try{
  phase='browser-build';node([fileURLToPath(new URL('node_modules/next/dist/bin/next',app)),'build'],240000);
  phase='real-browser';node([fileURLToPath(new URL('node_modules/@playwright/test/cli.js',app)),'test','--config','playwright.personal-recipes-local.config.cjs'],180000);
 }catch(e){await writeFile(new URL('browser.failure.private.log',directory),failureLog,{mode:0o600});throw e;}
 phase='evidence';
 const evidence={scope:'synthetic-local-personal-recipes-browser',result:'PASS',apiUrl:personalAuthTarget,baselineSqlSha256,sqlSha256,
  filesSha256:Object.fromEntries(await Promise.all(boundFiles.map(async n=>[n,sha256Lf(await readFile(new URL(n,app),'utf8'))]))),
  checks:['real password login and TOTP/AAL2 shows frozen recipe title, preparation notes, version, every ingredient with grams and plan totals, as main dish and as alternative','personal editor shows the frozen main dish and the frozen alternative complete and without editable fields','own adjustment of a manual dish creates version 2; both frozen recipes stay identical in the complete export','second real session reads the same version and recipe; another account at 320px sees only its own manual plan','direct authenticated requests forging notes, quantity or version, or inventing a recipe, are refused with no new version','removing a frozen alternative creates version 3 and preserves every earlier version','manual-only plan seeded after the installation loads in the browser; manual plans stored before it are still accepted unchanged by the installed parser'],
  limits:['synthetic local only','recipe seeded directly in the disposable database; professional offer, acceptance, reissue, cancellation and withdrawal not exercised','SQL installed without the offer lifecycle candidate','baseline SQL identity taken from local installation markers, not from a database dump','not cloud activation, operational recovery, Safari, Firefox or real Android hardware']};
 const text=JSON.stringify(evidence,null,2)+'\n';for(const s of secrets)assert.ok(!text.includes(s));
 await writeFile(new URL('evidence.json',directory),text);await writeFile(new URL('docs/review/personal-recipes-browser-evidence.json',app),text);
 console.log('PASS: frozen recipes with real local Auth, API and browser. No screenshots, traces or videos.');
}
void main().catch(e=>{let reason=String((e as Error)?.message||'').split('\n')[0].slice(0,200);for(const s of secrets)reason=reason.replaceAll(s,'[PRIVATE]');console.error('Frozen recipe rehearsal stopped at '+phase+': '+reason);process.exitCode=1;}).finally(()=>{keeper?.stdin?.end();});
