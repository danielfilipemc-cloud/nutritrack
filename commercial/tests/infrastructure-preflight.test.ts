import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkPublicEnvironment,inspectPublicAsset,inspectBuild,privilegedMaterial,b2bRehearsalOrigin,b2bRehearsalFlags} from '../scripts/infrastructure-preflight';
const staging='vgbwmamntjmhzrpvhxzb',url='https://'+staging+'.supabase.co';
const publicKey='sb_publishable_fixture_only';
const encoded=(x:unknown)=>Buffer.from(JSON.stringify(x)).toString('base64url');
const jwt=(role:string)=>encoded({alg:'HS256',typ:'JWT'})+'.'+encoded({role})+'.synthetic_signature';
const config={NEXT_PUBLIC_SUPABASE_URL:url,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:publicKey};
const pilot={...config,AURA_RELEASE_PROFILE:'pilot',AURA_PILOT_REVIEW_CONFIRM:staging};
test('Prebuild rejects privileged keys, incomplete config, insecure origins and cross-target pilot configuration',()=>{
 assert.deepEqual(checkPublicEnvironment({}),[]);assert.deepEqual(checkPublicEnvironment(config),[]);assert.deepEqual(checkPublicEnvironment(pilot),[]);
 assert.deepEqual(checkPublicEnvironment({...config,NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54321',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:jwt('anon')}),[]);
 for(const env of [{NEXT_PUBLIC_SUPABASE_URL:url},{NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:publicKey},{...config,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:jwt('service_role')},{...config,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_secret_'+'a'.repeat(32)},{...config,NEXT_PUBLIC_SUPABASE_URL:'http://example.invalid'},{...config,NEXT_PUBLIC_SUPABASE_URL:'https://staging.supabase.co@evil.invalid'},{...config,NEXT_PUBLIC_SUPABASE_URL:url+'/rest/v1'},{...config,NEXT_PUBLIC_SUPABASE_URL:url+'?token=private'},{...config,NEXT_PUBLIC_ADMIN_KEY:'synthetic'},{...pilot,AURA_PILOT_REVIEW_CONFIRM:''},{...pilot,NEXT_PUBLIC_SUPABASE_URL:'https://vfplbkfxipfictuwkkoe.supabase.co'},{...pilot,NEXT_PUBLIC_AURA_PRIVATE_PORTAL:'1'}])assert.ok(checkPublicEnvironment(env).length>0);
});
test('Public artifact scanner differentiates key-shaped secrets from vendor literals and redacts output',()=>{
 const secret='sb_secret_'+'a'.repeat(32),adminJwt=jwt('service_role');
 assert.equal(privilegedMaterial('const prefix="sb_secret_"'),false);assert.equal(privilegedMaterial(jwt('anon')),false);
 assert.equal(privilegedMaterial(adminJwt),true);assert.equal(privilegedMaterial(secret),true);
 assert.equal(privilegedMaterial('-----BEGIN PRIVATE KEY-----'),false);assert.equal(privilegedMaterial('-----BEGIN PRIVATE KEY-----\n'+'a'.repeat(64)+'\n-----END PRIVATE KEY-----'),true);
 assert.deepEqual(inspectPublicAsset(publicKey,pilot),[]);
 assert.ok(inspectPublicAsset('vfplbkfxipfictuwkkoe',pilot).some(x=>x.code==='PROTECTED_PROJECT_REFERENCE'));
 const findings=inspectPublicAsset(secret+' '+adminJwt,{SUPABASE_SECRET_KEY:secret});
 assert.ok(findings.some(x=>x.code==='KNOWN_SECRET_VALUE'));assert.ok(findings.some(x=>x.code==='PRIVILEGED_KEY_SHAPE'));assert.ok(!JSON.stringify(findings).includes(secret));assert.ok(!JSON.stringify(findings).includes(adminJwt));
});
test('Bounded build inspection scans public chunks, HTML and RSC, not server implementation',async()=>{
 const root=await mkdtemp(join(tmpdir(),'aura-public-scan-'));
 try{
  await mkdir(join(root,'.next/static/chunks'),{recursive:true});await mkdir(join(root,'.next/server/app'),{recursive:true});await mkdir(join(root,'public'),{recursive:true});
  await writeFile(join(root,'.next/static/chunks/main.js'),'const origin='+JSON.stringify(url));
  await writeFile(join(root,'.next/server/app/page.html'),'<html>AURA</html>');
  await writeFile(join(root,'.next/server/app/page.js'),'const serverOnly='+JSON.stringify('sb_secret_'+'b'.repeat(32)));
  assert.equal((await inspectBuild(root,pilot)).files,2);assert.deepEqual((await inspectBuild(root,pilot)).findings,[]);
  await writeFile(join(root,'.next/server/app/page.rsc'),jwt('service_role'));await writeFile(join(root,'public/leak.txt'),'sb_secret_'+'c'.repeat(32));
  const result=await inspectBuild(root,pilot);assert.equal(result.files,4);assert.equal(result.findings.filter(x=>x.code==='PRIVILEGED_KEY_SHAPE').length,2);
  await rm(join(root,'.next/static/chunks/main.js'));assert.ok((await inspectBuild(root,pilot)).findings.some(x=>x.code==='STAGING_REFERENCE_NOT_FOUND'));
  await rm(join(root,'.next/static'),{recursive:true});await assert.rejects(inspectBuild(root,pilot),/BUILD_ARTIFACTS_MISSING/);
 }finally{await rm(root,{recursive:true,force:true});}
});


test('B2B rehearsal build is explicitly local and rejects missing or out-of-scope capabilities',()=>{
 const env:Record<string,string|undefined>={
  NEXT_PUBLIC_SUPABASE_URL:b2bRehearsalOrigin,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:publicKey,
  AURA_RELEASE_PROFILE:'b2b-rehearsal',
  AURA_LOCAL_AUTH_CONFIRM:'aura-foundations-local',
  ...Object.fromEntries(b2bRehearsalFlags.map(name=>[name,'1']))
 };
 assert.deepEqual(checkPublicEnvironment(env),[]);
 for(const flag of b2bRehearsalFlags)assert.ok(checkPublicEnvironment({...env,[flag]:'0'}).some(x=>x.code==='B2B_REHEARSAL_REQUIRED_FLAGS'));
 for(const flag of ['NEXT_PUBLIC_AURA_PRIVATE_PORTAL','NEXT_PUBLIC_AURA_NATIVE_NUTRITION','NEXT_PUBLIC_AURA_PLAN_OFFERS','NEXT_PUBLIC_AURA_PROGRESS','NEXT_PUBLIC_AURA_CONNECT','NEXT_PUBLIC_AURA_CHECKIN','NEXT_PUBLIC_AURA_SHOPPING','NEXT_PUBLIC_AURA_BUSINESS_MANAGEMENT','NEXT_PUBLIC_AURA_PROFESSIONAL_360','NEXT_PUBLIC_AURA_OBSERVABILITY','NEXT_PUBLIC_AURA_TURNSTILE','NEXT_PUBLIC_AURA_FUTURE_UNKNOWN']){
  assert.ok(checkPublicEnvironment({...env,[flag]:'1'}).some(x=>x.code==='B2B_REHEARSAL_UNREVIEWED_FLAG'),flag);
  assert.deepEqual(checkPublicEnvironment({...env,[flag]:'0'}),[]);
 }
 for(const target of [url,'http://127.0.0.1:54321','http://localhost:57321','http://127.0.0.1:57321/rest/v1']){
  assert.ok(checkPublicEnvironment({...env,NEXT_PUBLIC_SUPABASE_URL:target}).some(x=>x.code==='B2B_REHEARSAL_TARGET_MISMATCH'));
 }
 assert.ok(checkPublicEnvironment({...env,AURA_LOCAL_AUTH_CONFIRM:undefined}).some(x=>x.code==='B2B_REHEARSAL_CONFIRMATION_MISSING'));
 for(const patch of [{AURA_E2E_LIVE:'1'},{AURA_AUDIT_CLOUD_CONFIRM:'yes'},{AURA_PILOT_REVIEW_CONFIRM:staging},{AURA_STAGING_URL:url}]){
  assert.ok(checkPublicEnvironment({...env,...patch}).some(x=>x.code==='B2B_REHEARSAL_CLOUD_CONTEXT'));
 }
 assert.ok(checkPublicEnvironment({...env,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:jwt('service_role')}).length);
 assert.deepEqual(checkPublicEnvironment(pilot),[]);
});
