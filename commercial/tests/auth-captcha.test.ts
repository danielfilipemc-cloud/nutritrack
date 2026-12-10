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
