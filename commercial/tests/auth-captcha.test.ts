import test from 'node:test';
import assert from 'node:assert/strict';
import {createCaptchaTicket,captchaTokenLifetime,validCaptchaSiteKey} from '../lib/auth-captcha';
import {checkPublicEnvironment} from '../scripts/infrastructure-preflight';
test('Captcha ticket is consumed once, cleared on expiry, rejects malformed or oversized tokens',()=>{
 let now=1000;const t=createCaptchaTicket(()=>now);
 assert.equal(t.ready(),false);assert.equal(t.take(),null);
 assert.ok(t.accept('synthetic-token'));assert.equal(t.ready(),true);assert.equal(t.take(),'synthetic-token');assert.equal(t.take(),null);
 assert.ok(t.accept('new-token'));now+=captchaTokenLifetime;assert.equal(t.ready(),false);assert.equal(t.take(),null);
 assert.ok(t.accept('new-token'));t.clear();assert.equal(t.take(),null);
 for(const x of [null,'','with space','a'.repeat(2049),42])assert.equal(t.accept(x),false);
 assert.ok(t.accept('new-token'));now--;assert.equal(t.take(),null);
});
test('Captcha opt-in requires public sitekey and Supabase config; pilot remains blocked',()=>{
 const url='https://vgbwmamntjmhzrpvhxzb.supabase.co',key='sb_publishable_fixture_only';
 const env={NEXT_PUBLIC_SUPABASE_URL:url,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:key,NEXT_PUBLIC_AURA_TURNSTILE:'1',NEXT_PUBLIC_AURA_TURNSTILE_SITE_KEY:'fixture_sitekey_123'};
 assert.equal(validCaptchaSiteKey(env.NEXT_PUBLIC_AURA_TURNSTILE_SITE_KEY),true);assert.deepEqual(checkPublicEnvironment(env),[]);
 assert.ok(checkPublicEnvironment({...env,NEXT_PUBLIC_AURA_TURNSTILE_SITE_KEY:''}).some(x=>x.code==='CAPTCHA_CONFIG_MISSING'));
 assert.ok(checkPublicEnvironment({...env,AURA_RELEASE_PROFILE:'pilot',AURA_PILOT_REVIEW_CONFIRM:'vgbwmamntjmhzrpvhxzb'}).some(x=>x.code==='CAPTCHA_PILOT_NOT_APPROVED'));
 assert.ok(checkPublicEnvironment({...env,NEXT_PUBLIC_AURA_TURNSTILE_SECRET:'private'}).some(x=>x.code==='PUBLIC_PRIVILEGED_MATERIAL'));
});

test('Local enforcement probe rejects non-loopback or unconfirmed destinations and reports only negative enforcement',async()=>{
 const {localCaptchaProbeTarget,probeCaptchaEnforcement}=await import('../scripts/captcha-enforcement-probe');
 const origin='http://127.0.0.1:57321',key='sb_publishable_fixture_only';
 assert.equal(localCaptchaProbeTarget(origin,origin),origin);
 for(const x of ['https://staging.supabase.co','http://127.0.0.1','http://localhost:57321','http://127.0.0.1:57321/path','http://127.0.0.1:57321?token=1','http://127.0.0.1:57321@evil.invalid'])assert.throws(()=>localCaptchaProbeTarget(x,x));
 assert.throws(()=>localCaptchaProbeTarget(origin,undefined));
 const calls:{url:string;body:any}[]=[];
 const fake:typeof fetch=async (url,options)=>{
  assert.equal(String(url),origin+'/auth/v1/token?grant_type=password');assert.equal(options?.redirect,'error');
  calls.push({url:String(url),body:JSON.parse(String(options?.body))});
  return Response.json({code:'captcha_failed',message:'synthetic denial'},{status:400});
 };
 const r=await probeCaptchaEnforcement(origin,key,fake);assert.equal(r.passed,true);assert.equal(calls.length,2);
 assert.equal(calls[0].body.gotrue_meta_security,undefined);assert.equal(calls[1].body.gotrue_meta_security.captcha_token,'aura-intentionally-invalid-synthetic-token');
 assert.ok(calls.every(c=>c.body.email.endsWith('@example.invalid')));
 assert.equal((await probeCaptchaEnforcement(origin,key,async()=>Response.json({code:'invalid_credentials'},{status:400}))).passed,false);
 await assert.rejects(probeCaptchaEnforcement(origin,'sb_secret_'+ 'a'.repeat(32),fake));
 await assert.rejects(probeCaptchaEnforcement('https://staging.supabase.co',key,fake));
 assert.ok(!JSON.stringify(r).includes(key));assert.ok(!JSON.stringify(r).includes(calls[0].body.email));
});
