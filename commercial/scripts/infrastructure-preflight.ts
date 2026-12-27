import {readdir,readFile,lstat} from 'node:fs/promises';
import {resolve,relative} from 'node:path';
export type Finding={code:string;scope:string};
const protectedRefs=['vfplbkfxipfictuwkkoe','ivwrvaycolqlpsjvdaod','maipjryehnllaifxhunf'];
const stagingRef='vgbwmamntjmhzrpvhxzb';
const stagingOrigin='https://'+stagingRef+'.supabase.co';

 // First synthetic B2B slice: no professional native documents/water or deferred modules.
 // This profile is a build guard, not authorization or proof of genuine Auth.
export const b2bRehearsalOrigin='http://127.0.0.1:57321';
export const b2bRehearsalFlags=[
 'NEXT_PUBLIC_AURA_PERSONAL_NUTRITION',
 'NEXT_PUBLIC_AURA_PERSONAL_PLAN',
 'NEXT_PUBLIC_AURA_PRIVATE_DAILY_SESSION',
 'NEXT_PUBLIC_AURA_AUTHENTICATED_OVERVIEW',
 'NEXT_PUBLIC_AURA_CONNECTED_STUDENT',
 'NEXT_PUBLIC_AURA_TODAY',
 'NEXT_PUBLIC_AURA_PROFESSIONAL_TRAINING',
 'NEXT_PUBLIC_AURA_PROFESSIONAL_ASSESSMENT',
 'NEXT_PUBLIC_AURA_STUDENT_SHARING',
] as const;

