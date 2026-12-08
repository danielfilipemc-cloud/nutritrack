const {test,expect}=require('@playwright/test');
const fs=require('node:fs');const path=require('node:path');const {createHmac,randomUUID}=require('node:crypto');
test.use({trace:'off',screenshot:'off',video:'off'});
function totp(secret){const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',bits=[...secret.replace(/=+$/,'')].map(c=>alphabet.indexOf(c).toString(2).padStart(5,'0')).join(''),bytes=[];for(let i=0;i+8<=bits.length;i+=8)bytes.push(parseInt(bits.slice(i,i+8),2));const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const d=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(),offset=d[d.length-1]&15;return String((d.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');}
test('real local Auth: copy exact plan option, explicit save, private isolation and logout',async({browser,baseURL})=>{
 expect(baseURL).toBe('http://127.0.0.1:3187');
 const root=fs.realpathSync(path.resolve(__dirname,'../.aura-integration/local-runtime/personal')),file=fs.realpathSync(process.env.AURA_PERSONAL_BROWSER_FILE||'');
 expect(file.startsWith(root+path.sep)).toBe(true);
 const fixture=JSON.parse(fs.readFileSync(file,'utf8'));expect(fixture.scope).toBe('synthetic-personal-browser');expect(fixture.accounts.length).toBe(2);
 expect(fixture.accounts.every(a=>typeof a.email==='string'&&a.email.startsWith('synthetic-personal-')&&a.email.endsWith('@example.invalid'))).toBe(true);
 const contexts=[];
 async function enter(account,width){
  const c=await browser.newContext({viewport:{width,height:900}});contexts.push(c);
  await c.route('**/*',r=>[baseURL,'http://127.0.0.1:62321'].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  const p=await c.newPage();await p.goto('/');
  await p.getByLabel('Email',{exact:true}).fill(account.email);
  await p.getByLabel('Palavra-passe',{exact:true}).fill(account.password);
  await p.getByRole('button',{name:'Entrar na plataforma',exact:true}).click();
  await expect(p).toHaveURL(/\/aluno$/);
  await expect(p.getByRole('button',{name:'Guardar refeição',exact:true})).toHaveCount(0);
  await p.goto('/seguranca');
  for(let i=0;i<2;i++){
   await p.getByLabel('Código da aplicação autenticadora',{exact:true}).fill(totp(account.secret));
   await p.getByRole('button',{name:'Confirmar segundo fator',exact:true}).click();
   try{await expect(p.getByText('Nível desta sessão: segundo fator confirmado.',{exact:true})).toBeVisible({timeout:3000});break;}catch{if(i)throw Error('Synthetic MFA did not complete');await new Promise(r=>setTimeout(r,30000-Date.now()%30000+150));}
  }
  await p.getByRole('link',{name:'Voltar ao meu plano',exact:true}).click();
  await p.getByRole('button',{name:'Nutrição privada',exact:true}).click();
  await expect(p.getByRole('button',{name:'Guardar refeição',exact:true})).toBeVisible();
  return p;
 }
 try{
  const owner=await enter(fixture.accounts[0],320),diary=owner.getByRole('region',{name:'Nutrição persistente'});
  let writes=0;owner.on('request',r=>{if(new URL(r.url()).pathname==='/rest/v1/rpc/aura_student_nutrition_meal_save')writes++;});
  await diary.getByText('Usar uma refeição do meu plano como base',{exact:true}).click();
  const meal=diary.getByLabel('Refeição do plano');await expect(meal).toBeVisible();await meal.selectOption({label:'Synthetic planned meal'});
  await diary.getByLabel('Opção a copiar').selectOption({label:'Synthetic smaller portion'});
  await expect(diary.getByText('Synthetic plan food, cooked · 75 g',{exact:true})).toBeVisible();expect(writes).toBe(0);
  await diary.getByRole('button',{name:'Copiar para rascunho'}).click();
  await expect(diary.getByRole('heading',{name:'Registar refeição',exact:true})).toBeFocused();
  await expect(diary.getByLabel('Quantidade (g)',{exact:true})).toHaveValue('75');
  const label='Synthetic copy '+randomUUID();
  await diary.getByLabel('Nome do alimento',{exact:true}).fill(label);
  await diary.getByLabel('Quantidade (g)',{exact:true}).fill('60');
  await expect(diary.getByRole('group',{name:'Composição estimada do rascunho'})).toContainText('60');
  expect(writes).toBe(0);
  await diary.getByRole('button',{name:'Guardar refeição',exact:true}).click();
  await expect(diary.getByRole('cell',{name:new RegExp(label)})).toBeVisible();expect(writes).toBe(1);
  expect(await owner.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
  await owner.getByRole('button',{name:'O meu plano',exact:true}).click();
  await expect(owner.getByRole('region',{name:'O meu plano alimentar'})).toContainText('Synthetic private browser plan');
  await owner.getByRole('button',{name:'Nutrição privada',exact:true}).click();
  await expect(diary.getByRole('cell',{name:new RegExp(label)})).toBeVisible();
  const independent=await enter(fixture.accounts[1],320),other=independent.getByRole('region',{name:'Nutrição persistente'});
  await expect(other.getByRole('cell',{name:new RegExp(label)})).toHaveCount(0);
  await other.getByText('Usar uma refeição do meu plano como base',{exact:true}).click();
  await expect(other).toContainText('Não existe um plano disponível para copiar.');
  await expect(other.getByRole('button',{name:'Copiar para rascunho'})).toHaveCount(0);
  await owner.getByRole('button',{name:'Terminar sessão',exact:true}).click();
  await expect(owner.getByRole('button',{name:'Entrar na plataforma',exact:true})).toBeVisible();
  await expect(owner.getByText(label,{exact:false})).toHaveCount(0);
 }finally{await Promise.allSettled(contexts.map(c=>c.close()));}
});
