import test from 'node:test';
import assert from 'node:assert/strict';
import {localLivenessOrigin,checkLocalLiveness} from '../scripts/local-liveness';
import {checkPublicEnvironment} from '../scripts/infrastructure-preflight';
const origin='http://127.0.0.1:3187';
test('Local liveness cannot target cloud, redirects or unconfirmed origin and does not expose response details',async()=>{
 assert.equal(localLivenessOrigin(origin,origin),origin);assert.throws(()=>localLivenessOrigin(origin,undefined));
 for(const x of ['https://aura-test.supabase.co','http://localhost:3187','http://127.0.0.1','http://127.0.0.1:3187/path','http://127.0.0.1:3187?token=1'])assert.throws(()=>localLivenessOrigin(x,x));
 const fake:typeof fetch=async(url,options)=>{assert.equal(String(url),origin+'/api/health');assert.equal(options?.redirect,'error');assert.equal(options?.method,'GET');return Response.json({status:'ok'},{headers:{'cache-control':'no-store'}});};
 const result=await checkLocalLiveness(origin,fake);assert.equal(result.passed,true);assert.equal(result.reason,'liveness-only');
 await assert.rejects(checkLocalLiveness('https://aura-test.supabase.co',fake));
 const bad=await checkLocalLiveness(origin,async()=>Response.json({status:'ok',extra:'PRIVATE_FIXTURE_SECRET'},{headers:{'cache-control':'no-store'}}));assert.equal(bad.passed,false);assert.ok(!JSON.stringify(bad).includes('PRIVATE_FIXTURE_SECRET'));
 assert.equal((await checkLocalLiveness(origin,async()=>Response.json({status:'ok'}))).passed,false);
 assert.equal((await checkLocalLiveness(origin,async()=>new Response('x'.repeat(1025),{status:200}))).reason,'unexpected-body');
 assert.equal((await checkLocalLiveness(origin,async()=>{throw Error('PRIVATE_FIXTURE_SECRET');})).reason,'unavailable');
});
test('Local observability flag defaults off and cannot be enabled in explicit pilot profile',()=>{
 assert.deepEqual(checkPublicEnvironment({}),[]);
 assert.ok(checkPublicEnvironment({NEXT_PUBLIC_AURA_OBSERVABILITY:'enabled'}).some(x=>x.code==='INVALID_DIAGNOSTICS_FLAG'));
 assert.ok(checkPublicEnvironment({AURA_RELEASE_PROFILE:'pilot',NEXT_PUBLIC_AURA_OBSERVABILITY:'1'}).some(x=>x.code==='LOCAL_DIAGNOSTICS_NOT_FOR_PILOT'));
});
