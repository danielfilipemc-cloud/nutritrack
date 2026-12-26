const {test,expect}=require('@playwright/test');const fs=require('node:fs');const path=require('node:path');const {createHmac}=require('node:crypto');
test.use({trace:'off',screenshot:'off',video:'off'});
function totp(secret){const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',bits=[...secret.replace(/=+$/,'')].map(c=>alphabet.indexOf(c).toString(2).padStart(5,'0')).join(''),bytes=[];for(let i=0;i+8<=bits.length;i+=8)bytes.push(parseInt(bits.slice(i,i+8),2));const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const d=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(),offset=d[d.length-1]&15;return String((d.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');}
test('frozen recipes stay complete through real sign-in, own adjustments, a second session and another account',async({browser,baseURL})=>{
 expect(baseURL).toBe('http://127.0.0.1:3187');
 const file=path.resolve(process.env.AURA_PERSONAL_BROWSER_FILE||''),root=path.resolve(__dirname,'../.aura-integration/local-runtime/personal');expect(file.startsWith(root+path.sep)).toBe(true);
 const fixture=JSON.parse(fs.readFileSync(file,'utf8'));expect(fixture.scope).toBe('synthetic-personal-recipes-browser');expect(fixture.accounts).toHaveLength(2);
 expect(fixture.accounts.every(a=>a.email.startsWith('synthetic-personal-')&&a.email.endsWith('@example.invalid'))).toBe(true);
 const contexts=[];
 async function enter(account,width=1440){
  const context=await browser.newContext({viewport:{width,height:1000},acceptDownloads:true});contexts.push(context);
  await context.route('**/*',r=>[baseURL,'http://127.0.0.1:62321'].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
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
  return {page,plan:page.getByRole('region',{name:'O meu plano alimentar'})};
 }
 const recipe=fixture.plan.meals[1].primary,alternative=fixture.plan.meals[0].alternatives[0];
 async function exported({page,plan}){const wait=page.waitForEvent('download');await plan.getByRole('button',{name:'Exportar plano e versões'}).click();return JSON.parse(fs.readFileSync(await(await wait).path(),'utf8'));}
 async function showsRecipe(plan,dish=recipe){
  const meal=plan.locator('article.aura-personal-plan-meal').filter({has:plan.page().getByRole('heading',{name:dish.snapshot.title,exact:true})});await expect(meal).toHaveCount(1);
  await expect(meal.getByText(dish.snapshot.notes,{exact:true})).toBeVisible();await expect(meal.getByText('Receita congelada · versão '+dish.revision,{exact:true})).toBeVisible();
  await expect(meal.getByRole('listitem')).toHaveCount(dish.snapshot.items.length);
  for(const [i,item] of dish.snapshot.items.entries())await expect(meal.getByRole('listitem').nth(i)).toHaveText(new RegExp('^'+item.label+'\\s*'+item.quantity.amount+'\\s*g$'));
 }
 async function frozenInEditor(group,dish){
  await expect(group).toHaveCount(1);await expect(group).toContainText(dish.snapshot.title);await expect(group).toContainText(dish.snapshot.notes);await expect(group).toContainText('Receita congelada: as instruções e porções são preservadas.');
  for(const item of dish.snapshot.items)await expect(group).toContainText(item.label+' · '+item.quantity.amount+' g');
  await expect(group.locator('input,select,textarea,button')).toHaveCount(0);
 }
 try{
  const a=await enter(fixture.accounts[0]),{plan}=a,totals=plan.getByRole('group',{name:'Composição estimada do plano consultado'});
  await expect(plan).toContainText(fixture.plan.title);await showsRecipe(plan);await expect(totals).toContainText('410');
  await plan.getByRole('combobox').selectOption({label:alternative.label});
  await showsRecipe(plan,alternative.dish);await showsRecipe(plan);await expect(totals).toContainText('520');
  // The editor may keep or remove a frozen recipe, never edit it.
  await plan.getByRole('button',{name:'Editar o meu plano',exact:true}).click();const edit=plan.getByRole('form',{name:'Editar o meu plano'});
  await edit.getByText('Editar Synthetic recipe meal',{exact:true}).click();
  await frozenInEditor(edit.locator('details').filter({hasText:'Editar Synthetic recipe meal'}).getByRole('group',{name:'Prato principal',exact:true}),recipe);
  await edit.getByText('Editar Synthetic manual meal',{exact:true}).click();
  await frozenInEditor(edit.locator('details').filter({hasText:'Editar Synthetic manual meal'}).getByRole('group',{name:'Composição da alternativa 1',exact:true}),alternative.dish);
  await edit.getByLabel('Quantidade (g)',{exact:true}).first().fill('180');
  await edit.getByLabel('Motivo do ajuste').fill('Synthetic portion adjustment beside a recipe');await edit.getByRole('button',{name:'Guardar ajustes do plano'}).click();
  await expect(plan).toContainText('Plano guardado · versão 2');await showsRecipe(plan);
  const second=await exported(a);expect(second.complete).toBe(true);expect(second.count).toBe(2);expect(second.versions[0].body).toEqual(fixture.plan);
  expect(second.versions[1].body.meals[0].primary.items[0].quantity.amount).toBe(180);expect(second.versions[1].body.meals[1]).toEqual(fixture.plan.meals[1]);expect(second.versions[1].body.meals[0].alternatives).toEqual(fixture.plan.meals[0].alternatives);
  const b=await enter(fixture.accounts[0]);await expect(b.plan).toContainText('versão 2');await showsRecipe(b.plan);
  await plan.getByRole('button',{name:'Editar o meu plano',exact:true}).click();await edit.getByText('Editar Synthetic manual meal',{exact:true}).click();await edit.getByRole('button',{name:'Remover alternativa 1',exact:true}).click();
  await edit.getByLabel('Motivo do ajuste').fill('Synthetic removal of a frozen alternative');await edit.getByRole('button',{name:'Guardar ajustes do plano'}).click();
  await expect(plan).toContainText('Plano guardado · versão 3');await expect(plan.getByRole('combobox')).toHaveCount(0);await showsRecipe(plan);
  const third=await exported(a);expect(third.count).toBe(3);expect(third.versions.slice(0,2)).toEqual(second.versions);expect(third.versions[2].body.meals[0].alternatives).toEqual([]);expect(third.versions[2].body.meals[1]).toEqual(fixture.plan.meals[1]);
  const other=await enter(fixture.accounts[1],320);await expect(other.plan).toContainText('Synthetic manual-only plan');await expect(other.plan).toContainText('Synthetic manual food');
  await expect(other.page.getByText('Synthetic frozen',{exact:false})).toHaveCount(0);await expect(other.page.getByText('Receita congelada',{exact:false})).toHaveCount(0);
  expect(await other.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 }finally{await Promise.allSettled(contexts.map(c=>c.close()));}
});
