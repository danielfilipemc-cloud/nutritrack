/** Synthetic-only rehearsal of the Portuguese emails with real local Auth, mailbox and browser. Never accepts a cloud target. */
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createClient} from '@supabase/supabase-js';
import {sha256Lf} from './personal-recipes-sources';
import {emailBoundFiles,emailTexts} from './email-templates-sources';
const target='http://127.0.0.1:64321',app=new URL('../',import.meta.url),root=new URL('../.aura-integration/local-runtime/emails/',import.meta.url),secrets:string[]=[];let phase='guard',keeper:ReturnType<typeof spawn>|null=null;
const redact=(text:string)=>{for(const s of secrets)text=text.replaceAll(s,'[PRIVATE]');return text.replace(/eyJ[A-Za-z0-9_.-]+/g,'[JWT]').replace(/token(_hash)?=[^&\s"']+/g,'token=[PRIVATE]').replace(/[\w.-]+@example\.invalid/g,'[EMAIL]');};
async function run(){
 assert.deepEqual(process.argv.slice(2),['--run']);assert.equal(process.env.AURA_EMAILS_CONFIRM,'aura-emails-local');
 for(const name of ['AURA_E2E_LIVE','AURA_E2E_AUTH','DATABASE_URL','SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','DOCKER_HOST','DOCKER_CONTEXT'])assert.ok(!process.env[name],'Override forbidden: '+name);
 for(const name of Object.keys(process.env))assert.ok(!name.startsWith('NEXT_PUBLIC_AURA_'),'Override forbidden: '+name);
 // Keeps the guarded local WSL instance alive; closing stdin releases it.
 keeper=spawn('wsl.exe',['-d','AURA-Dev','--','sh','-c','cat >/dev/null'],{windowsHide:true,stdio:['pipe','ignore','ignore']});keeper.on('error',()=>{process.exitCode=1;});
 // The runtime must have been started with the files being certified.
 for(const [copy,source] of [['config.toml','config.toml'],['templates/confirmation.html','confirmation.html'],['templates/recovery.html','recovery.html']])assert.equal(sha256Lf(await readFile(new URL('supabase/'+copy,root),'utf8')),sha256Lf(await readFile(new URL('supabase/email-templates/'+source,app),'utf8')),source);
 const status=JSON.parse((await readFile(new URL('status.private.json',root),'utf8')).replace(/^\uFEFF/,'')) as Record<string,string>;
 assert.equal(status.API_URL,target);assert.equal(status.MAILPIT_URL||status.INBUCKET_URL,'http://127.0.0.1:64324');assert.equal(new URL(status.DB_URL).port,'64322');
 for(const name of ['SECRET_KEY','SERVICE_ROLE_KEY','JWT_SECRET','PUBLISHABLE_KEY','ANON_KEY'])if(status[name])secrets.push(status[name]);
 const key=status.PUBLISHABLE_KEY||status.ANON_KEY,word=()=>{const p=randomBytes(24).toString('base64url');secrets.push(p);return p;},id=randomUUID().slice(0,8),address=(role:string)=>`synthetic-emails-${id}-${role}@example.invalid`;
 const student={email:address('student'),password:word(),replacement:word()},professional={email:address('professional'),password:word()};
 const directory=new URL('run-'+id+'/',root);await mkdir(directory,{recursive:true});const fixture=new URL('account.private.json',directory);
 await writeFile(fixture,JSON.stringify({scope:'synthetic-email-browser',student,professional,texts:emailTexts}),{mode:0o600});
 const env={...process.env,NEXT_PUBLIC_SUPABASE_URL:target,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:key,NEXT_TELEMETRY_DISABLED:'1',PLAYWRIGHT_NO_COPY_PROMPT:'1',AURA_E2E_AUTH:'1',AURA_EMAILS_FILE:fileURLToPath(fixture)};let failure='';
 const node=(args:string[],timeout:number)=>{try{execFileSync(process.execPath,args,{env,cwd:fileURLToPath(app),stdio:'pipe',windowsHide:true,timeout});}catch(e){failure=redact(String((e as {stdout?:unknown}).stdout||'')+String((e as {stderr?:unknown}).stderr||''));throw Error('Synthetic '+phase+' failed');}};
 try{
  phase='browser-build';node([fileURLToPath(new URL('node_modules/next/dist/bin/next',app)),'build'],240000);
  phase='real-browser';node([fileURLToPath(new URL('node_modules/@playwright/test/cli.js',app)),'test','--config','playwright.email-templates-local.config.cjs'],200000);
 }catch(e){await writeFile(new URL('browser.failure.private.log',directory),failure,{mode:0o600});throw e;}finally{await rm(fixture,{force:true});}
 phase='passwords';const opens=async(email:string,password:string)=>(await createClient(target,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}).auth.signInWithPassword({email,password})).error?.code||'ok';
 assert.equal(await opens(student.email,student.password),'invalid_credentials');assert.equal(await opens(student.email,student.replacement),'ok');assert.equal(await opens(professional.email,professional.password),'ok');
 const checks=['the confirmation email arrives with the Portuguese subject and exact text after a student and a professional sign-up, and its button signs in at the matching invitation page','the recovery email arrives with the Portuguese subject and exact text; its button opens the new password page, the new password works and the old one is refused','each email body equals its template file apart from the link, and a link opened again is refused','both emails have one link, no images, scripts, unresolved variables or recipient address in the body, and fit a 360 px wide screen'];
 const evidence={scope:'synthetic-local-email-templates',result:'PASS',completedAt:new Date().toISOString(),apiUrl:target,filesSha256:Object.fromEntries(await Promise.all(emailBoundFiles.map(async n=>[n,sha256Lf(await readFile(new URL(n,app),'utf8'))]))),checks,subjects:{confirmation:emailTexts.confirmation.subject,recovery:emailTexts.recovery.subject},
  limits:['local mailbox only; real delivery, spam filters and sender were not tried','emails were opened in Chromium, not in Outlook, Gmail or a phone app','the hosted project was not read or changed; the texts still have to be placed there','a link opened beforehand by an email scanner was not simulated','second factor during recovery is covered by the login rehearsal, not here','optional interface flags and the CAPTCHA were off','no AURA schema in this runtime: accepting an invitation is covered by the student invitation rehearsal']};
 const text=JSON.stringify(evidence,null,2)+'\n';for(const s of secrets)assert.ok(!text.includes(s));assert.ok(!text.includes('@example.invalid'));await writeFile(new URL('docs/review/email-templates-evidence.json',app),text);
 for(const c of checks)console.log('PASS: '+c);
}
void run().catch(e=>{console.error('Email rehearsal stopped at '+phase+': '+redact(String((e as Error)?.message||'').split('\n')[0].slice(0,300)));process.exitCode=1;}).finally(()=>{keeper?.stdin?.end();});
