/** Synthetic-only rehearsal of the student invitation with real local Auth, API, mailbox and browser. Never accepts a cloud target.
 * Uses the disposable offers stack, already prepared by personal-offers-local.ts --prepare. Emails stay in the local mailbox.
 * Group D requires the page to help in four situations that used to leave the student stuck. */
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createClient,type SupabaseClient} from '@supabase/supabase-js';
import {assertOffersRuntime,offersContainer,offersGateway,offersTarget} from './personal-offers-safety';
import {offerSqlBundle} from './personal-offers-sources';
import {sha256Lf} from './personal-recipes-sources';
import {inviteBoundFiles} from './student-invite-sources';
const root=new URL('../.aura-integration/local-runtime/offers/',import.meta.url),app=new URL('../',import.meta.url);
const secrets:string[]=[],checks:string[]=[];
let phase='guard',keeper:ReturnType<typeof spawn>|null=null;
const pass=(name:string)=>{checks.push(name);console.log('PASS '+checks.length+': '+name);};
const redact=(text:string)=>{for(const s of secrets)text=text.replaceAll(s,'[PRIVATE]');return text.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,'[JWT]').replace(/\b[0-9a-f]{64}\b/g,'[CODE]').replace(/token(_hash)?=[^&\s"']+/g,'token=[PRIVATE]');};
const base=['-d','AURA-Dev','--','docker','--host=unix:///var/run/docker.sock'],psql=['exec','-i',offersContainer,'psql','-U','postgres','-d','postgres','-X','-q','-A','-t','-v','ON_ERROR_STOP=1'];
const docker=(args:string[],input='')=>execFileSync('wsl.exe',[...base,...args],{input,encoding:'utf8',windowsHide:true,timeout:120000,stdio:['pipe','pipe','pipe']}).trim();
const sql=(input:string)=>docker(psql,input);
const uid=(v:string)=>{assert.match(v,/^[a-f0-9-]{36}$/);return `'${v}'`;};
function totp(secret:string){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',bits=[...secret.replace(/=+$/,'')].map(c=>alphabet.indexOf(c).toString(2).padStart(5,'0')).join(''),bytes:number[]=[];
 for(let i=0;i+8<=bits.length;i+=8)bytes.push(parseInt(bits.slice(i,i+8),2));
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
 const d=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(),offset=d[d.length-1]&15;
 return String((d.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}
async function until(query:string,wanted:number){for(let i=0;i<25;i++){if(Number(sql(query))===wanted)return;await new Promise(r=>setTimeout(r,60));}throw Error('Lock synchronization failed');}
const blocked=(n:number)=>until("select count(*) from pg_stat_activity where wait_event_type='Lock' and query like '%aura\\_%'",n);
async function hold(lock:string){
 const name='aura_invite_'+randomUUID().replaceAll('-',''),child=spawn('wsl.exe',[...base,...psql],{windowsHide:true,stdio:['pipe','ignore','ignore']});
 const closed=new Promise<number|null>(resolve=>child.on('close',resolve));
 child.stdin.write(`set application_name='${name}';begin;${lock};\n`);
 await until(`select count(*) from pg_stat_activity where application_name='${name}' and state='idle in transaction' and query like 'select 1 from public.organizations%'`,1);
 return async()=>{child.stdin.end('commit;\n');assert.equal(await closed,0);};
}
/** The invitation functions installed in the database must be the text of the reviewed migration. */
async function verifyInstalled(){
 const marker=JSON.parse(await readFile(new URL('offers-prepared.json',root),'utf8'));assert.equal(marker.scope,'synthetic-local-offers');
 assert.deepEqual(marker.sources,Object.fromEntries((await offerSqlBundle()).map(s=>[s.name,s.sha256])));
 const text=(await readFile(new URL('supabase/migrations/20261014180741_student_identity_permissions.sql',app),'utf8')).replace(/\r\n/g,'\n');
 for(const [name,installed] of [['student_invite_create','student_invite_create_sensitive_base'],['student_revoke','student_revoke_sensitive_base'],['student_invite_accept','student_invite_accept']]){
  const wanted=text.match(new RegExp('create function app_private\\.'+name+'\\([\\s\\S]*?as \\$fn\\$([\\s\\S]*?)\\$fn\\$'))?.[1];assert.ok(wanted,name);
  assert.equal(sql(`select md5(prosrc) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private' and p.proname='${installed}'`),sql(`select md5($aura_text$${wanted}$aura_text$)`),installed);
 }
}
/** Reads the confirmation address from the local mailbox; the caller keeps it private. */
async function confirmationFor(email:string){
 const mailbox='http://127.0.0.1:63324/api/v1/';
 for(let i=0;i<40;i++){
  const list=await (await fetch(mailbox+'messages?limit=100')).json() as {messages?:{ID:string;To?:{Address:string}[]}[]},found=list.messages?.find(m=>m.To?.some(t=>t.Address===email));
  if(found){const mail=await (await fetch(mailbox+'message/'+found.ID)).json() as {HTML?:string;Text?:string},link=(mail.HTML||mail.Text||'').replaceAll('&amp;','&').match(/https?:\/\/[^\s"<>]+\/auth\/v1\/verify\?[^\s"<>]+/)?.[0];assert.ok(link&&new URL(link).origin===offersTarget,'Unexpected confirmation link; omitted');secrets.push(link);return link;}
  await new Promise(r=>setTimeout(r,250));
 }
 throw Error('Confirmation email did not arrive');
}
type Actor={id:string;email:string;password:string;secret:string;client:SupabaseClient};
const kindOf=(r:PromiseSettledResult<unknown>)=>r.status==='rejected'?String((r.reason as {code?:string}).code):'ok';
async function run(status:Record<string,string>){
 phase='installed-schema';await verifyInstalled();
 const deadlocks=()=>sql("select deadlocks||' since '||coalesce(stats_reset::text,'creation') from pg_stat_database where datname=current_database()"),deadlocksBefore=deadlocks();
 assert.equal(sql("select count(*) from auth.users where email is null or email not like 'synthetic-offers-%@example.invalid'"),'0');
 const safeFetch:typeof fetch=(input,init)=>{const u=new URL(input instanceof Request?input.url:input.toString());assert.equal(u.origin,offersTarget);assert.ok(u.pathname.startsWith('/auth/v1/')||u.pathname.startsWith('/rest/v1/'));return fetch(input,{...init,redirect:'error'});};
 const key=status.PUBLISHABLE_KEY||status.ANON_KEY,options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:safeFetch}};
 const admin=createClient(offersTarget,status.SECRET_KEY||status.SERVICE_ROLE_KEY,options),id=randomUUID();
 const raw=async(c:SupabaseClient,name:string,args:Record<string,unknown>)=>{const r=await c.rpc(name,args);if(r.error)throw Object.assign(Error('Synthetic request refused'),{code:r.error.code});return r.data;};
 const address=(role:string)=>`synthetic-offers-invite-${id.slice(0,8)}-${role}@example.invalid`,secretWord=()=>{const p=randomBytes(24).toString('base64url');secrets.push(p);return p;};

 phase='synthetic-identities';
 async function actor(role:string,mfa=false):Promise<Actor>{
  const email=address(role),password=secretWord(),created=await admin.auth.admin.createUser({email,password,email_confirm:true,app_metadata:{synthetic:true}});assert.equal(created.error,null);
  const client=createClient(offersTarget,key,options);assert.equal((await client.auth.signInWithPassword({email,password})).error,null);let secret='';
  if(mfa){const e=await client.auth.mfa.enroll({factorType:'totp',friendlyName:'Synthetic invite factor'});assert.equal(e.error,null);const f=e.data as {id:string;totp:{secret:string}};secret=f.totp.secret;secrets.push(secret);assert.equal((await client.auth.mfa.challengeAndVerify({factorId:f.id,code:totp(secret)})).error,null);}
  return {id:created.data.user!.id,email,password,secret,client};
 }
 const owner=await actor('owner',true),first=await actor('first'),other=await actor('other'),crossing=await actor('crossing'),returning=await actor('returning'),stranger=await actor('stranger');
 const org=randomUUID(),records={first:randomUUID(),other:randomUUID(),crossing:randomUUID(),fresh:randomUUID(),returning:randomUUID(),spare:randomUUID()};
 sql(`begin;insert into organizations(id,name) values(${uid(org)},'Synthetic invitations');insert into organization_members(organization_id,user_id,role) values(${uid(org)},${uid(owner.id)},'owner');
  insert into clients(id,organization_id,full_name) values ${Object.entries(records).map(([n,c])=>`(${uid(c)},${uid(org)},'Synthetic invited ${n}')`).join(',')};commit;`);
 await raw(owner.client,'aura_security_policy_save',{p_org:org,p_required:true,p_revision:0});
 const invite=async(client:string,email:string)=>{const token=await raw(owner.client,'aura_student_invite_create',{p_org:org,p_client:client,p_email:email}) as string;assert.match(token,/^[0-9a-f]{64}$/);secrets.push(token);return token;};
 const accept=(who:SupabaseClient,token:string)=>raw(who,'aura_student_invite_accept',{p_token:token}),revoke=(client:string)=>raw(owner.client,'aura_student_revoke',{p_org:org,p_client:client});
 const revisions=new Map<string,number>(),archive=async(client:string,name:string,archived:boolean)=>{revisions.set(client,Number(await raw(owner.client,'aura_client_change',{p_org:org,p_client:client,p_name:'Synthetic invited '+name,p_archived:archived,p_revision:revisions.get(client)||1})));};
 const link=(client:string)=>sql(`select coalesce(string_agg(user_id::text||case when revoked_at is null then ' active' else ' revoked' end,','),'none') from public.client_users where organization_id=${uid(org)} and client_id=${uid(client)}`);
 /** Links and accepted invitations of the whole establishment: a refusal must leave both exactly as they were. */
 const state=()=>sql(`select coalesce((select md5(string_agg(to_jsonb(u)::text,'|' order by client_id)) from public.client_users u where organization_id=${uid(org)}),'none')||':'||(select count(*) from app_private.student_invitations where organization_id=${uid(org)} and accepted_at is not null)`);
 const refusedAccept=async(who:SupabaseClient,token:string,label:string)=>{const before=state();let code='';try{await accept(who,token);}catch(e){code=String((e as {code?:string}).code);}assert.equal(code,'42501',label);assert.equal(state(),before,label);};

 phase='refusals';
 let token=await invite(records.first,first.email);await refusedAccept(other.client,token,'another email');
 assert.equal(await accept(first.client,token),records.first);assert.equal(link(records.first),first.id+' active');await refusedAccept(first.client,token,'already used');
 token=await invite(records.first,other.email);await refusedAccept(other.client,token,'record of another person');assert.equal(link(records.first),first.id+' active');
 token=await invite(records.other,other.email);await revoke(records.other);await refusedAccept(other.client,token,'revoked');
 const replaced=await invite(records.other,other.email);token=await invite(records.other,other.email);await refusedAccept(other.client,replaced,'replaced');
 sql(`update app_private.student_invitations set expires_at=now()-interval '1 minute' where organization_id=${uid(org)} and client_id=${uid(records.other)} and accepted_at is null and revoked_at is null;`);await refusedAccept(other.client,token,'expired');
 token=await invite(records.other,other.email);await archive(records.other,'other',true);await refusedAccept(other.client,token,'archived record');await archive(records.other,'other',false);
 await refusedAccept(other.client,randomBytes(32).toString('hex'),'invented code');
 // A real sign-up that never confirms its email gets no session, so it can only call without one.
 const waiting=address('unconfirmed'),waitingWord=secretWord(),plain=()=>createClient(offersTarget,key,options),registered=await plain().auth.signUp({email:waiting,password:waitingWord});assert.equal(registered.error,null);assert.equal(registered.data.session,null);
 const early=await plain().auth.signInWithPassword({email:waiting,password:waitingWord});assert.equal(early.error?.code,'email_not_confirmed');assert.equal(early.data.session,null);
 const spare=await invite(records.spare,waiting);await refusedAccept(plain(),spare,'unconfirmed account without session');
 // The invitation's own rule: a live session whose email is not confirmed is refused with an otherwise valid code.
 sql(`update auth.users set email_confirmed_at=null where id=${uid(other.id)};`);await refusedAccept(other.client,token,'email no longer confirmed');sql(`update auth.users set email_confirmed_at=now() where id=${uid(other.id)};`);
 // Positive control: the refused account and the last valid invitation work together.
 assert.equal(await accept(other.client,token),records.other);assert.equal(link(records.other),other.id+' active');
 pass('an invitation is refused for another email, an unconfirmed account, a used, revoked, replaced, expired or invented code, an archived record and a record linked to someone else; every refusal leaves the links and the accepted invitations unchanged, and the right account can still accept');

 phase='expired-confirmation';
 // The used and the expired confirmation are different situations; the second needs its date moved back.
 const lapsed={email:address('lapsed'),password:secretWord(),second:secretWord()},signed=await plain().auth.signUp({email:lapsed.email,password:lapsed.password,options:{emailRedirectTo:'http://127.0.0.1:3187/convite?aluno=1'}});assert.equal(signed.error,null);
 const lapsedLink=await confirmationFor(lapsed.email);sql(`update auth.users set confirmation_sent_at=now()-interval '3 days' where id=${uid(signed.data.user!.id)};`);

 phase='crossings';
 const orgLock=`select 1 from public.organizations where id=${uid(org)} for update`;
 async function overlap(one:()=>Promise<unknown>,two:()=>Promise<unknown>){
  const release=await hold(orgLock);let results:Promise<PromiseSettledResult<unknown>[]>|null=null;
  try{const x=one();x.catch(()=>{});await blocked(1);const y=two();y.catch(()=>{});await blocked(2);results=Promise.allSettled([x,y]);}finally{await release();}
  return (await results!).map(kindOf);
 }
 const d=records.crossing;token=await invite(d,crossing.email);
 assert.deepEqual(await overlap(()=>accept(crossing.client,token),()=>accept(crossing.client,token)),['ok','42501']);assert.equal(link(d),crossing.id+' active');
 token=await invite(d,crossing.email);assert.deepEqual(await overlap(()=>accept(crossing.client,token),()=>revoke(d)),['ok','ok']);assert.equal(link(d),crossing.id+' revoked');
 token=await invite(d,crossing.email);assert.deepEqual(await overlap(()=>revoke(d),()=>accept(crossing.client,token)),['ok','42501']);assert.equal(link(d),crossing.id+' revoked');
 token=await invite(d,crossing.email);assert.deepEqual(await overlap(()=>archive(d,'crossing',true),()=>accept(crossing.client,token)),['ok','42501']);assert.equal(link(d),crossing.id+' revoked');await archive(d,'crossing',false);
 assert.deepEqual(await overlap(()=>accept(crossing.client,token),()=>archive(d,'crossing',true)),['ok','ok']);assert.equal(link(d),crossing.id+' active');await archive(d,'crossing',false);
 pass('accepting twice, accepting while the owner revokes and accepting while the record is archived finish without a deadlock in the tested orders: whoever arrives first decides, and only one link exists');

 phase='browser-journey';
 const directory=new URL('invite-'+id+'/',root);await mkdir(directory,{recursive:true});const fixture=new URL('account.private.json',directory),report=new URL('observed.json',directory);
 const account=(x:Actor)=>({email:x.email,password:x.password,secret:x.secret}),fresh={email:address('fresh'),password:secretWord()};
 await writeFile(fixture,JSON.stringify({scope:'synthetic-student-invite-browser',org,publishableKey:key,mailbox:'http://127.0.0.1:63324',owner:account(owner),fresh,returning:account(returning),stranger:account(stranger),lapsed:{...lapsed,link:lapsedLink},records:{fresh:records.fresh,returning:records.returning}}),{mode:0o600});
 const env={...process.env,NEXT_PUBLIC_SUPABASE_URL:offersTarget,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:key,NEXT_PUBLIC_AURA_NATIVE_NUTRITION:'1',NEXT_PUBLIC_AURA_PERSONAL_NUTRITION:'1',NEXT_PUBLIC_AURA_PRIVATE_PORTAL:'1',NEXT_PUBLIC_AURA_PERSONAL_PLAN:'1',NEXT_PUBLIC_AURA_PRIVATE_DAILY_SESSION:'1',NEXT_TELEMETRY_DISABLED:'1',PLAYWRIGHT_NO_COPY_PROMPT:'1',AURA_E2E_AUTH:'1',AURA_INVITE_BROWSER_FILE:fileURLToPath(fixture),AURA_INVITE_REPORT_FILE:fileURLToPath(report)};
 let failureLog='';
 const node=(args:string[],timeout:number)=>{try{execFileSync(process.execPath,args,{env,cwd:fileURLToPath(app),stdio:'pipe',windowsHide:true,timeout});}catch(e){failureLog=redact(String((e as {stdout?:unknown}).stdout||'')+String((e as {stderr?:unknown}).stderr||''));throw Error('Synthetic '+phase+' failed');}};
 try{
  phase='browser-build';node([fileURLToPath(new URL('node_modules/next/dist/bin/next',app)),'build'],240000);
  phase='real-browser';node([fileURLToPath(new URL('node_modules/@playwright/test/cli.js',app)),'test','--config','playwright.student-invite-local.config.cjs'],300000);
 }catch(e){await writeFile(new URL('browser.failure.private.log',directory),failureLog,{mode:0o600});throw e;}finally{await rm(fixture,{force:true});}
 const observed=JSON.parse(await readFile(report,'utf8')) as {situations:Record<string,{resolved:boolean;seen:string}>;mail:{subject:string}};
 assert.deepEqual(Object.keys(observed.situations).sort(),['confirmation-already-used','confirmation-expired','existing-email-sign-up','other-account-signed-in','same-tab-link']);
 assert.equal(link(records.fresh),sql(`select id::text||' active' from auth.users where email='${fresh.email}' and email_confirmed_at is not null`));assert.equal(link(records.returning),returning.id+' active');
 assert.equal(sql(`select count(*) from auth.mfa_factors f join auth.users u on u.id=f.user_id where u.email='${fresh.email}' and f.status='verified'`),'1');
 pass('a new student follows the owner\'s link, creates the account, confirms it through the local mailbox, accepts, reaches the own area and sets up the second factor; sign-in before the confirmation is refused');
 pass('a student who already has an account follows the link, signs in, accepts and reaches the own area');

 // Only this browser's session may end when someone uses another account.
 assert.equal((await stranger.client.auth.getUser()).data.user?.id,stranger.id);
 const opens=async(password:string)=>(await plain().auth.signInWithPassword({email:lapsed.email,password})).error===null,valid=[await opens(lapsed.password),await opens(lapsed.second)];assert.equal(valid.filter(Boolean).length,1);
 for(const [name,o] of Object.entries(observed.situations))assert.equal(o.resolved,true,name);
 pass('the page helps in the situations that used to leave the student stuck: an invitation pasted in the same tab, another account signed in, a sign-up with an existing email, and a used or expired confirmation link');

 phase='evidence';assert.equal(deadlocks(),deadlocksBefore,'The database recorded a deadlock during the rehearsal');
 const evidence={scope:'synthetic-local-student-invite',result:'PASS',completedAt:new Date().toISOString(),apiUrl:offersTarget,
  filesSha256:Object.fromEntries(await Promise.all(inviteBoundFiles.map(async n=>[n,sha256Lf(await readFile(new URL(n,app),'utf8'))]))),checks,observations:{...observed.situations,confirmationMailSubject:observed.mail.subject,passwordAfterSecondSignUp:valid[0]?'the first one stays valid; a different one typed the second time is ignored':'the second one replaces the first'},
  limits:['synthetic local only; not cloud Auth settings, real email delivery or the texts configured there','observations quote the page texts at the time of the run','the confirmation link was expired by moving its date directly in the disposable database','a cloud project that hides existing accounts at sign-up was not tried; the page text covers it but no such answer was received','an unconfirmed account gets no session, so the rule itself was tried with a live session whose confirmation date was cleared directly in the disposable database','organizations and records were seeded directly and one invitation was expired directly in the disposable database; invitations, accounts and acceptances used the real pages or API','simultaneous requests: forced once per tested order (both orders for revoke and archive); not a load test','interface flags on: native nutrition, personal nutrition, private portal, personal plan and private daily session; the pages without the private portal flag were not opened','not professional invitations, enabled CAPTCHA, Safari, Firefox or real mobile hardware']};
 const text=JSON.stringify(evidence,null,2)+'\n';for(const s of secrets)assert.ok(!text.includes(s));assert.ok(!/@example\.invalid|#[0-9a-f]{64}/.test(text));
 await writeFile(new URL('docs/review/student-invite-evidence.json',app),text);
 for(const [name,o] of Object.entries(observed.situations))console.log('OBSERVED '+name+': '+(o.resolved?'RESOLVED':'NOT RESOLVED')+' | '+o.seen);console.log('OBSERVED mail subject: '+observed.mail.subject+'; password after a second sign-up: '+(valid[0]?'first':'second'));
 console.log('PASS: student invitation with real local Auth, API, mailbox and browser. No screenshots, traces or videos.');
}
async function start(){
 assert.deepEqual(process.argv.slice(2),['--run']);
 const status=JSON.parse((await readFile(new URL('status.private.json',root),'utf8')).replace(/^\uFEFF/,''));assertOffersRuntime(status,process.env);
 for(const name of ['SECRET_KEY','SERVICE_ROLE_KEY','JWT_SECRET','PUBLISHABLE_KEY','ANON_KEY'])if(status[name])secrets.push(status[name]);
 // Keeps the guarded local WSL instance alive; closing stdin releases it.
 keeper=spawn('wsl.exe',['-d','AURA-Dev','--','sh','-c','cat >/dev/null'],{windowsHide:true,stdio:['pipe','ignore','ignore']});keeper.on('error',()=>{process.exitCode=1;});
 phase='local-container';
 for(const [container,port,host] of [[offersContainer,'5432/tcp','63322'],[offersGateway,'8000/tcp','63321']])assert.deepEqual(JSON.parse(docker(['inspect','--format','{{json .NetworkSettings.Ports}}',container]))[port],[{HostIp:'127.0.0.1',HostPort:host}]);
 await run(status);
}
void start().catch(async e=>{
 const detail=redact(String((e as Error)?.stack||e)+'\n'+String((e as {stderr?:unknown}).stderr||'')),reason=redact(String((e as Error)?.message||'').split('\n')[0].slice(0,300));
 await writeFile(new URL('invite-failure.private.log',root),detail,{mode:0o600}).catch(()=>{});
 console.error('Invitation rehearsal stopped at '+phase+' after '+checks.length+' checks: '+reason);process.exitCode=1;
}).finally(()=>{keeper?.stdin?.end();});
