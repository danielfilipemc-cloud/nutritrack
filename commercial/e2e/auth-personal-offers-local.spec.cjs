const {test,expect}=require('@playwright/test');const fs=require('node:fs');const path=require('node:path');const {createHmac,randomUUID}=require('node:crypto');
test.use({trace:'off',screenshot:'off',video:'off'});
const api='http://127.0.0.1:63321',on=process.env.NEXT_PUBLIC_AURA_PLAN_OFFERS==='1';
function totp(secret){const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',bits=[...secret.replace(/=+$/,'')].map(c=>alphabet.indexOf(c).toString(2).padStart(5,'0')).join(''),bytes=[];for(let i=0;i+8<=bits.length;i+=8)bytes.push(parseInt(bits.slice(i,i+8),2));const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const d=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(),offset=d[d.length-1]&15;return String((d.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');}
function load(baseURL){
 expect(baseURL).toBe('http://127.0.0.1:3187');
 const file=path.resolve(process.env.AURA_OFFERS_BROWSER_FILE||''),root=path.resolve(__dirname,'../.aura-integration/local-runtime/offers');expect(file.startsWith(root+path.sep)).toBe(true);
 const fixture=JSON.parse(fs.readFileSync(file,'utf8'));expect(fixture.scope).toBe('synthetic-personal-offers-browser');
 for(const x of [fixture.account,fixture.coach])expect(x.email.startsWith('synthetic-offers-')&&x.email.endsWith('@example.invalid')).toBe(true);
 return fixture;
}
/** Real password login and second factor through the app's own pages. */
async function signIn(context,baseURL,account){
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
 return page;
}
// The simple student page has no delivery buttons: decisions here use the API with the page's own real session.
test('student page shows nothing before consent, the complete accepted plan, then the withdrawn state',async({browser,baseURL})=>{
 test.skip(!on,'Delivery on only');
 const fixture=load(baseURL),{account}=fixture,context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});
 try{
  const page=await signIn(context,baseURL,account);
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
// Runs after the journey above with the same account: the personal plan is at version 2, withdrawn.
test('professional and student use the delivery buttons; a lost answer is recovered by its receipt; revocation clears the page',async({browser,baseURL})=>{
 test.skip(!on,'Delivery on only');
 const fixture=load(baseURL),{account,coach}=fixture,title=fixture.expected.title,staffContext=await browser.newContext({viewport:{width:1440,height:1000}}),studentContext=await browser.newContext({viewport:{width:390,height:844}});
 try{
  const [staff,student]=await Promise.all([signIn(staffContext,baseURL,coach),signIn(studentContext,baseURL,account)]);
  await staff.goto('/alunos/'+account.clientId+'?org='+fixture.org+'&section=nutrition');await staff.getByRole('button',{name:'Receitas e planos',exact:true}).click();
  const documents=staff.getByRole('region',{name:'Documentos nutricionais'}),panel=staff.getByRole('region',{name:'Entrega de plano nutricional'}),deliveries=panel.getByRole('article');
  await documents.getByRole('button',{name:'Planos',exact:true}).click();await documents.getByRole('button',{name:'Escolher para disponibilizar',exact:true}).click();await expect(panel).toContainText('Synthetic pupil B');await expect(deliveries).toHaveCount(1);
  const offer=async count=>{await panel.getByRole('checkbox',{name:/Confirmei o aluno associado/}).check();await panel.getByRole('button',{name:'Disponibilizar versão',exact:true}).click();await expect(panel).toContainText('Versão disponibilizada.');await expect(deliveries).toHaveCount(count);};
  await offer(2);const listed=await deliveries.allInnerTexts();
  await student.goto('/aluno');await student.getByRole('link',{name:'Ver planos enviados pelo profissional',exact:true}).click();await expect(student).toHaveURL(/\/aluno\/acompanhamento\/conectado(#plano-alimentar)?$/);await expect(student.getByRole('navigation',{name:'Módulos do acompanhamento'}).getByRole('button',{name:'Plano alimentar',exact:true})).toHaveAttribute('aria-pressed','true');
  const offers=student.getByRole('region',{name:'Planos disponibilizados'}),plan=student.getByRole('region',{name:'O meu plano alimentar'}),reload=()=>offers.getByRole('button',{name:'Atualizar entregas',exact:true}).click();
  await expect(offers.getByRole('heading',{name:title,exact:true}).first()).toBeVisible();await expect(offers).toContainText(fixture.expected.meals[1].primary.snapshot.notes);await expect(plan).toContainText('Este plano foi retirado.');
  // The server records the acceptance but its answer never reaches the page.
  const endpoint=api+'/rest/v1/rpc/aura_nutrition_offer_decide_v1';let sent=0;await student.route(endpoint,async r=>{if(r.request().method()!=='POST')return r.continue();sent++;const answer=await r.fetch();expect(answer.status()).toBe(200);await r.abort('failed');});
  await offers.getByRole('checkbox',{name:/aceito criar uma nova versão/}).check();await offers.getByRole('button',{name:'Aceitar plano',exact:true}).click();await expect(offers.getByRole('alert').first()).toContainText('Resultado por confirmar.');
  await offers.getByRole('button',{name:'Consultar recibo',exact:true}).click();await expect(offers).toContainText('Plano aceite. É agora a versão 3 do teu plano pessoal.');expect(sent).toBe(1);await student.unroute(endpoint);
  await expect(plan.getByRole('heading',{name:title,exact:true})).toBeVisible();await expect(plan).toContainText('versão 3');expect(await student.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
  // The professional sees exactly the same list as before the acceptance.
  const refresh=()=>panel.getByRole('button',{name:'Atualizar entregas',exact:true}).click();await refresh();await expect(deliveries).toHaveCount(2);expect(await deliveries.allInnerTexts()).toEqual(listed);
  await offer(3);await reload();await expect(offers.getByRole('button',{name:'Aceitar plano',exact:true})).toBeVisible();await expect(offers).toContainText('A disponibilização original foi cancelada.');await expect(plan.getByRole('heading',{name:title,exact:true})).toBeVisible();
  await panel.getByRole('checkbox',{name:/Confirmo o cancelamento/}).check();await panel.getByRole('button',{name:'Cancelar entrega',exact:true}).click();await expect(panel).toContainText('Entrega cancelada.');
  await reload();await expect(offers).toContainText('Sem novas entregas disponíveis.');
  await offers.getByRole('checkbox',{name:/Confirmo a retirada desta cópia/}).check();await offers.getByRole('button',{name:'Retirar a minha cópia',exact:true}).click();await expect(offers).toContainText('Cópia retirada na versão 4.');await expect(plan).toContainText('Este plano foi retirado.');
  await offer(4);await reload();await offers.getByRole('checkbox',{name:/aceito criar uma nova versão/}).check();await offers.getByRole('button',{name:'Aceitar plano',exact:true}).click();await expect(offers).toContainText('É agora a versão 5');
  // Safety withdrawal and later correction, both through the professional page.
  staff.on('dialog',d=>d.accept());const form=documents.locator('form'),change=async(open,submit,done)=>{await documents.getByRole('button',{name:open,exact:true}).click();await form.getByLabel('Motivo da versão').fill('Synthetic safety change');await form.getByRole('button',{name:submit,exact:true}).click();await expect(documents.getByText(done,{exact:false}).first()).toBeVisible();};
  const warning=student.getByRole('region',{name:'Aviso sobre o plano alimentar'}),warned=async()=>{await student.goto('/aluno');await expect(warning.getByRole('alert')).toContainText('Não continues a utilizar esse plano');await expect(plan.getByRole('heading',{name:title,exact:true})).toBeVisible();await student.goto('/aluno/acompanhamento/conectado');await expect(warning.getByRole('alert')).toBeVisible();};
  await expect(warning).toHaveCount(0);await change('Preparar retirada','Confirmar retirada','Sem publicação disponível.');await warned();
  await change('Editar documento','Guardar documento','Rascunho');await change('Preparar publicação','Confirmar publicação','Disponível: '+title);await warned();
  await student.getByRole('navigation',{name:'Módulos do acompanhamento'}).getByRole('button',{name:'Plano alimentar',exact:true}).click();await expect(offers).toContainText('Atenção: o profissional retirou a publicação original.');await expect(warning).toHaveCount(0);
  await offer(5);await reload();await expect(offers.getByRole('button',{name:'Aceitar plano',exact:true})).toBeVisible();
  const revoked=await fetch(api+'/rest/v1/rpc/aura_student_revoke',{method:'POST',headers:{'content-type':'application/json',apikey:fixture.publishableKey,authorization:'Bearer '+fixture.ownerToken},body:JSON.stringify({p_org:fixture.org,p_client:account.clientId})});expect(revoked.ok).toBe(true);
  await student.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect(student.getByText('Não tens um acompanhamento ativo nesta conta.',{exact:true})).toBeVisible();await expect(offers).toHaveCount(0);await expect(student.getByText(title)).toHaveCount(0);
  await refresh();await expect(panel).toContainText('Sem conta verificada neste acompanhamento.');await expect(panel.getByRole('button',{name:'Disponibilizar versão',exact:true})).toHaveCount(0);
 }finally{await staffContext.close();await studentContext.close();}
});
// The brake is installed and the pages were rebuilt with delivery off; the accepted plan has a recipe and was withdrawn by the professional.
test('with delivery off the accepted plan and the warning stay, and nothing of the delivery appears',async({browser,baseURL})=>{
 test.skip(on,'Delivery off only');
 const {account,expected}=load(baseURL),context=await browser.newContext({viewport:{width:390,height:844}});
 try{
  const page=await signIn(context,baseURL,account),requests=[];page.on('request',r=>{if(r.url().includes('/rpc/aura_nutrition_offer_'))requests.push(r.url());});
  const plan=page.getByRole('region',{name:'O meu plano alimentar'}),warning=page.getByRole('region',{name:'Aviso sobre o plano alimentar'}),dish=expected.meals[1].primary;
  const complete=async()=>{await expect(plan.getByRole('heading',{name:expected.title,exact:true})).toBeVisible();const meal=plan.locator('article.aura-personal-plan-meal').filter({has:page.getByRole('heading',{name:dish.snapshot.title,exact:true})});await expect(meal.getByText('Receita congelada · versão '+dish.revision,{exact:true})).toBeVisible();await expect(meal.getByRole('listitem')).toHaveCount(dish.snapshot.items.length);};
  await page.goto('/aluno');await complete();await expect(warning.getByRole('alert')).toContainText('Não continues a utilizar esse plano');await expect(page.getByRole('link',{name:'Ver planos enviados pelo profissional',exact:true})).toHaveCount(0);
  await page.goto('/aluno/acompanhamento/conectado');const nav=page.getByRole('navigation',{name:'Módulos do acompanhamento'});
  for(const area of ['Hoje','Diário alimentar','Plano alimentar']){await nav.getByRole('button',{name:area,exact:true}).click();await expect(warning.getByRole('alert')).toBeVisible();}
  await complete();await expect(warning).toHaveCount(1);await expect(page.getByRole('region',{name:'Planos disponibilizados'})).toHaveCount(0);expect(requests).toEqual([]);
  const wait=page.waitForEvent('download');await plan.getByRole('button',{name:'Exportar plano e versões'}).click();const saved=JSON.parse(fs.readFileSync(await(await wait).path(),'utf8'));expect(saved.versions.map(v=>v.body)).toEqual([expected]);
 }finally{await context.close();}
});
