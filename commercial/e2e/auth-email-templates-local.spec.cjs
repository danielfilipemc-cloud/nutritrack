const {test,expect}=require('@playwright/test');const fs=require('node:fs');const path=require('node:path');
test.use({trace:'off',screenshot:'off',video:'off'});
const api='http://127.0.0.1:64321',mailbox='http://127.0.0.1:64324/api/v1/',root=path.resolve(__dirname,'../.aura-integration/local-runtime/emails');
const file=path.resolve(process.env.AURA_EMAILS_FILE||'');
// Links and passwords never reach Playwright errors.
const quietly=async(action,label)=>{try{return await action();}catch{throw Error(label+' failed; private details omitted');}};
async function newest(email,count){
 let list=[];await expect.poll(async()=>{const all=await (await fetch(mailbox+'messages?limit=100')).json();list=(all.messages||[]).filter(m=>m.To?.some(t=>t.Address===email));return list.length;},{timeout:15000}).toBe(count);
 list.sort((a,b)=>Date.parse(b.Created)-Date.parse(a.Created));return (await fetch(mailbox+'message/'+list[0].ID)).json();
}
/** Opens the received email as a page, checks every line and returns that page with its single button. */
async function read(context,mail,wanted,email,name){
 expect(mail.Subject).toBe(wanted.subject);const html=String(mail.HTML||'');
 if(/\{\{|\}\}|<no value>|<img|<script|<link|url\(/i.test(html)||html.includes(email)||!/<html lang="pt-PT">/.test(html))throw Error('Unexpected email content; omitted');
 const plain=t=>t.replace(/\r\n/g,'\n').trim(),template=plain(fs.readFileSync(path.resolve(__dirname,'../supabase/email-templates/'+name+'.html'),'utf8'));if(plain(html).replace(/href="[^"]*"/,()=>'href="{{ .ConfirmationURL }}"')!==template)throw Error('The received email differs from its template; omitted');
 const page=await context.newPage();await page.setViewportSize({width:360,height:740});await quietly(()=>page.setContent(html),'Email opening');
 const lines=(await page.locator('body').innerText()).split('\n').map(t=>t.trim()).filter(Boolean);expect(lines).toEqual(wanted.lines);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const button=page.getByRole('link');await expect(button).toHaveCount(1);await expect(button).toHaveText(wanted.button);
 const target=new URL(await button.getAttribute('href'));if(target.origin!==api||target.pathname!=='/auth/v1/verify')throw Error('Unexpected email link; omitted');

 const spent=async()=>{const r=await quietly(()=>fetch(target,{redirect:'manual'}),'Second opening');expect(new URLSearchParams(new URL(r.headers.get('location')||api).hash.slice(1)).get('error_code')).toBe('otp_expired');};
 return {page,button,spent};
}
test('the two emails arrive in Portuguese and their buttons work to the end',async({browser,baseURL})=>{
 expect(baseURL).toBe('http://127.0.0.1:3187');expect(file.startsWith(root+path.sep)).toBe(true);const f=JSON.parse(fs.readFileSync(file,'utf8'));expect(f.scope).toBe('synthetic-email-browser');
 const enter=async()=>{const c=await browser.newContext();await c.route('**/*',r=>[baseURL,api].includes(new URL(r.request().url()).origin)?r.continue():r.abort());return c;};
 for(const [account,route,heading] of [[f.student,'/convite?aluno=1','Liga a tua conta ao acompanhamento.'],[f.professional,'/convite','Junta-te à equipa.']]){
  const context=await enter(),page=await context.newPage();await page.goto(route);await expect(async()=>{await page.getByRole('button',{name:'Criar conta',exact:true}).click();await expect(page.getByRole('button',{name:'Criar conta e confirmar email',exact:true})).toBeVisible({timeout:1000});}).toPass({timeout:15000});await page.getByLabel('Email',{exact:true}).fill(account.email);
  await quietly(()=>page.getByLabel('Palavra-passe',{exact:true}).fill(account.password),'Password entry');await page.getByRole('button',{name:'Criar conta e confirmar email',exact:true}).click();await expect(page.locator('section.login').getByRole('status')).toContainText('Confirma o teu email');
  const email=await read(context,await newest(account.email,1),f.texts.confirmation,account.email,'confirmation');await quietly(()=>email.button.click(),'Confirmation');
  await expect(email.page.getByRole('heading',{name:heading})).toBeVisible();await expect(email.page.getByText('Sessão iniciada: '+account.email,{exact:true})).toBeVisible();await expect(email.page.getByText('Para aceitar, volta a abrir o link original do convite.',{exact:true})).toBeVisible();await email.spent();await context.close();
 }
 const context=await enter(),page=await context.newPage();await page.goto('/recuperar');await page.getByLabel('Email',{exact:true}).fill(f.student.email);await page.getByRole('button',{name:'Pedir ligação de recuperação'}).click();await expect(page.getByRole('status')).toContainText('Se existir uma conta');
 const email=await read(context,await newest(f.student.email,2),f.texts.recovery,f.student.email,'recovery');await quietly(()=>email.button.click(),'Recovery');
 const field=name=>email.page.getByLabel(name,{exact:true});await expect(field('Nova palavra-passe')).toBeVisible();expect(new URL(email.page.url()).hash).toBe('');
 await quietly(async()=>{await field('Nova palavra-passe').fill(f.student.replacement);await field('Confirmar nova palavra-passe').fill(f.student.replacement);},'Password entry');
 await email.page.getByRole('button',{name:'Guardar nova palavra-passe'}).click();await expect(email.page.getByRole('status')).toContainText('Palavra-passe alterada. Inicia sessão');await email.spent();await context.close();
});
