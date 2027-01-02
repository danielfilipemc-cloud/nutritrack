/** Synthetic-only rehearsal of professional plan delivery with real local Auth and API. Never accepts a cloud target.
 * --prepare installs the schema once in the dedicated empty stack; --run exercises the delivery rules.
 * API rules go through lib/nutrition-plan-offer.ts; the buttons, behind NEXT_PUBLIC_AURA_PLAN_OFFERS, are exercised in a real browser. */
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createClient,type SupabaseClient} from '@supabase/supabase-js';
import {createNutritionPlanOfferPort} from '../lib/nutrition-plan-offer';
import {migrationBundle,migrationSource} from './migration-bundle';
import {assertOffersRuntime,offersContainer,offersGateway,offersTarget} from './personal-offers-safety';
import {offerSqlBundle} from './personal-offers-sources';
import {manualDish,recipeDish,sha256Lf} from './personal-recipes-sources';
const root=new URL('../.aura-integration/local-runtime/offers/',import.meta.url),app=new URL('../',import.meta.url);
const boundFiles=['scripts/personal-offers-local.ts','scripts/personal-offers-sources.ts','scripts/personal-offers-safety.ts','scripts/personal-recipes-sources.ts','scripts/migration-bundle.ts','scripts/start-local-validation-wsl.sh','supabase/local-validation/config.toml','e2e/auth-personal-offers-local.spec.cjs','playwright.personal-offers-local.config.cjs','playwright.config.cjs','lib/nutrition-plan-offer.ts','lib/nutrition-plan-handoff.ts','lib/nutrition-document-command.ts','lib/nutrition-contract.ts','lib/nutrition-persistence.ts','lib/nutrition-request.ts','lib/nutrition-water-command.ts','lib/nutrition-personal-plan.ts','components/PersonalMealPlan.tsx','components/PersonalPlanControls.tsx','app/aluno/page.tsx','components/NutritionPlanOfferControls.tsx','components/NutritionStaffOfferPanel.tsx','components/NutritionStudentOfferPanel.tsx','components/StudentPlanWithOffers.tsx','components/NutritionDocumentsWorkspace.tsx','components/ConnectedStudentWorkspace.tsx','lib/connected-student-context.ts','lib/use-nutrition-resource.ts','app/aluno/layout.tsx','components/StudentOffersEntry.tsx','lib/student-plan-offers.ts','components/PlanSourceAlert.tsx','components/StudentToday.tsx','lib/plan-source-alert.ts','supabase/review/nutrition-plan-offer-pause-v1.sql','supabase/review/nutrition-plan-offer-resume-v1.sql','lib/nutrition-document-persistence.ts','lib/nutrition-document-estimates.ts','lib/nutrition-personal-plan-changes.ts','lib/nutrition-plan-editor.ts','components/NutritionPlanEditor.tsx','lib/supabase.ts'];
const secrets:string[]=[],checks:string[]=[];
let phase='guard',keeper:ReturnType<typeof spawn>|null=null;
const pass=(name:string)=>{checks.push(name);console.log('PASS '+checks.length+': '+name);};
const redact=(text:string)=>{for(const s of secrets)text=text.replaceAll(s,'[PRIVATE]');return text.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,'[JWT]');};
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
/** Holds one row lock so that the real API requests overlap; `release` commits it. */
async function hold(lock:string){
 const name='aura_offers_'+randomUUID().replaceAll('-',''),child=spawn('wsl.exe',[...base,...psql],{windowsHide:true,stdio:['pipe','ignore','ignore']});
 const closed=new Promise<number|null>(resolve=>child.on('close',resolve));
 child.stdin.write(`set application_name='${name}';begin;${lock};\n`);
 await until(`select count(*) from pg_stat_activity where application_name='${name}' and state='idle in transaction'`,1);
 return async()=>{child.stdin.end('commit;\n');assert.equal(await closed,0);};
}
async function until(query:string,wanted:number){for(let i=0;i<25;i++){if(Number(sql(query))===wanted)return;await new Promise(r=>setTimeout(r,60));}throw Error('Lock synchronization failed');}
const blocked=(n:number)=>until("select count(*) from pg_stat_activity where wait_event_type='Lock' and query like '%aura\\_%'",n);
async function prepare(){
 phase='synthetic-sandbox';assert.equal(sql("select count(*) from auth.users where email is null or email not like 'synthetic-offers-%@example.invalid'"),'0');
 if(sql("select to_regclass('app_private.aura_migrations') is null")==='t'){
  phase='historical-migrations';sql(await migrationBundle({through:'20261016233912_sensitive_reads_aal2.sql'}));
  const old=sql('select jsonb_agg(to_jsonb(m) order by name) from app_private.aura_migrations m');sql(await migrationBundle());
  assert.equal(sql("select jsonb_agg(to_jsonb(m) order by name) from app_private.aura_migrations m where name not like '%nutrition%'"),old);
 }
 assert.equal(sql('select count(*) from app_private.aura_migrations'),'19');
 const bundle=await offerSqlBundle();
 // A stack prepared earlier keeps its verified prefix; only later sources are added.
 const marker=new URL('offers-prepared.json',root);let installed:string[]=[];
 if(sql("select to_regclass('public.nutrition_water') is null")!=='t'){
  const old=JSON.parse(await readFile(marker,'utf8'));assert.equal(old.scope,'synthetic-local-offers');installed=Object.keys(old.sources);
  assert.deepEqual(old.sources,Object.fromEntries(bundle.slice(0,installed.length).map(s=>[s.name,s.sha256])));
 }
 const missing=bundle.slice(installed.length);assert.ok(missing.length,'Every source is already installed');
 phase='offer-sources';sql('begin;'+missing.map(s=>`do $aura_step$begin raise notice 'installing ${s.name}';end$aura_step$;\n`+s.sql).join('\n')+'\ncommit;');sql("notify pgrst,'reload schema';");
 await writeFile(marker,JSON.stringify({scope:'synthetic-local-offers',sources:Object.fromEntries(bundle.map(s=>[s.name,s.sha256]))}),{mode:0o600});
 console.log('PASS: 19 historical migrations; '+installed.length+' sources already present, '+missing.length+' installed now.');
}
async function verifyInstalled(){
 const sources=Object.fromEntries((await offerSqlBundle()).map(s=>[s.name,s.sha256])),marker=JSON.parse(await readFile(new URL('offers-prepared.json',root),'utf8'));
 assert.equal(marker.scope,'synthetic-local-offers');assert.deepEqual(marker.sources,sources);
 const registry=JSON.parse(sql('select jsonb_agg(to_jsonb(m) order by name) from app_private.aura_migrations m')) as {name:string;checksum:string}[];assert.equal(registry.length,19);
 for(const m of registry){assert.match(m.name,/^(schema\.sql|002_assessments\.sql|003_branding\.sql|migrations\/\d{14}_[a-z0-9_]+\.sql)$/);assert.equal(createHash('sha256').update(migrationSource(m.name,await readFile(new URL('supabase/'+m.name,app),'utf8'))).digest('hex'),m.checksum);}
 return {sources,migrations:Object.fromEntries(registry.map(m=>[m.name,m.checksum]))};
}
/** Compares the text of each installed function with its last definition in the delivery files (source 21 onwards). */
async function installedFunctions(){
 const wanted=new Map<string,string>();
 for(const s of (await offerSqlBundle()).slice(20))for(const m of s.sql.matchAll(/create (?:or replace )?function (app_private|public)\.(\w+)\([\s\S]*?\sas (\$\w*\$)([\s\S]*?)\3/g))wanted.set(m[1]+'.'+m[2],m[4]);
 const rows=JSON.parse(sql(`select jsonb_agg(jsonb_build_object('name',n.nspname||'.'||p.proname,'source',p.prosrc)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname||'.'||p.proname in (${[...wanted.keys()].map(k=>"'"+k+"'").join(',')})`)) as {name:string;source:string}[];
 assert.equal(rows.length,wanted.size);for(const r of rows)assert.equal(r.source,wanted.get(r.name),r.name);
 return rows.length;
}
type Actor={id:string;email:string;password:string;secret:string;factorId:string;client:SupabaseClient};
const brake=async(name:'pause'|'resume')=>{sql(await readFile(new URL('supabase/review/nutrition-plan-offer-'+name+'-v1.sql',app),'utf8'));};
const paused=()=>Number(sql("select count(*) from pg_trigger where tgname='nutrition_offer_paused_v1'"));
type Failure={kind?:string;code?:string};
const refused=async(promise:PromiseLike<unknown>,kind:string)=>{let error:Failure|null=null;try{await promise;}catch(e){error=e as Failure;}assert.ok(error,'Expected refusal: '+kind);assert.equal(error.kind,kind);};
async function run(status:Record<string,string>){
 phase='installed-schema';const deadlocks=()=>sql("select deadlocks||' since '||coalesce(stats_reset::text,'creation') from pg_stat_database where datname=current_database()"),deadlocksBefore=deadlocks();const {sources:sqlSha256,migrations:migrationSha256}=await verifyInstalled();
 assert.equal(sql("select count(*) from auth.users where email is null or email not like 'synthetic-offers-%@example.invalid'"),'0');
 assert.equal(paused(),0,'Plan delivery is paused in this database: lift it first with supabase/review/nutrition-plan-offer-resume-v1.sql');
 const safeFetch:typeof fetch=(input,init)=>{const u=new URL(input instanceof Request?input.url:input.toString());assert.equal(u.origin,offersTarget);assert.ok(u.pathname.startsWith('/auth/v1/')||u.pathname.startsWith('/rest/v1/'));return fetch(input,{...init,redirect:'error'});};
 const key=status.PUBLISHABLE_KEY||status.ANON_KEY,options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:safeFetch}};
 const admin=createClient(offersTarget,status.SECRET_KEY||status.SERVICE_ROLE_KEY,options),id=randomUUID();
 const raw=async(c:SupabaseClient,name:string,args:Record<string,unknown>)=>{const r=await c.rpc(name,args);if(r.error)throw Object.assign(Error('Synthetic request refused'),{code:r.error.code});return r.data;};
 const code=async(promise:PromiseLike<unknown>,expected:string)=>{let error:Failure|null=null;try{await promise;}catch(e){error=e as Failure;}assert.ok(error,'Expected refusal: '+expected);assert.equal(error.code,expected);};
 phase='synthetic-identities';
 const actors:Record<string,Actor>={};
 const enrol=async(role:string)=>{
  const email=`synthetic-offers-${id}-${role}@example.invalid`,password=randomBytes(24).toString('base64url');secrets.push(password);
  const created=await admin.auth.admin.createUser({email,password,email_confirm:true,app_metadata:{synthetic:true}});assert.equal(created.error,null);
  const client=createClient(offersTarget,key,options);assert.equal((await client.auth.signInWithPassword({email,password})).error,null);
  const enrolled=await client.auth.mfa.enroll({factorType:'totp',friendlyName:'Synthetic offers factor'});assert.equal(enrolled.error,null);
  const factor=enrolled.data as {id:string;totp:{secret:string}};secrets.push(factor.totp.secret);
  assert.equal((await client.auth.mfa.challengeAndVerify({factorId:factor.id,code:totp(factor.totp.secret)})).error,null);
  actors[role]={id:created.data.user!.id,email,password,secret:factor.totp.secret,factorId:factor.id,client};return actors[role];
 };
 for(const role of ['owner','coach','second','unassigned','student-a','student-b','foreign-owner'])await enrol(role);
 const {owner,coach,second,unassigned}=actors,a=actors['student-a'],b=actors['student-b'],foreign=actors['foreign-owner'];
 const org=randomUUID(),otherOrg=randomUUID(),ca=randomUUID(),cb=randomUUID(),cc=randomUUID();
 sql(`begin;insert into organizations(id,name) values(${uid(org)},'Synthetic offers'),(${uid(otherOrg)},'Synthetic foreign');
  insert into organization_members(organization_id,user_id,role) values(${uid(org)},${uid(owner.id)},'owner'),(${uid(org)},${uid(coach.id)},'coach'),(${uid(org)},${uid(second.id)},'coach'),(${uid(org)},${uid(unassigned.id)},'coach'),(${uid(otherOrg)},${uid(foreign.id)},'owner');
  insert into clients(id,organization_id,full_name) values(${uid(ca)},${uid(org)},'Synthetic pupil A'),(${uid(cb)},${uid(org)},'Synthetic pupil B'),(${uid(cc)},${uid(otherOrg)},'Synthetic foreign pupil');
  insert into client_users(organization_id,client_id,user_id) values(${uid(org)},${uid(ca)},${uid(a.id)}),(${uid(org)},${uid(cb)},${uid(b.id)});commit;`);
 // Security policy and professional rights use the application's own functions and real sessions.
 phase='professional-rights';
 await raw(owner.client,'aura_security_policy_save',{p_org:org,p_required:true,p_revision:0});await raw(foreign.client,'aura_security_policy_save',{p_org:otherOrg,p_required:true,p_revision:0});
 const capability=(user:string,on:boolean)=>raw(owner.client,'aura_nutrition_capability_save',{p_org:org,p_user:user,p_enabled:on,p_write:on});
 const profile=(user:string,on:boolean)=>raw(owner.client,'aura_capability_save',{p_org:org,p_user:user,p_module:'profile',p_enabled:on,p_write:on});
 const assign=(user:string,client:string,on:boolean)=>raw(owner.client,'aura_assignment_save',{p_org:org,p_client:client,p_user:user,p_enabled:on});
 await profile(coach.id,true);await capability(coach.id,true);await assign(coach.id,ca,true);await assign(coach.id,cb,true);
 sql(`insert into app_private.participant_session_policy values(${uid(org)},${uid(cb)},${uid(b.id)},true,2592000,1,'Synthetic thirty-day preference',now());`);
 const port=(x:Actor|SupabaseClient,user:string,client:string,audience:'staff'|'student',organization=org)=>createNutritionPlanOfferPort(('client' in x?(x as Actor).client:x) as never,{organizationId:organization,clientId:client,userId:user},audience);
 const staff=port(coach,coach.id,ca,'staff'),student=port(a,a.id,ca,'student');
 phase='professional-documents';
 const save=(client:string,command:Record<string,unknown>)=>raw(coach.client,'aura_nutrition_document_save',{p_org:org,p_client:client,p_command:{contractVersion:1,requestId:randomUUID(),documentId:null,expectedRevision:0,operation:'save',body:null,reason:null,...command}}) as Promise<{documentId:string;revision:number}>;
 const publish=async(client:string,kind:string,document:string,expected:number)=>(await save(client,{kind,documentId:document,expectedRevision:expected,operation:'publish',reason:'Synthetic publication'})).revision;
 /** Real recipe and plan documents; `expected` is the body the student must receive. */
 async function publishedPlan(client:string,title:string){
  const template=recipeDish({recipe:randomUUID()}),recipe=await save(client,{kind:'recipe',body:template.snapshot}),revision=await publish(client,'recipe',recipe.documentId,recipe.revision);
  const reference={source:'recipe',recipeId:recipe.documentId,revision},frozen={...reference,snapshot:template.snapshot};
  const body=(main:unknown,option:unknown)=>({title,notes:'Synthetic plan notes',meals:[{id:first,label:'Synthetic manual meal',time:'09:00',primary:manualDish(),alternatives:[{id:alternative,label:'Synthetic frozen option',dish:option}]},{id:secondMeal,label:'Synthetic recipe meal',time:'13:00',primary:main,alternatives:[]}]});
  const first=randomUUID(),alternative=randomUUID(),secondMeal=randomUUID(),draft=await save(client,{kind:'plan',body:body(reference,reference)});
  return {documentId:draft.documentId,revision:await publish(client,'plan',draft.documentId,draft.revision),draftRevision:draft.revision,draftBody:body(reference,reference),expected:body(frozen,frozen)};
 }
 const main=await publishedPlan(ca,'Synthetic delivered plan');
 const link=await staff.recipient();assert.ok(link);
 const offer=(p:{documentId:string;revision:number},requestId=randomUUID(),by=staff)=>by.offer({recipientId:a.id,linkedAt:link.linkedAt,documentId:p.documentId,documentRevision:p.revision,requestId});
 const own=()=>raw(a.client,'aura_student_nutrition_plan_read',{p_org:org,p_client:ca}) as Promise<{revision:number;status:string;body:any}>;
 const history=async()=>(await raw(a.client,'aura_student_nutrition_plan_export',{p_org:org,p_client:ca}) as {versions:{revision:number;status:string;body:any}[]}).versions;
 const pending=async()=>{const p=await student.pending();assert.ok(p);return p;};
 const decision=(o:{offerId:string;sourceHash:string},operation:'accept'|'withdraw',expectedRevision:number,requestId=randomUUID())=>student.decide({offerId:o.offerId,sourceHash:o.sourceHash,operation,expectedRevision,requestId});

 phase='1-offer';
 assert.equal(link.recipientId,a.id);assert.equal(link.clientName,'Synthetic pupil A');assert.deepEqual(await staff.staffOffers(),{offers:[],nextCursor:null});assert.equal(await student.pending(),null);assert.equal((await own()).status,'none');
 const target={recipientId:a.id,linkedAt:link.linkedAt,documentId:main.documentId,documentRevision:main.revision};
 await refused(staff.offer({...target,recipientId:b.id,requestId:randomUUID()}),'denied');await refused(staff.offer({...target,documentRevision:main.draftRevision,requestId:randomUUID()}),'conflict');
 await refused(staff.offer({...target,linkedAt:'2026-01-01T00:00:00Z',requestId:randomUUID()}),'conflict');
 await refused(offer(main,randomUUID(),port(unassigned,unassigned.id,ca,'staff')),'denied');await refused(offer(main,randomUUID(),port(foreign,foreign.id,ca,'staff')),'denied');
 await refused(offer(main,randomUUID(),port(coach,second.id,ca,'staff')),'denied');
 assert.deepEqual(await staff.staffOffers(),{offers:[],nextCursor:null});
 const firstRequest=randomUUID(),o1=await offer(main,firstRequest);assert.equal(o1.replayed,false);assert.deepEqual(await offer(main,firstRequest),{...o1,replayed:true});
 await refused(offer({documentId:main.documentId,revision:main.draftRevision},firstRequest),'conflict');
 assert.deepEqual(await staff.offerStatus(firstRequest),{offerId:o1.offerId,recipientId:a.id,documentId:main.documentId,documentRevision:main.revision});
 const before=await staff.staffOffers();assert.equal(before.offers.length,1);assert.equal(before.offers[0].offerId,o1.offerId);
 pass('only the authorised professional can offer, only to the linked student and only the published version; repeating the same request does not duplicate it');

 phase='2-acceptance';
 const p1=await pending();assert.equal(p1.offerId,o1.offerId);assert.deepEqual(p1.source,main.expected);assert.deepEqual(p1.personalBody,main.expected);assert.equal((await own()).status,'none');
 await refused(decision({...p1,sourceHash:'0'.repeat(64)},'accept',0),'conflict');await refused(decision(p1,'accept',1),'conflict');assert.equal((await own()).status,'none');
 const acceptance=randomUUID(),accepted=await decision(p1,'accept',0,acceptance);assert.equal(accepted.personalRevision,1);assert.equal(accepted.replayed,false);assert.deepEqual(await decision(p1,'accept',0,acceptance),{...accepted,replayed:true});
 assert.deepEqual(await student.decisionStatus(acceptance),{offerId:o1.offerId,operation:'accept',expectedRevision:0,personalRevision:1});
 let plan=await own();assert.equal(plan.revision,1);assert.equal(plan.status,'available');assert.deepEqual(plan.body,main.expected);assert.equal(await student.pending(),null);
 const kept=await student.accepted();assert.equal(kept?.sourceState,'available');assert.equal(kept?.isCurrent,true);
 pass('the student previews the exact plan and accepts it; the personal copy keeps the frozen recipe with notes, version and grams');

 phase='3-privacy';
 assert.deepEqual(await staff.staffOffers(),before);
 await code(raw(coach.client,'aura_student_nutrition_plan_read',{p_org:org,p_client:ca}),'42501');await code(raw(coach.client,'aura_student_nutrition_plan_export',{p_org:org,p_client:ca}),'42501');
 const scope={p_org:org,p_client:ca,p_actor:coach.id};await code(raw(coach.client,'aura_nutrition_offer_accepted_v1',scope),'42501');await code(raw(coach.client,'aura_nutrition_offer_decision_status_v1',{...scope,p_request:acceptance}),'42501');
 for(const table of ['nutrition_plan_offer_receipts_v1','nutrition_personal_plan_versions'])assert.ok((await coach.client.schema('app_private').from(table).select('*')).error,table);
 assert.equal(sql("select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='app_private' and (c.relname like 'nutrition_plan_offer%' or c.relname in ('nutrition_offer_authority_invalidations_v2','nutrition_personal_plan_versions')) and c.relkind='r' and (not c.relrowsecurity or has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE'))"),'0');
 const checkPrivacy=async(expected:typeof before)=>assert.deepEqual(await staff.staffOffers(),expected);

 phase='4-reissue';
 const o2=await offer(main);assert.notEqual(o2.offerId,o1.offerId);let list=await staff.staffOffers();
 assert.deepEqual(list.offers.map(x=>[x.offerId,x.cancelled]),[[o2.offerId,false],[o1.offerId,true]]);
 assert.deepEqual(await own(),plan);assert.equal((await student.accepted())?.sourceState,'cancelled');
 const p2=await pending();assert.equal(p2.offerId,o2.offerId);const o3=await offer(main);await refused(decision(p2,'accept',1),'conflict');
 const p3=await pending();assert.equal(p3.offerId,o3.offerId);assert.deepEqual(await own(),plan);
 pass('reissue replaces the earlier offer, which can no longer be accepted, and leaves the accepted copy untouched');

 phase='5-cancellation';
 await refused(port(unassigned,unassigned.id,ca,'staff').cancel(o3.offerId),'denied');await refused(port(foreign,foreign.id,ca,'staff').cancel(o3.offerId),'denied');assert.equal((await pending()).offerId,o3.offerId);
 const cancelled=await staff.cancel(o3.offerId);assert.deepEqual(await staff.cancel(o3.offerId),cancelled);assert.equal(await student.pending(),null);await refused(decision(p3,'accept',1),'conflict');
 assert.deepEqual(await staff.cancel(o1.offerId),{offerId:o1.offerId,cancelled:true});assert.deepEqual(await own(),plan);

 phase='6-student-withdrawal';
 await offer(main);const p4=await pending();list=await staff.staffOffers();
 assert.equal((await decision(p4,'accept',1)).personalRevision,2);await checkPrivacy(list);
 assert.equal((await decision(p4,'withdraw',2)).personalRevision,3);await checkPrivacy(list);
 plan=await own();assert.equal(plan.status,'withdrawn');assert.equal(plan.body,null);
 let versions=await history();assert.deepEqual(versions.map(v=>v.status),['available','available','withdrawn']);assert.deepEqual(versions[0].body,main.expected);assert.deepEqual(versions[1].body,main.expected);
 await offer(main);const p5=await pending();assert.equal((await decision(p5,'accept',3)).personalRevision,4);
 const adjusted={...structuredClone(main.expected),title:'Synthetic private adjustment'};
 const edit=(expectedRevision:number,body:unknown)=>raw(a.client,'aura_student_nutrition_plan_change',{p_org:org,p_client:ca,p_command:{contractVersion:1,requestId:randomUUID(),expectedRevision,operation:'revise',body,comment:'Synthetic private edit'}});
 assert.equal((await edit(4,adjusted) as {planRevision:number}).planRevision,5);
 await refused(decision(p5,'withdraw',5),'conflict');await refused(decision(p5,'withdraw',4),'conflict');plan=await own();assert.equal(plan.revision,5);assert.deepEqual(plan.body,adjusted);
 // This offer was accepted and is still active: cancelling it now must not reveal or change anything on the student side.
 assert.equal((await student.accepted())?.sourceState,'available');assert.deepEqual(await staff.cancel(p5.offerId),{offerId:p5.offerId,cancelled:true});
 assert.equal((await student.accepted())?.sourceState,'cancelled');assert.deepEqual(await own(),plan);
 pass('cancellation blocks acceptance, answers the same when repeated or already accepted, and does not touch the accepted copy');
 pass('the professional sees the same list before and after the student accepts or withdraws, and cannot read receipts or the personal copy');
 pass('student withdrawal preserves history and is refused after a later personal edit');

 phase='7-publication-withdrawn';
 await offer(main);const p6=await pending();assert.equal((await decision(p6,'accept',5)).personalRevision,6);
 await save(ca,{kind:'plan',documentId:main.documentId,expectedRevision:main.revision,operation:'withdraw',reason:'Synthetic safety withdrawal'});
 const source=await student.accepted();assert.equal(source?.sourceState,'withdrawn');assert.equal(source?.isCurrent,true);assert.deepEqual((await own()).body,main.expected);await refused(offer(main),'conflict');
 // The correction is published in the same document: the copy in use is still the withdrawn one, for the panel and for the warning.
 const alert=(client:string,by:Actor)=>raw(by.client,'aura_student_plan_source_alert_v1',{p_org:org,p_client:client}) as Promise<{scope:unknown;sourceWithdrawn:boolean}>;
 assert.deepEqual(await alert(ca,a),{scope:{organizationId:org,clientId:ca,userId:a.id},sourceWithdrawn:true});for(const x of [b,coach])await code(alert(ca,x),'42501');
 const corrected=await save(ca,{kind:'plan',documentId:main.documentId,expectedRevision:main.revision+1,body:{...main.draftBody,title:'Synthetic corrected plan'},reason:'Synthetic correction'}),again=await publish(ca,'plan',main.documentId,corrected.revision);
 assert.equal((await student.accepted())?.sourceState,'withdrawn');assert.equal((await alert(ca,a)).sourceWithdrawn,true);await save(ca,{kind:'plan',documentId:main.documentId,expectedRevision:again,operation:'withdraw',reason:'Synthetic replacement'});
 const next=await publishedPlan(ca,'Synthetic second plan');await offer(next);const p7=await pending();
 const revised=await save(ca,{kind:'plan',documentId:next.documentId,expectedRevision:next.revision,body:{...next.draftBody,title:'Synthetic second plan revised'},reason:'Synthetic revision'});
 const current={documentId:next.documentId,revision:await publish(ca,'plan',next.documentId,revised.revision)};
 assert.equal(await student.pending(),null);await refused(decision(p7,'accept',6),'conflict');assert.equal((await own()).revision,6);
 pass('a publication withdrawn by the professional reaches the student as withdrawn while the copy is kept, still does after a correction is published, and the warning is refused to others; a superseded publication can no longer be accepted');

 phase='8-authority';
 for(const [lose,restore] of [[()=>capability(coach.id,false),()=>capability(coach.id,true)],[()=>assign(coach.id,ca,false),()=>assign(coach.id,ca,true)],[()=>profile(coach.id,false),()=>profile(coach.id,true)]] as const){
  const o=await offer(current),p=await pending();assert.equal(p.offerId,o.offerId);await lose();
  assert.equal(await student.pending(),null);await refused(decision(p,'accept',6),'conflict');await refused(offer(current),'denied');await refused(staff.cancel(o.offerId),'denied');
  await restore();assert.equal(await student.pending(),null);await refused(decision(p,'accept',6),'conflict');
 }
 const shared=await offer(current);assert.equal((await pending()).offerId,shared.offerId);const colleague=port(second,second.id,ca,'staff');await refused(colleague.cancel(shared.offerId),'denied');
 await profile(second.id,true);await capability(second.id,true);await assign(second.id,ca,true);assert.deepEqual(await colleague.staffOffers(),{offers:[],nextCursor:null});
 assert.equal((await colleague.cancel(shared.offerId)).cancelled,true);assert.equal(await student.pending(),null);assert.equal((await own()).revision,6);
 pass('losing nutrition, assignment or profile rights invalidates earlier offers permanently, even after the right returns; a newly authorised colleague can cancel');

 phase='9-isolation';
 await offer(current);const p9=await pending();
 const strangerScope={p_org:org,p_client:ca};
 await refused(port(b,b.id,ca,'student').pending(),'denied');await refused(port(b,a.id,ca,'student').pending(),'denied');await refused(port(foreign,foreign.id,ca,'staff').staffOffers(),'denied');
 await refused(port(b,b.id,ca,'student').decide({offerId:p9.offerId,sourceHash:p9.sourceHash,operation:'accept',expectedRevision:0,requestId:randomUUID()}),'denied');
 await refused(port(b,b.id,cb,'student').decide({offerId:p9.offerId,sourceHash:p9.sourceHash,operation:'accept',expectedRevision:0,requestId:randomUUID()}),'denied');
 for(const x of [a,coach]){
  const single=createClient(offersTarget,key,options);assert.equal((await single.auth.signInWithPassword({email:x.email,password:x.password})).error,null);
  await code(raw(single,x===a?'aura_nutrition_offer_read_v1':'aura_nutrition_offer_staff_list_v1',{...strangerScope,p_actor:x.id,...(x===a?{}:{p_after:null})}),'PT403');await single.auth.signOut({scope:'local'});
 }
 const anonymous=createClient(offersTarget,key,options);
 for(const [name,args] of [['read_v1',{}],['accepted_v1',{}],['recipients_v1',{}],['staff_list_v1',{p_after:null}],['cancel_v1',{p_offer:p9.offerId}],['request_status_v1',{p_request:randomUUID()}],['decision_status_v1',{p_request:randomUUID()}],['decide_v1',{p_offer:p9.offerId,p_request:randomUUID(),p_operation:'accept',p_expected:6,p_source_hash:p9.sourceHash}],['create_v1',{p_recipient:a.id,p_linked_at:link.linkedAt,p_document:current.documentId,p_revision:current.revision,p_request:randomUUID()}]] as [string,Record<string,unknown>][])await code(raw(anonymous,'aura_nutrition_offer_'+name,{...strangerScope,p_actor:a.id,...args}),'42501');
 assert.equal((await own()).revision,6);assert.equal((await pending()).offerId,p9.offerId);

 // Rows held by a separate transaction make the real requests overlap in a known arrival order.
 phase='10-simultaneous-accept-cancel';
 let head=6;const orgLock=`select 1 from public.organizations where id=${uid(org)} for update`,outcomes:string[]=[];
 async function overlap(lock:string,one:()=>Promise<unknown>,two:()=>Promise<unknown>){
  const release=await hold(lock);let results:Promise<PromiseSettledResult<unknown>[]>|null=null;
  try{const x=one();x.catch(()=>{});await blocked(1);const y=two();y.catch(()=>{});await blocked(2);results=Promise.allSettled([x,y]);}finally{await release();}
  return results!;
 }
 const won=(r:PromiseSettledResult<unknown>)=>r.status==='fulfilled',kindOf=(r:PromiseSettledResult<unknown>)=>r.status==='rejected'?String((r.reason as Failure).kind||(r.reason as Failure).code):'ok';
 for(const acceptFirst of [true,false]){
  const o=await offer(current),p=await pending(),accept=()=>decision(p,'accept',head),cancel=()=>staff.cancel(o.offerId);
  const results=await overlap(orgLock,acceptFirst?accept:cancel,acceptFirst?cancel:accept),[acceptResult,cancelResult]=acceptFirst?results:[results[1],results[0]];
  assert.ok(won(cancelResult));if(won(acceptResult))head++;else assert.equal(kindOf(acceptResult),'conflict');outcomes.push(kindOf(acceptResult));
  assert.equal((await own()).revision,head);assert.equal(await student.pending(),null);assert.ok((await staff.staffOffers()).offers.find(x=>x.offerId===o.offerId)?.cancelled);
 }
 assert.deepEqual(outcomes,['ok','conflict']);
 phase='10-simultaneous-double-accept';
 await offer(current);const p10=await pending(),twice=await overlap(orgLock,()=>decision(p10,'accept',head),()=>decision(p10,'accept',head));
 assert.deepEqual(twice.map(kindOf).sort(),['conflict','ok']);head++;assert.equal((await own()).revision,head);
 await offer(current);const p11=await pending(),same=randomUUID(),replay=await overlap(orgLock,()=>decision(p11,'accept',head,same),()=>decision(p11,'accept',head,same));
 assert.ok(replay.every(won));assert.deepEqual(replay.map(r=>(r as PromiseFulfilledResult<{replayed:boolean}>).value.replayed).sort(),[false,true]);head++;assert.equal((await own()).revision,head);
 const body=(await own()).body;
 // The edit takes the student's own lock and waits for the held link; the acceptance then arrives.
 phase='10-simultaneous-edit-accept';
 await offer(current);const p12=await pending(),linkLock=`select 1 from public.client_users where organization_id=${uid(org)} and client_id=${uid(ca)} for update`;
 const crossed=await overlap(linkLock,()=>edit(head,{...body,title:'Synthetic simultaneous edit'}),()=>decision(p12,'accept',head));
 const kinds=crossed.map(kindOf);assert.equal(crossed.filter(won).length,1,'Exactly one of edit and acceptance must win: '+kinds.join(', '));head++;assert.equal((await own()).revision,head);
 assert.ok(kinds.every(k=>['ok','conflict','PT409'].includes(k)),'Loser must receive a clean conflict: edit='+kinds[0]+', accept='+kinds[1]);
 // Opposite arrival order: the acceptance holds the organization and the plan, then the edit arrives.
 await offer(current);const p14=await pending(),opposite=await overlap(linkLock,()=>decision(p14,'accept',head),()=>edit(head,{...body,title:'Synthetic late edit'}));
 assert.deepEqual(opposite.map(kindOf),['ok','PT409']);head++;assert.equal((await own()).revision,head);assert.deepEqual((await own()).body,p14.personalBody);
 versions=await history();assert.deepEqual(versions.map(v=>v.revision),Array.from({length:head},(_,i)=>i+1));
 assert.equal(sql(`select count(*) from app_private.nutrition_plan_offer_receipts_v1 r where r.organization_id=${uid(org)} and not exists(select 1 from app_private.nutrition_personal_plan_versions v where v.organization_id=r.organization_id and v.client_id=r.client_id and v.personal_user_id=r.recipient and v.revision=r.personal_revision)`),'0');
 pass('simultaneous accept and cancel, double acceptance, and acceptance with a personal edit leave a single coherent result');

 phase='simultaneous-meal-record';
 // Student B uses the daily session. The receipts table is paused, so the meal already holds its rows when staff change the same record.
 let recordRevision=1;const mealBody=()=>({contractVersion:1,requestId:randomUUID(),mealId:null,expectedRevision:0,consumedOn:'2026-01-02',mealKind:'lunch',operation:'save',items:manualDish().items});
 const mealB=(command=mealBody())=>raw(b.client,'aura_student_nutrition_meal_save',{p_org:org,p_client:cb,p_command:command});
 const recordB=async(name:string,archived=false)=>{recordRevision=Number(await raw(owner.client,'aura_client_change',{p_org:org,p_client:cb,p_name:name,p_archived:archived,p_revision:recordRevision}));};
 const receiptsLock='lock table app_private.nutrition_requests in share mode',recordLock=`select 1 from public.clients where id=${uid(cb)} for update`,mealsB=()=>Number(sql(`select count(*) from public.nutrition_meals where client_id=${uid(cb)}`));
 assert.deepEqual((await overlap(receiptsLock,()=>mealB(),()=>recordB('Synthetic renamed pupil'))).map(kindOf),['ok','ok']);assert.equal(mealsB(),1);
 assert.deepEqual((await overlap(recordLock,()=>recordB('Synthetic pupil B'),()=>mealB())).map(kindOf),['ok','ok']);assert.equal(mealsB(),2);
 // Archived while the meal waits: the meal is refused and nothing is kept.
 assert.deepEqual((await overlap(recordLock,()=>recordB('Synthetic pupil B',true),()=>mealB())).map(kindOf),['ok','42501']);assert.equal(mealsB(),2);await recordB('Synthetic pupil B');
 pass('a meal saved under the daily session and a staff change to the same student record both finish in either arrival order, without a deadlock; a meal that waits for the archiving of the record is refused and leaves nothing');

 phase='simultaneous-target-record';
 // The first reference of a day only met the record through its foreign key, after access had been checked.
 const targetBody=(targetDate:string)=>({contractVersion:1,requestId:randomUUID(),expectedRevision:0,targetDate,targets:{contractVersion:1,source:'manual',nutrients:{calories:2000,protein:100,carbs:null,fat:null}},reason:'Synthetic daily reference'});
 const targetB=(command:ReturnType<typeof targetBody>)=>raw(b.client,'aura_student_nutrition_targets_save',{p_org:org,p_client:cb,p_command:command});
 const targetsB=()=>Number(sql(`select count(*) from public.nutrition_personal_targets where client_id=${uid(cb)}`)),targetReceiptsLock='lock table app_private.nutrition_personal_target_requests in share mode';
 assert.deepEqual((await overlap(recordLock,()=>recordB('Synthetic pupil B',true),()=>targetB(targetBody('2026-01-03')))).map(kindOf),['ok','42501']);assert.equal(targetsB(),0);await recordB('Synthetic pupil B');
 assert.deepEqual((await overlap(targetReceiptsLock,()=>targetB(targetBody('2026-01-04')),()=>recordB('Synthetic pupil B',true))).map(kindOf),['ok','ok']);assert.equal(targetsB(),1);await recordB('Synthetic pupil B');
 pass('the first reference of a day is refused and leaves nothing when the record is archived while it waits; when it arrives first it is saved and the archiving follows, without a deadlock');

 phase='lock-wait-limit';
 // A test transaction holds the organization row, as a staff change would, for longer than the limit: all three student writes give up and keep nothing, and the same requests work afterwards.
 {
  const meal=mealBody(),target=targetBody('2026-01-05'),change={contractVersion:1,requestId:randomUUID(),expectedRevision:head,operation:'revise',body,comment:'Synthetic waiting edit'};
  const writes=[()=>mealB(meal),()=>targetB(target),()=>raw(a.client,'aura_student_nutrition_plan_change',{p_org:org,p_client:ca,p_command:change})],meals=mealsB(),targets=targetsB();
  const release=await hold(orgLock);const waits:number[]=[];
  try{const started=Date.now(),results=Promise.allSettled(writes.map((w,i)=>w().finally(()=>{waits[i]=Date.now()-started;})));await blocked(3);assert.deepEqual((await results).map(kindOf),['55P03','55P03','55P03']);}finally{await release();}
  assert.ok(waits.length===3&&waits.every(w=>w>=4500&&w<7500),'Unexpected waits: '+waits.join(', '));assert.equal(mealsB(),meals);assert.equal(targetsB(),targets);assert.equal((await own()).revision,head);
  for(const w of writes)assert.equal((await w() as {replayed:boolean}).replayed,false);head++;assert.equal(mealsB(),meals+1);assert.equal(targetsB(),targets+1);assert.equal((await own()).revision,head);
 }
 pass('a meal, a daily reference and a personal plan change each give up after about 5 seconds behind a held organization row, keep nothing, and the same requests succeed afterwards');

 // Access is removed through the application while the student accepts, in both arrival orders.
 phase='11-simultaneous-removal-accept';
 let recordA=1;const archiveA=async(archived:boolean)=>{recordA=Number(await raw(owner.client,'aura_client_change',{p_org:org,p_client:ca,p_name:'Synthetic pupil A',p_archived:archived,p_revision:recordA}));};
 const rejoin=async()=>{sql(`insert into public.organization_members(organization_id,user_id,role) values(${uid(org)},${uid(coach.id)},'coach');`);await profile(coach.id,true);await capability(coach.id,true);await assign(coach.id,ca,true);await assign(coach.id,cb,true);};
 const relink=async()=>{sql(`update public.client_users set revoked_at=null where organization_id=${uid(org)} and client_id=${uid(ca)};`);};
 const receipts=(o:{offerId:string})=>Number(sql(`select count(*) from app_private.nutrition_plan_offer_receipts_v1 where offer_id=${uid(o.offerId)} and operation='accept'`));
 // `lost`: the offer itself is invalidated for good. The other two close the student's access; the offer returns only because the same link date is restored here.
 const removals:{name:string;lost:boolean;remove:()=>Promise<unknown>;restore:()=>Promise<unknown>}[]=[
  {name:'assignment',lost:true,remove:()=>assign(coach.id,ca,false),restore:()=>assign(coach.id,ca,true)},
  {name:'nutrition',lost:true,remove:()=>capability(coach.id,false),restore:()=>capability(coach.id,true)},
  {name:'profile',lost:true,remove:()=>profile(coach.id,false),restore:()=>profile(coach.id,true)},
  {name:'member',lost:true,remove:()=>raw(owner.client,'aura_team_change',{p_org:org,p_user:coach.id,p_role:null}),restore:rejoin},
  {name:'link',lost:false,remove:()=>raw(owner.client,'aura_student_revoke',{p_org:org,p_client:ca}),restore:relink},
  {name:'archive',lost:false,remove:()=>archiveA(true),restore:()=>archiveA(false)},
 ];
 for(const x of removals)for(const removeFirst of [true,false]){
  phase='11-simultaneous-removal-accept:'+x.name+(removeFirst?':removal-first':':acceptance-first');
  await offer(current);const p=await pending(),accept=()=>decision(p,'accept',head);
  const results=(await overlap(orgLock,removeFirst?x.remove:accept,removeFirst?accept:x.remove)).map(kindOf);
  assert.deepEqual(results,removeFirst?['ok',x.lost?'conflict':'denied']:['ok','ok']);if(!removeFirst)head++;
  assert.equal(receipts(p),removeFirst?0:1);
  if(x.lost){assert.equal(await student.pending(),null);if(!removeFirst){const k=await student.accepted();assert.equal(k?.offerId,p.offerId);assert.equal(k?.sourceState,'authority_lost');assert.equal(k?.isCurrent,true);}}
  else{await refused(student.pending(),'denied');await refused(student.accepted(),'denied');await refused(accept(),'denied');if(x.name==='link')await code(own(),'42501');}
  await x.restore();const now=await own();assert.equal(now.revision,head);if(!removeFirst)assert.deepEqual(now.body,p.personalBody);
  if(x.lost){assert.equal(await student.pending(),null);if(removeFirst)await refused(accept(),'conflict');else assert.equal((await student.accepted())?.sourceState,'authority_lost');}
  else if(removeFirst)assert.equal((await pending()).offerId,p.offerId);else assert.equal((await student.accepted())?.sourceState,'available');
  assert.equal(receipts(p),removeFirst?0:1);
 }
 pass('removing the assignment, the nutrition or profile right, the team membership, the student link or archiving the record at the same time as an acceptance both finish without a deadlock in either arrival order: removal first refuses the acceptance and writes nothing, acceptance first keeps one private copy; rights lost by the professional never revive the offer');

 phase='12-after-lost-authority';
 await offer(current);const p15=await pending(),lostAnswer=randomUUID(),given=await decision(p15,'accept',head,lostAnswer);head++;await assign(coach.id,ca,false);
 assert.deepEqual(await decision(p15,'accept',head-1,lostAnswer),{...given,replayed:true});assert.equal(receipts(p15),1);assert.equal((await own()).revision,head);
 assert.equal((await decision(p15,'withdraw',head)).personalRevision,head+1);head++;assert.equal((await own()).status,'withdrawn');await assign(coach.id,ca,true);
 pass('after the professional loses the assignment, repeating the same acceptance returns the same receipt without a second copy, and the student can still withdraw the accepted plan');

 // An administrator changing the tables by hand does not take the organization lock used by the application.
 phase='13-direct-removal';
 const memberRow=`organization_id=${uid(org)} and user_id=${uid(coach.id)}`,removeMember=`delete from public.organization_members where ${memberRow}`;
 const held=(text:string)=>until(`select count(*) from pg_stat_activity where state='idle in transaction' and query like '${text}%'`,1);
 await offer(current);const p16=await pending();let release=await hold(`update public.client_users set revoked_at=now() where organization_id=${uid(org)} and client_id=${uid(ca)}`),late:Promise<unknown>;
 try{await held('update public.client_users');late=decision(p16,'accept',head);late.catch(()=>{});await blocked(1);}finally{await release();}
 await refused(late,'denied');assert.equal(receipts(p16),0);await relink();assert.equal((await own()).revision,head);
 // Uncommitted removal of the professional: the acceptance does not wait and counts as having arrived just before.
 await offer(current);const p17=await pending();release=await hold(removeMember);
 try{await held('delete from public.organization_members');assert.equal((await decision(p17,'accept',head)).personalRevision,head+1);head++;await held('delete from public.organization_members');assert.equal(sql(`select count(*) from public.organization_members where ${memberRow}`),'1');}finally{await release();}
 assert.equal(sql(`select count(*) from public.organization_members where ${memberRow}`),'0');assert.equal(receipts(p17),1);assert.equal((await student.accepted())?.sourceState,'authority_lost');await rejoin();assert.equal((await student.accepted())?.sourceState,'authority_lost');
 // The same removal after locking the organization row, as the application does, makes the acceptance wait and be refused.
 await offer(current);const p18=await pending();release=await hold(orgLock+';'+removeMember);
 try{await held('delete from public.organization_members');late=decision(p18,'accept',head);late.catch(()=>{});await blocked(1);}finally{await release();}
 await refused(late,'conflict');assert.equal(receipts(p18),0);await rejoin();assert.equal((await own()).revision,head);assert.deepEqual((await own()).body,p17.personalBody);
 assert.deepEqual((await history()).map(v=>v.revision),Array.from({length:head},(_,i)=>i+1));
 pass('removals made directly in the tables: an unlinked student is refused; an acceptance does not wait for an uncommitted removal of the professional and the copy is then marked as having lost its authority; locking the organization row first makes that acceptance wait and be refused');

 phase='9-ended-link-and-session';
 await offer(current);const p13=await pending();
 // Access removed first: the waiting change is refused. The same link is then restored for the opposite order.
 const revoke=()=>raw(owner.client,'aura_student_revoke',{p_org:org,p_client:ca}),lateEdit=await overlap(linkLock,revoke,()=>edit(head,{...body,title:'Synthetic edit after revocation'}));
 assert.deepEqual(lateEdit.map(kindOf),['ok','42501']);sql(`update public.client_users set revoked_at=null where organization_id=${uid(org)} and client_id=${uid(ca)};`);
 assert.equal((await own()).revision,head);assert.equal((await pending()).offerId,p13.offerId);
 // The student is saving a change when the owner removes access: both must finish, in order, without a deadlock.
 const crossedRevocation=await overlap(linkLock,()=>edit(head,{...body,title:'Synthetic edit during revocation'}),revoke);
 assert.deepEqual(crossedRevocation.map(kindOf),['ok','ok']);head++;await refused(student.pending(),'denied');await refused(decision(p13,'accept',head),'denied');assert.equal(await staff.recipient(),null);
 sql(`update public.client_users set revoked_at=null,linked_at=statement_timestamp() where organization_id=${uid(org)} and client_id=${uid(ca)};`);assert.equal((await own()).revision,head);assert.equal(await student.pending(),null);await refused(decision(p13,'accept',head),'denied');await refused(offer(current),'conflict');
 const live=(await a.client.auth.getSession()).data.session!,stale=createClient(offersTarget,key,{...options,global:{fetch:safeFetch,headers:{Authorization:'Bearer '+live.access_token}}});secrets.push(live.access_token);
 await port(stale,a.id,ca,'student').pending();assert.equal((await a.client.auth.signOut({scope:'global'})).error,null);await refused(port(stale,a.id,ca,'student').pending(),'denied');
 pass('another student, another organization, a session without second factor, an ended session, a revoked link and anonymous requests are refused; revocation during a personal edit completes cleanly');

 phase='browser-offer';
 const forB=await publishedPlan(cb,'Synthetic browser plan'),staffB=port(coach,coach.id,cb,'staff'),linkB=await staffB.recipient();assert.equal(linkB?.recipientId,b.id);
 const offerB=await staffB.offer({recipientId:b.id,linkedAt:linkB!.linkedAt,documentId:forB.documentId,documentRevision:forB.revision,requestId:randomUUID()});
 const ownerToken=(await owner.client.auth.getSession()).data.session!.access_token;secrets.push(ownerToken);
 const directory=new URL('run-'+id+'/',root);await mkdir(directory,{recursive:true});const fixture=new URL('account.private.json',directory);
 await writeFile(fixture,JSON.stringify({scope:'synthetic-personal-offers-browser',org,publishableKey:key,offerId:offerB.offerId,expected:forB.expected,account:{id:b.id,clientId:cb,email:b.email,password:b.password,secret:b.secret},coach:{email:coach.email,password:coach.password,secret:coach.secret},ownerToken}),{mode:0o600});
 const env={...process.env,NEXT_PUBLIC_SUPABASE_URL:offersTarget,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:key,NEXT_PUBLIC_AURA_NATIVE_NUTRITION:'1',NEXT_PUBLIC_AURA_PERSONAL_NUTRITION:'1',NEXT_PUBLIC_AURA_PRIVATE_PORTAL:'1',NEXT_PUBLIC_AURA_PERSONAL_PLAN:'1',NEXT_PUBLIC_AURA_PLAN_OFFERS:'1',NEXT_PUBLIC_AURA_AUTHENTICATED_OVERVIEW:'1',NEXT_PUBLIC_AURA_CONNECTED_STUDENT:'1',NEXT_PUBLIC_AURA_TODAY:'1',NEXT_PUBLIC_AURA_PRIVATE_DAILY_SESSION:'1',NEXT_TELEMETRY_DISABLED:'1',AURA_E2E_AUTH:'1',AURA_OFFERS_BROWSER_FILE:fileURLToPath(fixture)};
 let failureLog='';
 const node=(args:string[],timeout:number,extra:Record<string,string>={})=>{try{execFileSync(process.execPath,args,{env:{...env,...extra},cwd:fileURLToPath(app),stdio:'pipe',windowsHide:true,timeout});}catch(e){failureLog=redact(String((e as {stdout?:unknown}).stdout||'')+String((e as {stderr?:unknown}).stderr||''));throw Error('Synthetic '+phase+' failed');}};
 try{
  phase='browser-build';node([fileURLToPath(new URL('node_modules/next/dist/bin/next',app)),'build'],240000);
  phase='real-browser';node([fileURLToPath(new URL('node_modules/@playwright/test/cli.js',app)),'test','--config','playwright.personal-offers-local.config.cjs'],300000);
 }catch(e){await writeFile(new URL('browser.failure.private.log',directory),failureLog,{mode:0o600});throw e;}finally{await rm(fixture,{force:true});}
 pass('the existing student page shows no plan before consent, the accepted plan with its manual meal, frozen recipe and frozen alternative, and then the withdrawn state with history exported');

 pass('with the delivery buttons and two real sessions, the professional offers, reissues and cancels, and the student follows the link on the entry page, reviews, accepts and withdraws; an acceptance whose answer was lost is recovered by its receipt without a second request; the professional list is identical before and after acceptance; after a safety withdrawal the entry page and the connected areas warn beside the plan, also once the correction is published; a revoked link clears the student page and removes the recipient and the offer button from the professional page');

 // Going back after plans with recipes were accepted: the brake in the database, then the pages with delivery off, then on again.
 phase='rollback-setup';
 for(let attempt=0;;attempt++){const r=await coach.client.auth.mfa.challengeAndVerify({factorId:coach.factorId,code:totp(coach.secret)});if(!r.error)break;assert.ok(attempt<2,'Synthetic second factor renewal failed');await new Promise(done=>setTimeout(done,30000-Date.now()%30000+150));}
 const c=await enrol('student-c'),cd=randomUUID();sql(`begin;insert into clients(id,organization_id,full_name) values(${uid(cd)},${uid(org)},'Synthetic pupil C');insert into client_users(organization_id,client_id,user_id) values(${uid(org)},${uid(cd)},${uid(c.id)});commit;`);await assign(coach.id,cd,true);
 const planC=await publishedPlan(cd,'Synthetic rollback plan'),staffC=port(coach,coach.id,cd,'staff'),studentC=port(c,c.id,cd,'student'),linkC=await staffC.recipient();assert.equal(linkC?.recipientId,c.id);
 const give=(revision:number)=>staffC.offer({recipientId:c.id,linkedAt:linkC!.linkedAt,documentId:planC.documentId,documentRevision:revision,requestId:randomUUID()}),pendingC=async()=>{const p=await studentC.pending();assert.ok(p);return p;};
 const decideC=(o:{offerId:string;sourceHash:string},expectedRevision:number,requestId=randomUUID())=>studentC.decide({offerId:o.offerId,sourceHash:o.sourceHash,operation:'accept',expectedRevision,requestId}),ownC=()=>raw(c.client,'aura_student_nutrition_plan_read',{p_org:org,p_client:cd}) as Promise<{revision:number;status:string;body:any}>;
 await give(planC.revision);const firstC=await pendingC(),requestC=randomUUID(),givenC=await decideC(firstC,0,requestC),planOfC=await ownC();assert.deepEqual(planOfC.body,planC.expected);
 const waitingC=await give(planC.revision),laterC=await pendingC();assert.equal(laterC.offerId,waitingC.offerId);
 try{
  // A write in progress that does not finish: the brake gives up whole instead of being half installed.
  phase='rollback-brake';let release=await hold('lock table app_private.nutrition_plan_offer_receipts_v1 in row exclusive mode');try{await assert.rejects(brake('pause'),/lock timeout/);assert.equal(paused(),0);}finally{await release();}
  // An acceptance already sent and still waiting when the brake is installed is refused too.
  let late:Promise<unknown>;release=await hold(orgLock);try{late=decideC(laterC,1);late.catch(()=>{});await blocked(1);await brake('pause');assert.equal(paused(),2);}finally{await release();}
  await refused(late,'paused');await refused(decideC(laterC,1),'paused');await refused(give(planC.revision),'paused');assert.equal((await pendingC()).offerId,waitingC.offerId);
  assert.deepEqual(await decideC(firstC,0,requestC),{...givenC,replayed:true});assert.deepEqual(await ownC(),planOfC);assert.equal((await staffC.cancel(waitingC.offerId)).cancelled,true);assert.equal(await studentC.pending(),null);
  await save(cd,{kind:'plan',documentId:planC.documentId,expectedRevision:planC.revision,operation:'withdraw',reason:'Synthetic safety withdrawal'});assert.equal((await alert(cd,c)).sourceWithdrawn,true);
  pass('the brake in the database refuses new offers and acceptances, including one already waiting, and installs nothing when it cannot get in; the plan with its recipe, a repeated request, the cancellation and the withdrawal warning keep working');
  const offDirectory=new URL('run-'+id+'-off/',root);await mkdir(offDirectory,{recursive:true});const offFixture=new URL('account.private.json',offDirectory);
  await writeFile(offFixture,JSON.stringify({scope:'synthetic-personal-offers-browser',org,publishableKey:key,expected:planC.expected,account:{id:c.id,clientId:cd,email:c.email,password:c.password,secret:c.secret},coach:{email:coach.email}}),{mode:0o600});
  const off={NEXT_PUBLIC_AURA_PLAN_OFFERS:'0',AURA_OFFERS_BROWSER_FILE:fileURLToPath(offFixture)};
  try{phase='rollback-build';node([fileURLToPath(new URL('node_modules/next/dist/bin/next',app)),'build'],240000,off);phase='rollback-browser';node([fileURLToPath(new URL('node_modules/@playwright/test/cli.js',app)),'test','--config','playwright.personal-offers-local.config.cjs'],300000,off);}
  catch(e){await writeFile(new URL('browser.failure.private.log',offDirectory),failureLog,{mode:0o600});throw e;}finally{await rm(offFixture,{force:true});}
  assert.deepEqual(await ownC(),planOfC);
 }finally{await brake('resume');}
 phase='rollback-resume';assert.equal(paused(),0);
 const fixedC=await save(cd,{kind:'plan',documentId:planC.documentId,expectedRevision:planC.revision+1,body:{...planC.draftBody,title:'Synthetic corrected rollback plan'},reason:'Synthetic correction'});await give(await publish(cd,'plan',planC.documentId,fixedC.revision));
 assert.equal((await decideC(await pendingC(),1)).personalRevision,2);assert.equal((await alert(cd,c)).sourceWithdrawn,false);
 assert.deepEqual((await raw(c.client,'aura_student_nutrition_plan_export',{p_org:org,p_client:cd}) as {versions:{body:unknown}[]}).versions.map(v=>v.body),[planC.expected,{...planC.expected,title:'Synthetic corrected rollback plan'}]);
 pass('the same pages built with delivery off show the accepted plan with its recipe and the withdrawal warning on the entry page and the connected areas, without any delivery button, link or request; once the brake is lifted a corrected plan is offered and accepted, the warning ends and both versions stay in the history');

 phase='evidence';
 const wrappers=JSON.parse(sql("select jsonb_agg(jsonb_build_object('definer',p.prosecdef,'config',p.proconfig,'anon',has_function_privilege('anon',p.oid,'execute'),'authenticated',has_function_privilege('authenticated',p.oid,'execute'))) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (p.proname like 'aura_nutrition_offer_%' or p.proname='aura_student_plan_source_alert_v1')"));
 assert.equal(wrappers.length,10);assert.ok(wrappers.every((p:any)=>!p.definer&&!p.anon&&p.authenticated&&p.config.includes('search_path=""')));
 assert.equal(sql("select prosrc like '%if p_personal and app_private.participant_daily_allowed(p_org,p_client) then perform 1 from public.organizations where id=p_org for key share;else perform app_private.require_sensitive_session(p_org);end if;%' from pg_proc where oid='app_private.nutrition_meal_save_scoped(uuid,uuid,jsonb,boolean)'::regprocedure"),'t');
 assert.equal(sql("select prosrc like '%if app_private.participant_daily_allowed(p_org,p_client) then perform 1 from public.organizations where id=p_org for key share;else perform app_private.require_sensitive_session(p_org);end if;%' from pg_proc where oid='app_private.student_nutrition_targets_save(uuid,uuid,jsonb)'::regprocedure"),'t');
 assert.equal(sql("select count(*) from pg_proc where oid in ('app_private.nutrition_meal_save_scoped(uuid,uuid,jsonb,boolean)'::regprocedure,'app_private.student_nutrition_targets_save(uuid,uuid,jsonb)'::regprocedure,'app_private.student_nutrition_plan_change(uuid,uuid,jsonb)'::regprocedure) and 'lock_timeout=5s'=any(proconfig)"),'3');
 const compared=await installedFunctions();assert.ok(compared>=20);
 pass('source files match their reviewed identities; every function defined by the offer, frozen recipe, lock order and withdrawn source files is installed with exactly that text, and the meal and daily reference functions have the corrected daily session gate and, with personal plan changes, the 5 second limit; every public offer function and the withdrawn source warning run with the caller rights, are closed to anonymous access and have a fixed search path');
 assert.equal(deadlocks(),deadlocksBefore,'The database recorded a deadlock during the rehearsal');
 const evidence={scope:'synthetic-local-personal-offers',result:'PASS',completedAt:new Date().toISOString(),apiUrl:offersTarget,migrationCount:19,migrationSha256,sqlSha256,packageLockSha256:sha256Lf(await readFile(new URL('package-lock.json',app),'utf8')),
  filesSha256:Object.fromEntries(await Promise.all(boundFiles.map(async n=>[n,sha256Lf(await readFile(new URL(n,app),'utf8'))]))),checks,
  limits:['synthetic local only; not cloud activation, upgrade of a populated installation or operational recovery','delivery buttons exist only behind a flag that is off by default, on the professional nutrition page and the connected student page; the student entry page links to them and warns about a withdrawn plan, but does not say whether a delivery is waiting','going back was exercised by rebuilding the current version with delivery off, never by running an earlier version of the code against this database','conflicts, uncertain offers and uncertain cancellations through the buttons are covered with simulated answers only','expired second factor is covered only by the in-memory rehearsal','organizations, clients and account links were seeded directly in the disposable database, as were the thirty-day session preference, the restored links after revocation (keeping the original link date, unlike a new invitation) and the restored team membership; professional rights, documents and offers used the real API','simultaneous requests: each forced once per tested arrival order (both orders for accept/cancel, accept/edit, revoke/edit, meal/record, daily reference/record and accept against each of the six removals; archiving only before the meal; direct removals in one order); the database deadlock counter did not change; not a load test','the 5 second limit was exercised once for the three student writes, behind a test transaction holding only the organization row; it applies to each lock, not to the whole request, and the professional meal path received it without being exercised','identity of the first 20 sources comes from a local installation marker; only the functions of sources 21 to 28, the two corrected gates and the three wait limits were read back from the database','package-lock.json is recorded for information and is not compared by the tests','not Safari, Firefox or real Android hardware']};
 const text=JSON.stringify(evidence,null,2)+'\n';for(const s of secrets)assert.ok(!text.includes(s));
 await writeFile(new URL('evidence.json',directory),text);await writeFile(new URL('docs/review/personal-offers-evidence.json',app),text);
 console.log('PASS: professional delivery with real local Auth, API and browser. No screenshots, traces or videos.');
}
async function start(){
 const mode=process.argv.slice(2);assert.ok(mode.length===1&&['--prepare','--run'].includes(mode[0]));
 const status=JSON.parse((await readFile(new URL('status.private.json',root),'utf8')).replace(/^\uFEFF/,''));assertOffersRuntime(status,process.env);
 for(const name of ['SECRET_KEY','SERVICE_ROLE_KEY','JWT_SECRET','PUBLISHABLE_KEY','ANON_KEY'])if(status[name])secrets.push(status[name]);
 // Keeps the guarded local WSL instance alive; closing stdin releases it.
 keeper=spawn('wsl.exe',['-d','AURA-Dev','--','sh','-c','cat >/dev/null'],{windowsHide:true,stdio:['pipe','ignore','ignore']});keeper.on('error',()=>{process.exitCode=1;});
 phase='local-container';
 for(const [container,port,host] of [[offersContainer,'5432/tcp','63322'],[offersGateway,'8000/tcp','63321']])assert.deepEqual(JSON.parse(docker(['inspect','--format','{{json .NetworkSettings.Ports}}',container]))[port],[{HostIp:'127.0.0.1',HostPort:host}]);
 await (mode[0]==='--prepare'?prepare():run(status));
}
void start().catch(async e=>{
 const detail=redact(String((e as Error)?.stack||e)+'\n'+String((e as {stderr?:unknown}).stderr||'')),reason=redact(String((e as Error)?.message||'').split('\n')[0].slice(0,300));
 await writeFile(new URL('failure.private.log',root),detail,{mode:0o600}).catch(()=>{});
 console.error('Offer rehearsal stopped at '+phase+' after '+checks.length+' checks: '+reason);process.exitCode=1;
}).finally(()=>{keeper?.stdin?.end();});
