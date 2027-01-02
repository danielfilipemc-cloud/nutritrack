const {test,expect}=require('@playwright/test');
const {fixture,A,U}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_OBSERVABILITY==='1';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
test('Local diagnostics are disabled in normal build',async({page})=>{
 test.skip(enabled,'Default-off build only');await page.goto('/');await expect(page.getByRole('complementary',{name:'Diagnóstico local'})).toHaveCount(0);
});
test('Local diagnostics aggregate completed calls and provider errors without showing payloads; offline warning does not retry',async({page,context})=>{
 test.skip(!enabled,'Explicit diagnostic fixture build only');await fixture(page);let calls=0,deny=false;
 await page.route('**/rpc/aura_privacy_consent_history_v1',r=>{calls++;return deny?reply(r,{code:'42501',message:'PRIVATE_FIXTURE_SECRET'},403):reply(r,{userId:U,historicalOnly:true,items:[],nextCursor:null});});
 await page.goto('/aluno/privacidade');
 const d=page.getByRole('complementary',{name:'Diagnóstico local'}),p=page.getByRole('region',{name:'Histórico de consentimentos'});
 await expect(p).toBeVisible();await d.locator('summary').click();await d.getByRole('button',{name:'Reiniciar medição'}).click();
 const value=label=>d.locator('dl div').filter({has:page.getByText(label,{exact:true})}).locator('dd');
 await p.getByRole('button',{name:'Consultar declarações'}).click();
 await expect(p.getByText('Sem declarações nesta página.')).toBeVisible();await expect.poll(async()=>Number(await value('Resolvidas sem erro do fornecedor').textContent())).toBeGreaterThan(0);
 deny=true;await p.getByRole('button',{name:'Consultar declarações'}).click();await expect(p.getByRole('alert')).toBeVisible();
 await expect.poll(async()=>Number(await value('Erros devolvidos pelo fornecedor').textContent())).toBeGreaterThan(0);
 await expect(d.getByText('PRIVATE_FIXTURE_SECRET',{exact:false})).toHaveCount(0);
 await expect(d.getByText(U,{exact:false})).toHaveCount(0);await expect(d.getByText(A,{exact:false})).toHaveCount(0);
 await context.setOffline(true);await expect(d.getByText('O navegador indica falta de ligação.',{exact:false})).toBeVisible();expect(calls).toBe(2);
 await context.setOffline(false);await expect(d.getByText('O navegador indica ligação;', {exact:false})).toBeVisible();
 await d.getByRole('button',{name:'Reiniciar medição'}).click();await expect(d.locator('summary')).toContainText('0 operações');
});

test('Public demo stays disconnected even in the diagnostics-enabled build and with a synthetic session',async({page})=>{
 test.skip(!enabled,'Explicit diagnostic fixture build only');
 const requests=[];
 await page.route('**/*',r=>{if(new URL(r.request().url()).origin==='http://127.0.0.1:3187')return r.continue();requests.push(new URL(r.request().url()).origin);return r.abort();});
 await page.addInitScript(()=>{localStorage.setItem('sb-aura-test-auth-token',JSON.stringify({access_token:'synthetic-session-only',refresh_token:'synthetic-refresh-only',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'00000000-0000-0000-0000-000000000001'}}));});
 await page.goto('/demo/experiencia');
 await expect(page.getByRole('complementary',{name:'Diagnóstico local'})).toHaveCount(0);
 await expect(page.locator('main')).toBeVisible();
 expect(requests).toEqual([]);
 const persisted=await page.evaluate(()=>localStorage.getItem('sb-aura-test-auth-token'));
 expect(JSON.parse(persisted).access_token).toBe('synthetic-session-only');
});
