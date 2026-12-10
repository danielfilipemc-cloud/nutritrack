const {test,expect}=require('@playwright/test');
// Real HTTP against the existing local Next production build, not mocked auth/API calls.
test('Local AURA private surfaces return restrictive headers without session or provider details',async({request,baseURL})=>{
 test.skip(process.env.AURA_E2E_LIVE==='1'||baseURL!=='http://127.0.0.1:3187','Local candidate only');
 for(const path of ['/api/health','/','/aluno','/aluno/privacidade','/aluno/privacidade/pedidos','/negocio/privacidade','/negocio/privacidade/conservacao']){
  const r=await request.get(path,{maxRedirects:0,timeout:10000});
  expect(r.status(),path).toBe(200);
  const h=r.headers();
  expect(h['x-content-type-options'],path).toBe('nosniff');
  expect(h['x-frame-options'],path).toBe('DENY');
  expect(h['referrer-policy'],path).toBe('no-referrer');
  expect(h['permissions-policy'],path).toContain('camera=()');
  expect(h['permissions-policy'],path).toContain('microphone=()');
  expect(h['permissions-policy'],path).toContain('geolocation=()');
  expect(h['cache-control'],path).toContain('no-store');
  expect(h['x-powered-by'],path).toBeUndefined();
  if(path==='/api/health')expect(await r.json()).toEqual({status:'ok'});
 }
});