const jwtPattern=/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
function jwtRole(key:string):string|null{
 if(key.length>8192||!/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key))return null;
 try{const x=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8'));return typeof x?.role==='string'?x.role:null;}catch{return null;}
}
export function privilegedMaterial(value:string):boolean{
 if(/\bsb_secret_[A-Za-z0-9_-]{20,}\b/.test(value)||/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\\n]+[A-Za-z0-9+/=\s\\n]{40,}-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(value))return true;
 for(const m of value.matchAll(jwtPattern))if(jwtRole(m[0])==='service_role'||jwtRole(m[0])==='supabase_admin')return true;
 return false;
}
function allowedOrigin(v:string){
 try{
  const u=new URL(v);
  if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||v!==u.origin)return false;
  return u.protocol==='https:'&&/^[a-z0-9-]+\.supabase\.co$/.test(u.hostname)&&!u.port||
    u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&!!u.port;
 }catch{return false;}
}
export function checkPublicEnvironment(env:Record<string,string|undefined>):Finding[]{
 const issues:Finding[]=[];
 const add=(code:string,scope:string)=>issues.push({code,scope});
 for(const [name,value] of Object.entries(env)){
  if(!name.startsWith('NEXT_PUBLIC_')||!value)continue;
  // Never emit env values, even when malformed.
  if(/(?:SECRET|SERVICE_ROLE|PRIVATE_KEY|ADMIN_KEY|PASSWORD|ACCESS_TOKEN)/i.test(name)||privilegedMaterial(value))add('PUBLIC_PRIVILEGED_MATERIAL','public-environment');
 }
 const url=env.NEXT_PUBLIC_SUPABASE_URL,key=env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
 if(!!url!==!!key)add('INCOMPLETE_PUBLIC_CONFIG','supabase');
 if(url&&!allowedOrigin(url))add('INVALID_SUPABASE_ORIGIN','supabase');
 if(key&&!/^sb_publishable_[A-Za-z0-9_-]{8,256}$/.test(key)&&jwtRole(key)!=='anon')add('NOT_PUBLISHABLE_KEY','supabase');
 const captcha=env.NEXT_PUBLIC_AURA_TURNSTILE,sitekey=env.NEXT_PUBLIC_AURA_TURNSTILE_SITE_KEY;
 if(captcha&&captcha!=='0'&&captcha!=='1')add('INVALID_CAPTCHA_FLAG','auth');
 if(captcha==='1'&&(!url||!key||!sitekey||!/^[A-Za-z0-9_-]{10,100}$/.test(sitekey)))add('CAPTCHA_CONFIG_MISSING','auth');
 const diagnostics=env.NEXT_PUBLIC_AURA_OBSERVABILITY;
 if(diagnostics&&diagnostics!=='0'&&diagnostics!=='1')add('INVALID_DIAGNOSTICS_FLAG','observability');
 const profile=env.AURA_RELEASE_PROFILE;
 if(profile==='pilot'&&diagnostics==='1')add('LOCAL_DIAGNOSTICS_NOT_FOR_PILOT','observability');
 // A dedicated pilot entry exists but the legacy homepage is still unmodified.
 // Plan delivery was only rehearsed locally with synthetic accounts.
 if(profile==='pilot'&&env.NEXT_PUBLIC_AURA_PLAN_OFFERS&&env.NEXT_PUBLIC_AURA_PLAN_OFFERS!=='0')add('PLAN_OFFERS_NOT_APPROVED_FOR_PILOT','release');
 if(env.NEXT_PUBLIC_AURA_PLAN_OFFERS&&env.NEXT_PUBLIC_AURA_PLAN_OFFERS!=='0'){
  if(!profile)add('PLAN_OFFERS_LOCAL_PROFILE_REQUIRED','release');
  // The student side needs all of these: otherwise plans would be delivered to nobody.
  if(['CONNECTED_STUDENT','AUTHENTICATED_OVERVIEW','PERSONAL_NUTRITION','PRIVATE_DAILY_SESSION','TODAY','PERSONAL_PLAN'].some(name=>env['NEXT_PUBLIC_AURA_'+name]!=='1'))add('PLAN_OFFERS_STUDENT_SIDE_INCOMPLETE','release');
 }
 if(profile==='pilot'&&captcha==='1')add('CAPTCHA_PILOT_NOT_APPROVED','auth');
 if(profile&&profile!=='local'&&profile!=='pilot'&&profile!=='b2b-rehearsal')add('UNKNOWN_RELEASE_PROFILE','release');
 if(profile==='b2b-rehearsal'){
  if(url!==b2bRehearsalOrigin||!key)add('B2B_REHEARSAL_TARGET_MISMATCH','release');
  if(env.AURA_LOCAL_AUTH_CONFIRM!=='aura-foundations-local')add('B2B_REHEARSAL_CONFIRMATION_MISSING','release');
  if(env.AURA_E2E_LIVE==='1'||env.AURA_AUDIT_CLOUD_CONFIRM||env.AURA_PILOT_REVIEW_CONFIRM||env.AURA_STAGING_URL&&env.AURA_STAGING_URL!==b2bRehearsalOrigin)add('B2B_REHEARSAL_CLOUD_CONTEXT','release');
  const required=new Set<string>(b2bRehearsalFlags);
  if([...required].some(name=>env[name]!=='1'))add('B2B_REHEARSAL_REQUIRED_FLAGS','release');
  // No accidental feature widening, including private portal, diagnostics, photos,
  // professional native nutrition, legacy commercial and CAPTCHA widget.
  // CAPTCHA enforcement is a separate genuine Auth rehearsal; no cloud settings change.
  if(Object.entries(env).some(([name,value])=>name.startsWith('NEXT_PUBLIC_AURA_')&&!required.has(name)&&value!==undefined&&value!==''&&value!=='0'))add('B2B_REHEARSAL_UNREVIEWED_FLAG','release');
 }
 if(profile==='pilot'){
  if(url!==stagingOrigin)add('PILOT_TARGET_MISMATCH','release');
  if(env.AURA_PILOT_REVIEW_CONFIRM!==stagingRef)add('PILOT_CONFIRMATION_MISSING','release');
  if(env.NEXT_PUBLIC_AURA_PRIVATE_PORTAL==='1')add('PILOT_PRIVATE_PORTAL_MISMATCH','release');
 }
 return issues;
}
export function inspectPublicAsset(body:string,env:Record<string,string|undefined>):Finding[]{
 const issues:Finding[]=[];
 if(privilegedMaterial(body))issues.push({code:'PRIVILEGED_KEY_SHAPE',scope:'public-artifact'});
 const names=['SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SERVICE_KEY','SUPABASE_DB_PASSWORD','TURNSTILE_SECRET_KEY'];
 for(const n of names){const value=env[n];if(value&&value.length>=12&&body.includes(value)){issues.push({code:'KNOWN_SECRET_VALUE',scope:'public-artifact'});break;}}
 if(env.AURA_RELEASE_PROFILE==='pilot'&&protectedRefs.some(ref=>body.includes(ref)))issues.push({code:'PROTECTED_PROJECT_REFERENCE',scope:'public-artifact'});
 return issues;
}
export async function inspectBuild(root:string,env:Record<string,string|undefined>){
 const findings:Finding[]=[];let files=0,bytes=0,stagingSeen=false;
 const paths=[{dir:resolve(root,'.next/static'),required:true,all:true},{dir:resolve(root,'.next/server/app'),required:true,all:false},{dir:resolve(root,'public'),required:false,all:true}];
 const seen=new Set<string>();
 async function walk(dir:string,all:boolean){
  for(const item of await readdir(dir,{withFileTypes:true})){
   const path=resolve(dir,item.name);
   if(item.isSymbolicLink()){findings.push({code:'SYMLINK_IN_ARTIFACT_TREE',scope:'public-artifact'});continue;}
   if(item.isDirectory()){await walk(path,all);continue;}
   if(!item.isFile()||(!all&&!/\.(?:html|rsc|txt|json)$/i.test(path))||!(/\.(?:js|mjs|cjs|html|rsc|json|map|txt|css|svg|webmanifest|xml)$/i.test(path)))continue;
   if(seen.has(path))continue;seen.add(path);
   const info=await lstat(path);if(!info.isFile()||info.size>32*1024*1024||files>=10000||bytes+info.size>256*1024*1024)throw Error('SCAN_BUDGET_EXCEEDED');
   const body=await readFile(path,'utf8');files++;bytes+=info.size;
   if(body.includes(stagingOrigin))stagingSeen=true;
   // Paths are not emitted: a malicious filename can itself contain a secret.
   findings.push(...inspectPublicAsset(body,env));
  }
 }
 for(const p of paths){
  let s;try{s=await lstat(p.dir);}catch(e){if(!p.required&&(e as NodeJS.ErrnoException).code==='ENOENT')continue;throw Error('BUILD_ARTIFACTS_MISSING');}
  if(!s.isDirectory()||s.isSymbolicLink()||relative(resolve(root),p.dir).startsWith('..'))throw Error('INVALID_ARTIFACT_DIRECTORY');
  await walk(p.dir,p.all);
 }
 if(!files)throw Error('NO_PUBLIC_ARTIFACTS');
 if(env.AURA_RELEASE_PROFILE==='pilot'&&!stagingSeen)findings.push({code:'STAGING_REFERENCE_NOT_FOUND',scope:'public-artifact'});
 return {files,bytes,findings};
}
