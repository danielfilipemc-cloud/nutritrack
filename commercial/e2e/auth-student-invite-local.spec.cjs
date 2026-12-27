const {test,expect}=require('@playwright/test');const fs=require('node:fs');const path=require('node:path');const {createHmac}=require('node:crypto');
test.use({trace:'off',screenshot:'off',video:'off'});
const api='http://127.0.0.1:63321',root=path.resolve(__dirname,'../.aura-integration/local-runtime/offers');
function totp(secret){const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',bits=[...secret.replace(/=+$/,'')].map(c=>alphabet.indexOf(c).toString(2).padStart(5,'0')).join(''),bytes=[];for(let i=0;i+8<=bits.length;i+=8)bytes.push(parseInt(bits.slice(i,i+8),2));const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const d=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(),offset=d[d.length-1]&15;return String((d.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');}
function load(baseURL){
 expect(baseURL).toBe('http://127.0.0.1:3187');const file=path.resolve(process.env.AURA_INVITE_BROWSER_FILE||'');expect(file.startsWith(root+path.sep)).toBe(true);
 const f=JSON.parse(fs.readFileSync(file,'utf8'));expect(f.scope).toBe('synthetic-student-invite-browser');expect(f.mailbox).toBe('http://127.0.0.1:63324');
 for(const x of [f.owner,f.fresh,f.returning,f.stranger])expect(x.email.startsWith('synthetic-offers-invite-')&&x.email.endsWith('@example.invalid')).toBe(true);return f;
}
const mails=async(f,email)=>(await (await fetch(f.mailbox+'/api/v1/messages?limit=100')).json()).messages?.filter(m=>m.To?.some(t=>t.Address===email))||[];
// Token-bearing addresses and passwords never reach Playwright errors.
const open=async(page,url)=>{try{await page.goto(url);}catch{throw Error('Navigation failed; sensitive URL omitted');}};
const secretly=async(locator,value)=>{try{await locator.fill(value);}catch{throw Error('Synthetic entry failed; omitted');}};
// The page hides its message area while it is empty, so its text is read without requiring it to be visible.
const said=async page=>((await page.locator('section.login p[role=status]').last().textContent())||'').trim();
const status=page=>page.locator('section.login').getByRole('status'),codeField=page=>page.getByLabel('Código do convite',{exact:true}),acceptButton=page=>page.getByRole('button',{name:'Aceitar convite',exact:true});
const credentials=async(page,account,button)=>{await page.getByLabel('Email',{exact:true}).fill(account.email);await secretly(page.getByLabel('Palavra-passe',{exact:true}),account.password);await page.getByRole('button',{name:button,exact:true}).click();};
async function confirmCode(page,secret){
 for(let attempt=0;attempt<2;attempt++){await secretly(page.getByLabel('Código da aplicação autenticadora',{exact:true}),totp(secret));await page.getByRole('button',{name:'Confirmar segundo fator',exact:true}).click();
  try{await expect(page.getByText('Nível desta sessão: segundo fator confirmado.',{exact:true})).toBeVisible({timeout:3000});return;}catch{if(attempt)throw Error('Synthetic MFA verification failed');await new Promise(r=>setTimeout(r,30000-Date.now()%30000+150));}}
}
test('invitation from the owner page to the student area, with four awkward situations observed',async({browser,baseURL})=>{
 const f=load(baseURL),situations={},contexts=[];let subject='';
 const enter=async()=>{const c=await browser.newContext({viewport:{width:1280,height:900}});contexts.push(c);await c.route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());return c;};
 const arrive=async(page,link)=>{await open(page,link);await expect(page.getByRole('heading',{name:'Liga a tua conta ao acompanhamento.'})).toBeVisible();};
 try{
  const owner=await (await enter()).newPage();await owner.goto('/');await credentials(owner,f.owner,'Entrar na plataforma');await expect(owner).toHaveURL(/\/aluno$/);await owner.goto('/seguranca');await confirmCode(owner,f.owner.secret);
  const invite=async(record,name,email)=>{
   await owner.goto('/acessos?org='+f.org);await owner.locator('label',{hasText:/^Aluno/}).locator('select').selectOption(record);await expect(owner.getByText(name+' ·',{exact:false})).toBeVisible();
   await owner.getByLabel('Email do aluno',{exact:true}).fill(email);await owner.getByRole('button',{name:'Criar convite do aluno',exact:true}).click();
   const field=owner.getByLabel('Link pessoal (válido 7 dias)',{exact:true});await expect(field).toBeVisible();const link=await field.inputValue();expect(/^http:\/\/127\.0\.0\.1:3187\/convite\?aluno=1#[0-9a-f]{64}$/.test(link)).toBe(true);return link;
  };
  const freshLink=await invite(f.records.fresh,'Synthetic invited fresh',f.fresh.email),returningLink=await invite(f.records.returning,'Synthetic invited returning',f.returning.email);

  // New student: account, refused early sign-in, confirmation by email.
  const context=await enter(),page=await context.newPage();await arrive(page,freshLink);expect(new URL(page.url()).hash).toBe('');await expect(acceptButton(page)).toBeDisabled();
  await page.getByRole('button',{name:'Criar conta',exact:true}).click();await credentials(page,f.fresh,'Criar conta e confirmar email');await expect(status(page)).toContainText('Confirma o teu email');
  await page.getByRole('button',{name:'Já tenho conta',exact:true}).click();await credentials(page,f.fresh,'Iniciar sessão');await expect(status(page)).toContainText('Não foi possível concluir');
  await expect.poll(async()=>(await mails(f,f.fresh.email)).length,{timeout:15000}).toBe(1);
  const mail=await (await fetch(f.mailbox+'/api/v1/message/'+(await mails(f,f.fresh.email))[0].ID)).json();subject=String(mail.Subject);
  const confirmation=(mail.HTML||mail.Text||'').replaceAll('&amp;','&').match(/https?:\/\/[^\s"<>]+\/auth\/v1\/verify\?[^\s"<>]+/)?.[0];if(!confirmation||new URL(confirmation).origin!==api)throw Error('Unexpected confirmation link; omitted');
  await open(page,confirmation);await expect(page.getByText('Sessão iniciada: '+f.fresh.email,{exact:true})).toBeVisible();await expect(codeField(page)).toHaveValue('');
  const afterConfirmation=(await said(page));

  // D1. The original link pasted in the tab where the confirmation ended.
  await open(page,freshLink);await page.waitForTimeout(1500);const disabled=await acceptButton(page).isDisabled(),kept=/^#[0-9a-f]{64}$/.test(new URL(page.url()).hash);
  situations['same-tab-link']={problem:'the pasted invitation is ignored and cannot be accepted',confirmed:disabled,seen:disabled?'code '+(kept?'left in the address bar':'removed from the address bar')+', code field '+((await codeField(page).inputValue())?'filled':'empty')+', accept button disabled, message: '+((await said(page))||'(none)')+'; message right after the confirmation: '+(afterConfirmation||'(none)'):'accept button enabled'};

  // The same link in a new tab works.
  const tab=await context.newPage();await arrive(tab,freshLink);await expect(tab.getByText('Sessão iniciada: '+f.fresh.email,{exact:true})).toBeVisible();await acceptButton(tab).click();await expect(status(tab)).toContainText('Convite aceite');
  await tab.getByRole('link',{name:'Abrir a minha área →',exact:true}).click();await expect(tab).toHaveURL(/\/aluno$/);// Until the second factor is set up, the record name stays hidden.
  await expect(tab.getByRole('heading',{name:'O teu acompanhamento',exact:true})).toBeVisible();
  const plan=async()=>tab.evaluate(async({url,key,args})=>{const k=Object.keys(localStorage).find(x=>/^sb-.*-auth-token$/.test(x));const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json',apikey:key,authorization:'Bearer '+JSON.parse(localStorage.getItem(k)).access_token},body:JSON.stringify(args)});return {status:r.status,plan:r.ok?(await r.json()).status:null};},{url:api+'/rest/v1/rpc/aura_student_nutrition_plan_read',key:f.publishableKey,args:{p_org:f.org,p_client:f.records.fresh}});
  expect(await plan()).toEqual({status:403,plan:null});
  await tab.getByRole('link',{name:'Segurança',exact:true}).click();await tab.getByRole('button',{name:'Configurar aplicação autenticadora',exact:true}).click();
  const seed=await tab.getByLabel('Chave de configuração manual',{exact:true}).inputValue();expect(seed.length>=16).toBe(true);await confirmCode(tab,seed);
  expect(await plan()).toEqual({status:200,plan:'none'});await tab.getByRole('link',{name:'Voltar ao meu plano',exact:true}).click();await expect(tab.getByRole('heading',{name:'Synthetic invited fresh',exact:true})).toBeVisible();await expect(tab.getByRole('region',{name:'O meu plano alimentar'})).toBeVisible();

  // D4. The confirmation link opened a second time, by someone without session.
  const late=await (await enter()).newPage();await open(late,confirmation);await late.waitForTimeout(2500);const landed=new URL(late.url());expect(landed.origin).toBe(baseURL);
  const text=await late.locator('main').innerText(),explains=/já (foi )?(usad|utilizad|confirmad)|expirou|expirada|inválid/i.test(text);
  situations['confirmation-already-used']={problem:'the page does not explain that the confirmation link no longer works',confirmed:!explains,seen:'arrives at '+landed.pathname+landed.search+', heading: '+(await late.locator('main h1').first().innerText()).trim()};

  // D3. Sign-up with an email that already has an account.
  const again=await (await enter()).newPage();await arrive(again,returningLink);await again.getByRole('button',{name:'Criar conta',exact:true}).click();await credentials(again,f.returning,'Criar conta e confirmar email');await expect(status(again)).toHaveText(/Confirma o teu email|Não foi possível concluir/);
  const told=(await said(again));await again.waitForTimeout(5000);const received=(await mails(f,f.returning.email)).length;
  situations['existing-email-sign-up']={problem:'the page asks to confirm an email that is never sent',confirmed:/Confirma o teu email/.test(told)&&received===0,seen:'message: '+told+' Emails received after 5 seconds: '+received};

  // D2. The link opened while another account is signed in.
  const shared=await (await enter()).newPage();await shared.goto('/');await credentials(shared,f.stranger,'Entrar na plataforma');await expect(shared).toHaveURL(/\/aluno$/);
  await arrive(shared,returningLink);await expect(shared.getByText('Sessão iniciada: '+f.stranger.email,{exact:true})).toBeVisible();await acceptButton(shared).click();await expect(status(shared)).toContainText('ser para outro email');
  const refusal=(await said(shared)),exits=await shared.getByRole('button',{name:/sess|sair|conta/i}).count();
  situations['other-account-signed-in']={problem:'this page has no button to change account',confirmed:exits===0,seen:'message: '+refusal+' Buttons to change account: '+exits};

  // Existing account: the same link, still valid after the refusals above.
  const back=await (await enter()).newPage();await arrive(back,returningLink);await credentials(back,f.returning,'Iniciar sessão');await expect(status(back)).toContainText('Sessão iniciada');await acceptButton(back).click();await expect(status(back)).toContainText('Convite aceite');
  await back.getByRole('link',{name:'Abrir a minha área →',exact:true}).click();await expect(back).toHaveURL(/\/aluno$/);await expect(back.getByRole('heading',{name:'O teu acompanhamento',exact:true})).toBeVisible();
  const report=path.resolve(process.env.AURA_INVITE_REPORT_FILE||'');expect(report.startsWith(root+path.sep)).toBe(true);fs.writeFileSync(report,JSON.stringify({situations,mail:{subject}}));
 }finally{for(const c of contexts)await c.close();}
});
