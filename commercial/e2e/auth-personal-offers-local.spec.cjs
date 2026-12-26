const {test,expect}=require('@playwright/test');const fs=require('node:fs');const path=require('node:path');const {createHmac,randomUUID}=require('node:crypto');
test.use({trace:'off',screenshot:'off',video:'off'});
const api='http://127.0.0.1:63321';
function totp(secret){const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',bits=[...secret.replace(/=+$/,'')].map(c=>alphabet.indexOf(c).toString(2).padStart(5,'0')).join(''),bytes=[];for(let i=0;i+8<=bits.length;i+=8)bytes.push(parseInt(bits.slice(i,i+8),2));const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const d=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(),offset=d[d.length-1]&15;return String((d.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');}
// Offer buttons are not mounted in the app. Decisions use the API with the page's own real session; only the existing plan page is under test.
test('student page shows nothing before consent, the complete accepted plan, then the withdrawn state',async({browser,baseURL})=>{
 expect(baseURL).toBe('http://127.0.0.1:3187');
 const file=path.resolve(process.env.AURA_OFFERS_BROWSER_FILE||''),root=path.resolve(__dirname,'../.aura-integration/local-runtime/offers');expect(file.startsWith(root+path.sep)).toBe(true);
 const fixture=JSON.parse(fs.readFileSync(file,'utf8'));expect(fixture.scope).toBe('synthetic-personal-offers-browser');
 const {account}=fixture;expect(account.email.startsWith('synthetic-offers-')&&account.email.endsWith('@example.invalid')).toBe(true);
 const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});
 try{
  await context.route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  const page=await context.newPage();await page.goto('/');await page.getByLabel('Email',{exact:true}).fill(account.email);
  try{await page.getByLabel('Palavra-passe',{exact:true}).fill(account.password);}catch{throw Error('Synthetic credential entry failed; omitted');}
  await page.getByRole('button',{name:'Entrar na plataforma',exact:true}).click();await expect(page).toHaveURL(/\/aluno$/);await page.goto('/seguranca');
  for(let attempt=0;attempt<2;attempt++){
   try{await page.getByLabel('Código da aplicação autenticadora',{exact:true}).fill(totp(account.secret));}catch{throw Error('Synthetic TOTP entry failed; omitted');}
   await page.getByRole('button',{name:'Confirmar segundo fator',exact:true}).click();
   try{await expect(page.getByText('Nível desta sessão: segundo fator confirmado.',{exact:true})).toBeVisible({timeout:3000});break;}
   catch{if(attempt)throw Error('Synthetic MFA verification failed');await new Promise(r=>setTimeout(r,30000-Date.now()%30000+150));}
  }
  await page.getByRole('link',{name:'Voltar ao meu plano',exact:true}).click();
  const plan=page.getByRole('region',{name:'O meu plano alimentar'}),refresh=()=>plan.getByRole('button',{name:'Atualizar plano',exact:true}).click();
  const rpc=async(name,args)=>{
   const result=await page.evaluate(async({url,key,args})=>{
    const entry=Object.keys(localStorage).find(k=>/^sb-.*-auth-token$/.test(k));if(!entry)return {status:0};
    const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json',apikey:key,authorization:'Bearer '+JSON.parse(localStorage.getItem(entry)).access_token},body:JSON.stringify(args)});
    return {status:r.status,data:r.ok?await r.json():null};
   },{url:api+'/rest/v1/rpc/'+name,key:fixture.publishableKey,args:{p_org:fixture.org,p_client:account.clientId,p_actor:account.id,...args}});
   expect(result.status,name).toBe(200);return result.data;
  };
  // An offer alone changes nothing in the student's plan.
  await expect(plan).toContainText('Ainda não tens um plano disponibilizado neste acompanhamento.');await expect(plan.getByRole('heading',{name:fixture.expected.title,exact:true})).toHaveCount(0);
  const offer=await rpc('aura_nutrition_offer_read_v1',{});expect(offer.offerId).toBe(fixture.offerId);
  const decide=(operation,expected)=>rpc('aura_nutrition_offer_decide_v1',{p_offer:offer.offerId,p_request:randomUUID(),p_operation:operation,p_expected:expected,p_source_hash:offer.sourceHash});
  expect((await decide('accept',0)).personalRevision).toBe(1);await refresh();
  await expect(plan.getByRole('heading',{name:fixture.expected.title,exact:true})).toBeVisible();await expect(plan).toContainText('Plano profissional aceite — revisão 2 · versão 1');
  const dish=fixture.expected.meals[1].primary,meal=plan.locator('article.aura-personal-plan-meal').filter({has:page.getByRole('heading',{name:dish.snapshot.title,exact:true})});await expect(meal).toHaveCount(1);
  await expect(meal.getByText(dish.snapshot.notes,{exact:true})).toBeVisible();await expect(meal.getByText('Receita congelada · versão '+dish.revision,{exact:true})).toBeVisible();
  await expect(meal.getByRole('listitem')).toHaveCount(dish.snapshot.items.length);
  for(const [i,item] of dish.snapshot.items.entries())await expect(meal.getByRole('listitem').nth(i)).toHaveText(new RegExp('^'+item.label+'\\s*'+item.quantity.amount+'\\s*g$'));
  const manual=fixture.expected.meals[0],first=plan.locator('article.aura-personal-plan-meal').filter({has:page.getByRole('heading',{name:manual.label,exact:true})});
  await expect(first.getByRole('listitem')).toHaveCount(1);await expect(first.getByRole('listitem')).toHaveText(new RegExp('^'+manual.primary.items[0].label+'\\s*'+manual.primary.items[0].quantity.amount+'\\s*g$'));
  const option=manual.alternatives[0];await first.getByRole('combobox').selectOption({label:option.label});await expect(first.getByRole('heading',{name:option.dish.snapshot.title,exact:true})).toBeVisible();await expect(first.getByText(option.dish.snapshot.notes,{exact:true})).toBeVisible();
  for(const [i,item] of option.dish.snapshot.items.entries())await expect(first.getByRole('listitem').nth(i)).toHaveText(new RegExp('^'+item.label+'\\s*'+item.quantity.amount+'\\s*g$'));
  expect((await decide('withdraw',1)).personalRevision).toBe(2);await refresh();
  await expect(plan).toContainText('Este plano foi retirado. As versões anteriores são preservadas');await expect(plan.locator('article.aura-personal-plan-meal')).toHaveCount(0);
  const wait=page.waitForEvent('download');await plan.getByRole('button',{name:'Exportar plano e versões'}).click();const saved=JSON.parse(fs.readFileSync(await(await wait).path(),'utf8'));
  expect(saved.complete).toBe(true);expect(saved.count).toBe(2);expect(saved.versions[0].body).toEqual(fixture.expected);expect(saved.versions[1].status).toBe('withdrawn');
 }finally{await context.close();}
});
