/** Turns the ignored private reports of one local Auth run into a public summary: names, results and hashes only.
 * Runs nothing and signs in nowhere. Usage, after --api and --browser of local-auth-validation.ts:
 * AURA_LOCAL_AUTH_REPORT=<ignored evidence.json> tsx scripts/local-auth-evidence.ts */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,readdir,realpath,stat,writeFile} from 'node:fs/promises';
import {basename,dirname,join,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {localAuthTarget} from './local-auth-safety';
import {migrationSource} from './migration-bundle';
const app=new URL('../',import.meta.url);
export const localAuthBoundFiles=['scripts/local-auth-evidence.ts','scripts/local-auth-validation.ts','scripts/local-auth-safety.ts','scripts/staging-safety.ts','scripts/auth-local-security.cjs','scripts/audit-security-integration.ts','supabase/local-validation/config.toml','playwright.auth-local.config.cjs','playwright.config.cjs','e2e/auth-security-local.spec.cjs','e2e/auth-recovery-local.spec.cjs','app/page.tsx','app/recuperar/page.tsx','app/seguranca/page.tsx','components/LoginExperience.tsx','components/PasswordRecovery.tsx','components/SecurityWorkspace.tsx','components/AuthCaptcha.tsx','components/OrganizationSelect.tsx','lib/password-recovery.ts','lib/auth-captcha.ts','lib/supabase.ts','lib/use-professional.ts','lib/foundations.ts','lib/organization-preference.ts','lib/request-scope.ts','lib/care.ts'];
export const loginChecks=['provision two confirmed synthetic security accounts, without emails','fresh JWT containing forged user_metadata does not confer organization authority','app_private cannot be selected through exposed PostgREST schemas','TOTP enrollment, challenge and verification issue AAL2','refresh tokens rotate and global sign-out prevents subsequent refresh','password recovery stays in Mailpit, clamps unapproved redirects and accepts only the new password'];
export const permissionChecks=['owner/admin have no implicit measurements; unassigned and foreign actors cannot read private context','pupil sees only own request; managers see minimal queue without references or author IDs','concurrent real privacy reviews yield one success and one HTTP409; internal history stays private','membership removal revokes reads and commands immediately with the unchanged access JWT','three real measurement batches resume after lost acknowledgement and an intervening assignment revocation','real TOTP step-up enables policy; old AAL1 and missing-factor sessions cannot execute sensitive commands','opt-in MFA gates raw RLS reads and pupil projections, not just command buttons','global logout invalidates sensitive database command even with the previous AAL2 JWT'];
/** The three journeys collected by playwright.auth-local.config.cjs; its runner fails if any of them fails. */
export const browserJourneys=['real local recovery email, UI password change and replay denial','real local recovery email, UI password change and replay denial with mandatory TOTP','real local MFA screen rejects AAL1 policy change, verifies TOTP and applies reviewed policy'];
const lf=(text:string)=>createHash('sha256').update(text.replace(/\r\n/g,'\n')).digest('hex');
const json=async(path:string)=>JSON.parse(await readFile(path,'utf8'));
async function main(){
 const ignored=await realpath(fileURLToPath(new URL('.aura-integration/',app))),inside=async(path:string)=>{const r=await realpath(path);assert.ok(r.startsWith(ignored+sep));return r;};
 const file=await inside(process.env.AURA_LOCAL_AUTH_REPORT||''),run=await json(file),started=Date.parse(run.started_at),directory=dirname(file);
 assert.equal(run.scope,'synthetic-local-auth-validation');assert.equal(run.status,'PASS');assert.equal(run.api_url,localAuthTarget);assert.deepEqual(run.checks,['auth-local-security.cjs','audit-security-integration.ts']);
 const browsers=await Promise.all((await readdir(directory)).filter(n=>n.startsWith(basename(file)+'.browser-')).map(n=>json(join(directory,n))));assert.equal(browsers.length,1,'Exactly one browser attempt per run: repeat --api after a failure');const browser=browsers[0];assert.equal(browser.status,'PASS');
 assert.equal(browser.scope,'synthetic-local-auth-browser');assert.ok(Date.parse(browser.started_at)>=started);
 const audit=await json(await inside(join(dirname(run.browser_fixture),'evidence.json')));assert.equal(audit.scope,'synthetic-local-audit');assert.equal(audit.status,'PASS');assert.deepEqual(audit.checks,permissionChecks);
 // The login report of this run is the only one written between its start and the browser.
 const baseline=fileURLToPath(new URL('.aura-integration/local-runtime/baseline/',app)),logins:any[]=[];
 for(const n of await readdir(baseline))if(/^auth-security-evidence-[a-f0-9-]{36}\.json$/.test(n)){const t=(await stat(join(baseline,n))).mtimeMs;if(t>=started&&t<=Date.parse(browser.started_at))logins.push(await json(join(baseline,n)));}
 assert.equal(logins.length,1);const login=logins[0];assert.equal(login.scope,'synthetic-local-auth-security');assert.equal(login.result,'PASS');assert.deepEqual(login.checks.map((c:{name:string})=>c.name),loginChecks);const {access_token_ttl_seconds:ttl,postgrest_status_for_previously_issued_jwt_after_logout:afterLogout}=login.observations;assert.ok(Number.isInteger(ttl)&&Number.isInteger(afterLogout));assert.ok(login.checks.every((c:{result:string})=>c.result==='PASS'));
 // Hashes only describe code that was already in place when the run started.
 const filesSha256:Record<string,string>={};
 for(const path of localAuthBoundFiles){const url=new URL(path,app);if(path!=='scripts/local-auth-evidence.ts')assert.ok((await stat(url)).mtimeMs<started,'Changed after the run started: '+path);filesSha256[path]=lf(await readFile(url,'utf8'));}
 const git=(...args:string[])=>execFileSync('git',args,{cwd:fileURLToPath(app),encoding:'utf8',windowsHide:true}).trim();
 // The executed code is exactly the one in this commit.
 git('diff','--quiet','HEAD','--',...localAuthBoundFiles.slice(1));git('ls-files','--error-unmatch','--',...localAuthBoundFiles.slice(1));const sourceCommit=git('rev-parse','HEAD');
 const registry=JSON.parse(execFileSync('wsl.exe',['-d','AURA-Dev','--','docker','--host=unix:///var/run/docker.sock','exec','-i','supabase_db_aura-foundations-local','psql','-U','postgres','-d','postgres','-X','-q','-A','-t'],{input:'select jsonb_agg(jsonb_build_object(\'name\',name,\'checksum\',checksum) order by name) from app_private.aura_migrations;',encoding:'utf8',windowsHide:true,timeout:30000})) as {name:string;checksum:string}[];
 assert.equal(registry.length,17);
 for(const m of registry){assert.match(m.name,/^(schema\.sql|002_assessments\.sql|003_branding\.sql|migrations\/\d{14}_[a-z0-9_]+\.sql)$/);assert.equal(createHash('sha256').update(migrationSource(m.name,await readFile(new URL('supabase/'+m.name,app),'utf8'))).digest('hex'),m.checksum,m.name);}
 const summary={scope:'public-synthetic-local-auth',result:'PASS',startedAt:run.started_at,completedAt:browser.completed_at,apiUrl:localAuthTarget,sourceCommit,migrationCount:17,migrationSha256:Object.fromEntries(registry.map(m=>[m.name,m.checksum])),filesSha256,
  checks:{login:loginChecks,permissions:permissionChecks,browser:browserJourneys},
  observations:{accessTokenTtlSeconds:ttl,permittedEndpointStatusWithEarlierTokenAfterLogout:afterLogout},
  limits:['synthetic local only; not cloud Auth settings, real email delivery or operational recovery','database with the first 17 migrations; nutrition is covered by its own evidence','not the /entrar page, invitations, enabled CAPTCHA or recovery after losing every factor','the browser report records one result for the three journeys together','an access token issued before logout can still get an answer from a permitted endpoint until it expires; sensitive data is protected separately','optional interface flags of the build were not recorded by the runner','not Safari, Firefox or real mobile hardware']};
 const text=JSON.stringify(summary,null,2)+'\n';assert.ok(!/@example\.invalid|eyJ|sb_secret|sb_publishable|totp_secret|password":/.test(text));
 await writeFile(new URL('docs/review/local-auth-evidence.json',app),text);console.log('PASS: public local Auth summary written; 17 checks, '+localAuthBoundFiles.length+' bound files, 17 migrations');
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1])void main().catch(e=>{console.error('Local Auth summary refused: '+String((e as Error).message).split('\n')[0].slice(0,160));process.exitCode=1;});
