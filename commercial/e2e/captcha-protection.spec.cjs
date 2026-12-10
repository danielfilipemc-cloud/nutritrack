const {test,expect}=require('@playwright/test');
const enabled=process.env.NEXT_PUBLIC_AURA_TURNSTILE==='1';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
async function stub(page){
 let serial=0;
 const calls=[];
 await page.route(url=>url.origin==='https://challenges.cloudflare.com',r=>{
  if(new URL(r.request().url()).pathname!=='/turnstile/v0/api.js')return r.abort();
  return r.fulfill({contentType:'application/javascript',body:`(()=>{let n=0,widgets=new Map();window.turnstile={render(el,o){const id=String(++n);widgets.set(id,el);const b=document.createElement('button');b.type='button';b.textContent='Resolver desafio fictício';b.dataset.fixtureToken='fixture-token-'+id;b.onclick=()=>o.callback('fixture-token-'+id);el.append(b);const e=document.createElement('button');e.type='button';e.textContent='Expirar desafio fictício';e.onclick=()=>o['expired-callback']();el.append(e);return id;},remove(id){widgets.get(id)?.replaceChildren();widgets.delete(id);}};})();`});
 });
 await page.route(url=>url.origin==='https://aura-test.supabase.co',r=>{
  if(r.request().method()==='OPTIONS')return reply(r,{});
  const path=new URL(r.request().url()).pathname;
  if(r.request().method()==='POST'&&['/auth/v1/token','/auth/v1/signup','/auth/v1/recover'].includes(path)){
   calls.push({path,body:r.request().postDataJSON()});serial++;
   return path==='/auth/v1/recover'?reply(r,{}):reply(r,{code:'invalid_credentials',message:'fixture rejection'},400);
  }
  return reply(r,{},401);
 });
 return {calls,count:()=>serial};
}
const solve=async page=>{const b=page.getByRole('button',{name:'Resolver desafio fictício'});const token=await b.getAttribute('data-fixture-token');expect(token).toMatch(/^fixture-token-\d+$/);await b.click();return token;};
test('Protected login is disabled by default',async({page})=>{
 test.skip(enabled,'Default-off build only');await page.goto('/entrar');await expect(page.getByRole('heading',{name:'Entrada protegida indisponível'})).toBeVisible();
});
test('Protected login cannot submit before challenge, consumes each token once and resets on expiry',async({page})=>{
 test.skip(!enabled,'Explicit CAPTCHA fixture build only');const f=await stub(page);await page.setViewportSize({width:320,height:900});await page.goto('/entrar');
 await page.getByLabel('Email',{exact:true}).fill('fixture@example.invalid');await page.getByLabel('Palavra-passe',{exact:true}).fill('synthetic-password');
 const submit=page.getByRole('button',{name:'Entrar com verificação'});
 await expect(submit).toBeDisabled();await page.locator('form').evaluate(form=>form.requestSubmit());expect(f.count()).toBe(0);
 await solve(page);await expect(submit).toBeEnabled();await page.getByRole('button',{name:'Expirar desafio fictício'}).click();await expect(submit).toBeDisabled();
 await page.getByRole('button',{name:'Repetir verificação'}).click();const first=await solve(page);await submit.click();
 await expect(page.getByText('Credenciais inválidas ou acesso indisponível.',{exact:false})).toBeVisible();expect(f.count()).toBe(1);
 expect(f.calls[0].body.gotrue_meta_security.captcha_token).toBe(first);
 await expect(submit).toBeDisabled();await page.getByLabel('Palavra-passe',{exact:true}).fill('synthetic-password');
 const second=await solve(page);await submit.click();await expect.poll(()=>f.count()).toBe(2);
 expect(f.calls[1].body.gotrue_meta_security.captcha_token).toBe(second);expect(second).not.toBe(first);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
});
test('Recovery sends challenge to Supabase without an automatic retry',async({page})=>{
 test.skip(!enabled,'Explicit CAPTCHA fixture build only');const f=await stub(page);await page.goto('/recuperar');
 await page.getByLabel('Email',{exact:true}).fill('fixture@example.invalid');const submit=page.getByRole('button',{name:'Pedir ligação de recuperação'});
 await expect(submit).toBeDisabled();await solve(page);await submit.click();await expect.poll(()=>f.count()).toBe(1);
 expect(f.calls[0].path).toBe('/auth/v1/recover');expect(f.calls[0].body.gotrue_meta_security.captcha_token).toBe('fixture-token-1');await expect(page.getByRole('button',{name:'Aguarda antes de repetir'})).toBeDisabled();
});
test('Invite mode change invalidates challenge; signup passes fresh challenge',async({page})=>{
 test.skip(!enabled,'Explicit CAPTCHA fixture build only');const f=await stub(page);await page.goto('/convite?aluno=1');
 await page.getByLabel('Email',{exact:true}).fill('fixture@example.invalid');await page.getByLabel('Palavra-passe',{exact:true}).fill('synthetic-password');
 await solve(page);await expect(page.getByRole('button',{name:'Iniciar sessão',exact:true})).toBeEnabled();
 await page.getByRole('button',{name:'Criar conta',exact:true}).click();
 const submit=page.getByRole('button',{name:'Criar conta e confirmar email'});await expect(submit).toBeDisabled();await solve(page);await submit.click();
 await expect.poll(()=>f.count()).toBe(1);expect(f.calls[0].path).toBe('/auth/v1/signup');expect(f.calls[0].body.gotrue_meta_security.captcha_token).toBe('fixture-token-2');
});
