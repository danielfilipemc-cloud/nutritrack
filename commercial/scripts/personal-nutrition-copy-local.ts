/** Local-only supplemental proof. No hosted resources. No historical evidence overwrite. */
import assert from 'node:assert/strict';
import {readFile,realpath,writeFile} from 'node:fs/promises';
import {execFileSync,spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve,sep,dirname} from 'node:path';
import {assertPersonalAuthRuntime,personalAuthContainer,personalAuthTarget} from './personal-nutrition-local-safety';
const root=new URL('../.aura-integration/local-runtime/personal/',import.meta.url),cwd=fileURLToPath(new URL('../',import.meta.url));
const sha=(s:string)=>createHash('sha256').update(s.replace(/\r\n/g,'\n')).digest('hex');
let phase='guard',keeper:ReturnType<typeof spawn>|null=null;
async function main(){
 assert.equal(process.argv.length,3);const rootPath=await realpath(fileURLToPath(root)),fixturePath=await realpath(resolve(process.argv[2]));assert.ok(fixturePath.startsWith(rootPath+sep));assert.equal(fixturePath.split(sep).pop(),'accounts.private.json');
 const status=JSON.parse(await readFile(new URL('status.private.json',root),'utf8'));assertPersonalAuthRuntime(status,process.env);
 const fixture=JSON.parse(await readFile(fixturePath,'utf8'));assert.equal(fixture.scope,'synthetic-personal-browser');assert.equal(fixture.accounts.length,2);
 for(const a of fixture.accounts){assert.ok(typeof a.email==='string'&&/^synthetic-personal-[a-z0-9-]+@example\.invalid$/.test(a.email));assert.match(a.id,/^[a-f0-9-]{36}$/);assert.match(a.clientId,/^[a-f0-9-]{36}$/);}
 keeper=spawn('wsl.exe',['-d','AURA-Dev','--','sh','-c','cat >/dev/null'],{windowsHide:true,stdio:['pipe','ignore','ignore']});
 keeper.on('error',()=>{process.exitCode=1;});
 const docker=['-d','AURA-Dev','--','docker','--host=unix:///var/run/docker.sock'];
 const bindings=JSON.parse(execFileSync('wsl.exe',[...docker,'inspect','--format','{{json .NetworkSettings.Ports}}',personalAuthContainer],{encoding:'utf8',windowsHide:true}));
 assert.deepEqual(bindings['5432/tcp'],[{HostIp:'127.0.0.1',HostPort:'62322'}]);
 function sql(input:string){return execFileSync('wsl.exe',[...docker,'exec','-i',personalAuthContainer,'psql','-U','postgres','-d','postgres','-X','-q','-A','-t','-v','ON_ERROR_STOP=1'],{input:'begin read only;\n'+input+';\nrollback;',encoding:'utf8',windowsHide:true,timeout:60000,stdio:['pipe','pipe','pipe']}).trim();}
 assert.equal(sql('select count(*) from app_private.aura_migrations'),'19');
 assert.equal(sql("select count(*) from auth.users where email is null or email not like 'synthetic-personal-%@example.invalid'"),'0');
 for(const a of fixture.accounts){assert.equal(sql("select count(*) from auth.users where id='"+a.id+"'::uuid and email='"+a.email+"'"),'1');}
 const env={...process.env,NEXT_PUBLIC_SUPABASE_URL:personalAuthTarget,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:status.PUBLISHABLE_KEY||status.ANON_KEY,NEXT_PUBLIC_AURA_NATIVE_NUTRITION:'1',NEXT_PUBLIC_AURA_PERSONAL_NUTRITION:'1',NEXT_PUBLIC_AURA_PRIVATE_PORTAL:'1',NEXT_PUBLIC_AURA_PERSONAL_PLAN:'1',NEXT_PUBLIC_AURA_PRIVATE_DAILY_SESSION:'1',NEXT_PUBLIC_AURA_RECIPE_PREVIEW:'1',NEXT_TELEMETRY_DISABLED:'1',AURA_E2E_AUTH:'1',AURA_PERSONAL_COPY_REHEARSAL:'1',AURA_PERSONAL_BROWSER_FILE:fixturePath};
 phase='build';execFileSync(process.execPath,[resolve(cwd,'node_modules/next/dist/bin/next'),'build'],{cwd,env,stdio:'pipe',timeout:240000,windowsHide:true});
 phase='browser';execFileSync(process.execPath,[resolve(cwd,'node_modules/@playwright/test/cli.js'),'test','--config','playwright.personal-copy-local.config.cjs'],{cwd,env,stdio:'pipe',timeout:180000,windowsHide:true});
 const files=['scripts/personal-nutrition-copy-local.ts','scripts/personal-nutrition-local-safety.ts','playwright.personal-copy-local.config.cjs','e2e/auth-personal-copy-local.spec.cjs','components/NutritionWorkspace.tsx','components/PersonalPlanDraftCopy.tsx','components/MealDraftSummary.tsx','lib/nutrition-plan-draft.ts','lib/nutrition-meal-draft.ts'];
 const evidence={scope:'synthetic-local-copy-rehearsal',result:'PASS',apiUrl:personalAuthTarget,sourceSha256:Object.fromEntries(await Promise.all(files.map(async f=>[f,sha(await readFile(resolve(cwd,f),'utf8'))]))),checks:['real password and MFA login','exact alternative copied without write','explicit edited 60g save','other account cannot see record or plan','logout clears projection'],limits:['synthetic local fixture, Chromium at 320 CSS px','not cloud, physical device, complete security audit or production approval']};
 await writeFile(resolve(dirname(fixturePath),'copy-rehearsal.evidence.json'),JSON.stringify(evidence,null,2)+'\n',{mode:0o600});console.log('PASS: supplemental local Auth copy rehearsal. Evidence contains hashes and test names only.');
}
void main().catch(()=>{console.error('Copy rehearsal stopped at '+phase+'. No credentials or raw browser output printed.');process.exitCode=1;}).finally(()=>keeper?.stdin?.end());
