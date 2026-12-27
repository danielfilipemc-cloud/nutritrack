const {test,expect}=require('@playwright/test');const fs=require('node:fs');const path=require('node:path');const {createHmac}=require('node:crypto');
test.use({trace:'off',screenshot:'off',video:'off'});
const api='http://127.0.0.1:63321',root=path.resolve(__dirname,'../.aura-integration/local-runtime/offers');
function totp(secret){const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',bits=[...secret.replace(/=+$/,'')].map(c=>alphabet.indexOf(c).toString(2).padStart(5,'0')).join(''),bytes=[];for(let i=0;i+8<=bits.length;i+=8)bytes.push(parseInt(bits.slice(i,i+8),2));const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const d=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(),offset=d[d.length-1]&15;return String((d.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');}
function load(baseURL){
 expect(baseURL).toBe('http://127.0.0.1:3187');const file=path.resolve(process.env.AURA_INVITE_BROWSER_FILE||'');expect(file.startsWith(root+path.sep)).toBe(true);
 const f=JSON.parse(fs.readFileSync(file,'utf8'));expect(f.scope).toBe('synthetic-student-invite-browser');expect(f.mailbox).toBe('http://127.0.0.1:63324');
 for(const x of [f.owner,f.fresh,f.returning,f.stranger,f.lapsed])expect(x.email.startsWith('synthetic-offers-invite-')&&x.email.endsWith('@example.invalid')).toBe(true);return f;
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
test('invitation from the owner page to the student area, and help where a student used to get stuck',async({browser,baseURL})=>{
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
  await expect(page.getByText('Para aceitar, volta a abrir o link original do convite.',{exact:true})).toBeVisible();

  // D1. The original link pasted in the tab where the confirmation ended: same document, only the hash changes.
  await page.evaluate(()=>{window.auraSameDocument=true;});await open(page,freshLink);await expect(acceptButton(page)).toBeEnabled();
  expect(await page.evaluate(()=>window.auraSameDocument===true)).toBe(true);expect(new URL(page.url()).hash).toBe('');
  situations['same-tab-link']={resolved:true,seen:'code filled, accept button enabled, code removed from the address bar, without reloading the page'};
  const tab=page;await acceptButton(tab).click();await expect(status(tab)).toContainText('Convite aceite');await expect(tab.getByRole('button',{name:'Usar outra conta',exact:true})).toHaveCount(0);
  await tab.getByRole('link',{name:'Abrir a minha área →',exact:true}).click();await expect(tab).toHaveURL(/\/aluno$/);// Until the second factor is set up, the record name stays hidden.
  await expect(tab.getByRole('heading',{name:'O teu acompanhamento',exact:true})).toBeVisible();
  const plan=async()=>tab.evaluate(async({url,key,args})=>{const k=Object.keys(localStorage).find(x=>/^sb-.*-auth-token$/.test(x));const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json',apikey:key,authorization:'Bearer '+JSON.parse(localStorage.getItem(k)).access_token},body:JSON.stringify(args)});return {status:r.status,plan:r.ok?(await r.json()).status:null};},{url:api+'/rest/v1/rpc/aura_student_nutrition_plan_read',key:f.publishableKey,args:{p_org:f.org,p_client:f.records.fresh}});
  expect(await plan()).toEqual({status:403,plan:null});
  await tab.getByRole('link',{name:'Segurança',exact:true}).click();await tab.getByRole('button',{name:'Configurar aplicação autenticadora',exact:true}).click();
  const seed=await tab.getByLabel('Chave de configuração manual',{exact:true}).inputValue();expect(seed.length>=16).toBe(true);await confirmCode(tab,seed);
  expect(await plan()).toEqual({status:200,plan:'none'});await tab.getByRole('link',{name:'Voltar ao meu plano',exact:true}).click();await expect(tab.getByRole('heading',{name:'Synthetic invited fresh',exact:true})).toBeVisible();await expect(tab.getByRole('region',{name:'O meu plano alimentar'})).toBeVisible();

  // D4. A used and an expired confirmation link, opened by someone without session.
  const failed=page=>page.locator('section.login').getByRole('alert');
  const dead=async link=>{const late=await (await enter()).newPage();await open(late,link);await expect(failed(late)).toContainText('já foi usado ou expirou');await expect(failed(late)).toContainText('«Já tenho conta»');expect(new URL(late.url()).hash).toBe('');expect(new URL(late.url()).pathname+new URL(late.url()).search).toBe('/convite?aluno=1');return late;};
  const reason=async link=>{const r=await fetch(link,{redirect:'manual'});return new URLSearchParams(new URL(r.headers.get('location')||api).hash.slice(1)).get('error_code');};
  expect(await reason(confirmation)).toBe('otp_expired');const used=await dead(confirmation);situations['confirmation-already-used']={resolved:true,seen:'message: '+(await failed(used).innerText()).trim()};
  // The advice for the expired one is followed to the end: a second link arrives and works.
  const expired=await dead(f.lapsed.link),before=(await mails(f,f.lapsed.email)).length;expect(before).toBe(1);await expired.getByRole('button',{name:'Criar conta',exact:true}).click();await credentials(expired,{email:f.lapsed.email,password:f.lapsed.second},'Criar conta e confirmar email');await expect(status(expired)).toContainText('Confirma o teu email');await expect(failed(expired)).toHaveCount(0);
  await expect.poll(async()=>(await mails(f,f.lapsed.email)).length,{timeout:15000}).toBe(2);
  const newest=await (await fetch(f.mailbox+'/api/v1/message/'+(await mails(f,f.lapsed.email)).sort((a,b)=>Date.parse(b.Created)-Date.parse(a.Created))[0].ID)).json(),renewed=(newest.HTML||newest.Text||'').replaceAll('&amp;','&').match(/https?:\/\/[^\s"<>]+\/auth\/v1\/verify\?[^\s"<>]+/)?.[0];
  if(!renewed||new URL(renewed).origin!==api||renewed===f.lapsed.link)throw Error('Unexpected renewed link; omitted');await open(expired,renewed);await expect(expired.getByText('Sessão iniciada: '+f.lapsed.email,{exact:true})).toBeVisible();
  situations['confirmation-expired']={resolved:true,seen:'same message; creating the account again with the same email brought a new link, which signed in'};

  // D3. Sign-up with an email that already has an account.
  const again=await (await enter()).newPage();await arrive(again,returningLink);await again.getByRole('button',{name:'Criar conta',exact:true}).click();const answered=again.waitForResponse(r=>new URL(r.url()).pathname==='/auth/v1/signup');await credentials(again,f.returning,'Criar conta e confirmar email');const answer=await answered,body=await answer.json().catch(()=>({})),cause=answer.status()+' '+(body.error_code||body.code||'(none)');expect(cause).toBe('422 user_already_exists');await expect(status(again)).toContainText('Se já tens conta com este email, escolhe «Já tenho conta»');
  const told=await said(again);await again.getByRole('button',{name:'Já tenho conta',exact:true}).click();await expect(again.getByLabel('Email',{exact:true})).toHaveValue(f.returning.email);await credentials(again,f.returning,'Iniciar sessão');await expect(acceptButton(again)).toBeEnabled();
  situations['existing-email-sign-up']={resolved:true,seen:'service answer '+cause+'; message: '+told+' Following it signs in with the invitation still ready'};

  // D2. The link opened while another account is signed in.
  const shared=await (await enter()).newPage();await shared.goto('/');await credentials(shared,f.stranger,'Entrar na plataforma');await expect(shared).toHaveURL(/\/aluno$/);
  await arrive(shared,returningLink);await expect(shared.getByText('Sessão iniciada: '+f.stranger.email,{exact:true})).toBeVisible();await acceptButton(shared).click();await expect(status(shared)).toContainText('ser para outro email');
  await shared.getByRole('button',{name:'Usar outra conta',exact:true}).click();await expect(status(shared)).toHaveText('Inicia sessão com a conta do email que recebeu o convite.');await expect(acceptButton(shared)).toBeDisabled();await expect(shared.getByLabel('Email',{exact:true})).toHaveValue('');
  expect(await shared.evaluate(()=>Object.keys(localStorage).filter(k=>/^sb-.*-auth-token$/.test(k)).length)).toBe(0);
  await credentials(shared,f.returning,'Iniciar sessão');await expect(shared.getByText('Sessão iniciada: '+f.returning.email,{exact:true})).toBeVisible();await expect(acceptButton(shared)).toBeEnabled();
  situations['other-account-signed-in']={resolved:true,seen:'button to use another account ends the session in this browser and keeps the invitation ready for the right account'};

  // Existing account: the same link, still valid after the refusals above.
  const back=await (await enter()).newPage();await arrive(back,returningLink);await credentials(back,f.returning,'Iniciar sessão');await expect(status(back)).toContainText('Sessão iniciada');await acceptButton(back).click();await expect(status(back)).toContainText('Convite aceite');
  await back.getByRole('link',{name:'Abrir a minha área →',exact:true}).click();await expect(back).toHaveURL(/\/aluno$/);await expect(back.getByRole('heading',{name:'O teu acompanhamento',exact:true})).toBeVisible();
  const report=path.resolve(process.env.AURA_INVITE_REPORT_FILE||'');expect(report.startsWith(root+path.sep)).toBe(true);fs.writeFileSync(report,JSON.stringify({situations,mail:{subject}}));
 }finally{for(const c of contexts)await c.close();}
});
