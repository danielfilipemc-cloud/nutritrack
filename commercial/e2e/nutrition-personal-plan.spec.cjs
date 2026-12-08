const {test,expect}=require('@playwright/test');const {fixture,A,B,C,U}=require('./fixtures.cjs');
test.skip(process.env.NEXT_PUBLIC_AURA_PERSONAL_PLAN!=='1','Private plan local opt-in only');
const D='00000000-0000-0000-0000-000000000200',M='00000000-0000-0000-0000-000000007001',ALT='00000000-0000-0000-0000-000000007002';
const food=g=>({label:'Alimento fictício cozinhado',source:'manual',quantity:{amount:g,unit:'g'},composition:{contractVersion:1,basis:{amount:100,unit:'g'},nutrients:{calories:200,protein:10,carbs:null,fat:5}}});
const plan=(org=A,client=C)=>({scope:{organizationId:org,clientId:client,userId:U},revision:1,status:'available',recordedAt:'2026-11-14T12:00:00Z',sourceLabel:'Composição fictícia para testes',body:{title:org===A?'Plano fictício de acompanhamento':'Plano fictício exclusivo de B',notes:'Pesos depois de cozinhar. Sem consumo declarado.',meals:[{id:M,label:'Refeição fictícia',time:'13:00',primary:{source:'manual',items:[food(100)]},alternatives:[{id:ALT,label:'Porção alternativa',dish:{source:'manual',items:[food(50)]}}]}]}});
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
async function setup(page,{deny=false,two=false,late=false}={}){
 await fixture(page);let writes=0,release=()=>{},started=false,settled=false,revoked=deny;
 await page.route('**/rest/v1/client_users**',r=>reply(r,[{organization_id:A,client_id:C,clients:{full_name:'Conta fictícia A'}},...(two?[{organization_id:B,client_id:D,clients:{full_name:'Conta fictícia B'}}]:[])]));
 await page.route('**/rpc/aura_student_nutrition_plan_read',async r=>{const c=r.request().postDataJSON();if(revoked)return reply(r,{code:'42501'},403);if(late&&c.p_org===A){started=true;await new Promise(resolve=>{release=resolve;});try{return await reply(r,plan(c.p_org,c.p_client));}finally{settled=true;}}return reply(r,plan(c.p_org,c.p_client));});
 await page.route('**/rpc/aura_student_nutrition_meal_save',r=>{writes++;return reply(r,{code:'42501'},403);});
 await page.route('**/rpc/aura_student_nutrition_diary',r=>reply(r,{meals:[],nextCursor:null}));
 await page.route('**/rpc/aura_student_nutrition_context',r=>reply(r,{canWrite:true}));
 await page.route('**/rpc/aura_student_nutrition_targets_read',r=>reply(r,{targetDate:r.request().postDataJSON().p_date,revision:0,targets:null}));
 await page.route('**/rpc/aura_student_nutrition_plan_feedback_export',r=>{const c=r.request().postDataJSON();return reply(r,{format:'aura.private-plan-feedback.v1',complete:true,scope:plan(c.p_org,c.p_client).scope,count:0,entries:[],sha256:'a'.repeat(64)});});
 await page.goto('/aluno');return {writes:()=>writes,started:()=>started,settled:()=>settled,release:()=>release(),revoke:()=>{revoked=true;},restore:()=>{revoked=false;}};
}
for(const width of [320,1440])test(`private meal plan quantities, alternatives and keyboard at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:1000});const s=await setup(page);const panel=page.getByRole('region',{name:'O meu plano alimentar'});await expect(panel.getByRole('heading',{name:'Plano fictício de acompanhamento'})).toBeVisible();await expect(panel.getByRole('group',{name:'Composição estimada do plano consultado'})).toContainText('200');
 const instructions=panel.getByText('Como pesar e consultar este plano',{exact:true});await instructions.focus();await page.keyboard.press('Enter');await expect(panel.getByText('Pesos depois de cozinhar. Sem consumo declarado.',{exact:true})).toBeVisible();await page.keyboard.press('Enter');const choice=panel.getByRole('combobox',{name:'Opção para refeição fictícia'});await choice.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await expect(panel.getByRole('group',{name:'Composição estimada do plano consultado'})).toContainText('100');expect(s.writes()).toBe(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);await page.screenshot({path:`.aura-integration/personal-plan-${width}.png`,fullPage:true});
 await page.getByRole('button',{name:'Nutrição privada',exact:true}).click();await page.getByLabel('Nome do alimento',{exact:true}).fill('Rascunho fictício preservado');await page.getByRole('button',{name:'O meu plano',exact:true}).click();await page.getByRole('button',{name:'Nutrição privada',exact:true}).click();await expect(page.getByLabel('Nome do alimento',{exact:true})).toHaveValue('Rascunho fictício preservado');
});
test('revoked plan clears its contents on refresh without presenting fixtures',async({page})=>{const s=await setup(page),panel=page.getByRole('region',{name:'O meu plano alimentar'});await expect(panel).toContainText('Plano fictício de acompanhamento');s.revoke();await panel.getByRole('button',{name:'Atualizar plano'}).click();await expect(panel.getByRole('alert')).toContainText('Sem acesso');await expect(panel).not.toContainText('Alimento fictício cozinhado');});
test('denied plan explains recent MFA without promising permissions and authorized retry clears the recovery hint',async({page})=>{const s=await setup(page,{deny:true}),panel=page.getByRole('region',{name:'O meu plano alimentar'});await expect(panel.getByRole('link',{name:'Confirmar novamente o segundo fator'})).toHaveAttribute('href','/seguranca');await expect(panel).toContainText('confirmar o segundo fator não atribui novas permissões');await expect(panel).not.toContainText('Alimento fictício cozinhado');s.restore();await panel.getByRole('button',{name:'Atualizar plano'}).click();await expect(panel).toContainText('Plano fictício de acompanhamento');await expect(panel.getByRole('link',{name:'Confirmar novamente o segundo fator'})).toHaveCount(0);expect(s.writes()).toBe(0);});
test('late plan from A is ignored after choosing B',async({page})=>{const s=await setup(page,{two:true,late:true});await expect.poll(()=>s.started()).toBe(true);await page.getByRole('combobox',{name:'Acompanhamento',exact:true}).selectOption(D);const panel=page.getByRole('region',{name:'O meu plano alimentar'});await expect(panel).toContainText('Plano fictício exclusivo de B');s.release();await expect.poll(()=>s.settled()).toBe(true);await expect(page.getByRole('heading',{name:'Conta fictícia B'})).toBeVisible();await expect(panel).not.toContainText('Plano fictício de acompanhamento');await expect(panel.getByRole('alert')).toHaveCount(0);});
test('plan export refuses truncated immutable history and creates no download',async({page})=>{await setup(page);const p=plan();let downloads=0;page.on('download',()=>downloads++);await page.route('**/rpc/aura_student_nutrition_plan_export',r=>reply(r,{format:'aura.private-plan.v1',complete:true,scope:p.scope,count:1,versions:[{revision:2,status:p.status,recordedAt:p.recordedAt,sourceLabel:p.sourceLabel,body:p.body,reason:'Versão fictícia'}],sha256:'a'.repeat(64)}));const panel=page.getByRole('region',{name:'O meu plano alimentar'});await panel.getByRole('button',{name:'Exportar plano e versões'}).click();await expect(panel.getByRole('alert')).toContainText('Nenhum ficheiro parcial');expect(downloads).toBe(0);});
test('mobile plan edit and feedback save once, keep original draft across tabs and protect logout',async({page})=>{
 await page.setViewportSize({width:360,height:900});await setup(page);let current=plan(),writes=0;await page.route('**/rpc/aura_student_nutrition_plan_read',r=>reply(r,current));
 await page.route('**/rpc/aura_student_nutrition_plan_change',r=>{writes++;const c=r.request().postDataJSON().p_command;if(c.operation==='revise')current={...current,revision:current.revision+1,body:c.body,sourceLabel:'Ajuste pessoal'};return reply(r,{requestId:c.requestId,kind:c.operation,planRevision:current.revision,entryRevision:writes,replayed:false});});
 const panel=page.getByRole('region',{name:'O meu plano alimentar'});await panel.getByRole('button',{name:'Editar o meu plano',exact:true}).click();const form=panel.getByRole('form',{name:'Editar o meu plano'});await form.getByText('Editar Refeição fictícia',{exact:true}).click();await form.getByLabel('Quantidade (g)',{exact:true}).first().fill('175');await form.getByLabel('Motivo do ajuste').fill('Porção fictícia ajustada');
 await page.getByRole('button',{name:'Nutrição privada',exact:true}).click();await page.getByRole('button',{name:'O meu plano',exact:true}).click();await expect(form.getByLabel('Quantidade (g)',{exact:true}).first()).toHaveValue('175');
 let confirm=false;page.once('dialog',async d=>{confirm=true;await d.dismiss();});await page.getByRole('button',{name:'Terminar sessão',exact:true}).click();await expect.poll(()=>confirm).toBe(true);await expect(form).toBeVisible();await form.getByRole('button',{name:'Guardar ajustes do plano'}).click();await expect(panel).toContainText('Plano guardado · versão 2');await expect(form).toHaveCount(0);await expect(panel.getByRole('group',{name:'Composição estimada do plano consultado'})).toContainText('350');
 await panel.getByLabel('O meu feedback',{exact:true}).fill('Feedback fictício de saciedade');await panel.getByRole('button',{name:'Guardar feedback privado'}).click();await expect(panel).toContainText('Feedback guardado');await expect(panel.getByLabel('O meu feedback',{exact:true})).toHaveValue('');expect(writes).toBe(2);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);await page.screenshot({path:'.aura-integration/personal-plan-edit-mobile.png',fullPage:true});
});
test('plan revision conflict preserves edit; uncertain feedback blocks retry and departure until matching receipt',async({page})=>{
 await setup(page);const panel=page.getByRole('region',{name:'O meu plano alimentar'});await panel.getByRole('button',{name:'Editar o meu plano',exact:true}).click();const form=panel.getByRole('form',{name:'Editar o meu plano'});await form.getByLabel('Título do plano').fill('Rascunho fictício a preservar');await form.getByLabel('Motivo do ajuste').fill('Ajuste concorrente fictício');await page.route('**/rpc/aura_student_nutrition_plan_change',r=>reply(r,{code:'PT409'},409));await form.getByRole('button',{name:'Guardar ajustes do plano'}).click();await expect(panel).toContainText('O teu rascunho foi preservado');await expect(form.getByLabel('Título do plano')).toHaveValue('Rascunho fictício a preservar');
 let req=null,writes=0;await page.route('**/rpc/aura_student_nutrition_plan_change',r=>{writes++;req=r.request().postDataJSON().p_command;return r.abort();});await panel.getByLabel('O meu feedback',{exact:true}).fill('Feedback fictício após falha de rede');await panel.getByRole('button',{name:'Guardar feedback privado'}).click();await expect(panel.getByRole('heading',{name:'Resultado por confirmar'})).toBeVisible();await expect(panel.getByRole('button',{name:'Guardar feedback privado'})).toBeDisabled();await page.getByRole('button',{name:'Nutrição privada',exact:true}).click();await expect(panel).toBeVisible();await page.route('**/rpc/aura_student_nutrition_plan_change_status',r=>reply(r,{requestId:req.requestId,kind:'feedback',planRevision:1,entryRevision:1,replayed:true}));await panel.getByRole('button',{name:'Consultar recibo'}).click();await expect(panel).toContainText('Feedback guardado');await expect(form.getByLabel('Título do plano')).toHaveValue('Rascunho fictício a preservar');expect(writes).toBe(1);
});
test('revocation during a plan save preserves draft and never reports success',async({page})=>{
 await setup(page);const panel=page.getByRole('region',{name:'O meu plano alimentar'});await panel.getByRole('button',{name:'Editar o meu plano',exact:true}).click();const form=panel.getByRole('form',{name:'Editar o meu plano'});await form.getByLabel('Motivo do ajuste').fill('Rascunho fictício durante revogação');await page.route('**/rpc/aura_student_nutrition_plan_change',r=>reply(r,{code:'42501'},403));await form.getByRole('button',{name:'Guardar ajustes do plano'}).click();await expect(panel).toContainText('Acesso recusado');await expect(form.getByLabel('Motivo do ajuste')).toHaveValue('Rascunho fictício durante revogação');await expect(panel).not.toContainText('Plano guardado ·');
});

test('copy exact selected plan option into a clean diary draft; no automatic consumption or overwrite',async({page})=>{
 test.skip(process.env.NEXT_PUBLIC_AURA_RECIPE_PREVIEW!=='1','Opt-in draft copy');
 const s=await setup(page);await page.getByRole('button',{name:'Nutrição privada',exact:true}).click();
 const diary=page.getByRole('region',{name:'Nutrição persistente'});
 await diary.getByText('Usar uma refeição do meu plano como base',{exact:true}).click();
 await expect(diary.getByLabel('Refeição do plano')).toBeVisible(); // loads when opened
 await diary.getByLabel('Refeição do plano').selectOption(M);await diary.getByLabel('Opção a copiar').selectOption(ALT);
 await expect(diary.getByText('Alimento fictício cozinhado · 50 g',{exact:true})).toBeVisible();expect(s.writes()).toBe(0);
 await diary.getByRole('button',{name:'Copiar para rascunho'}).click();
 await expect(diary.getByRole('heading',{name:'Registar refeição',exact:true})).toBeFocused();
 await expect(diary.getByLabel('Quantidade (g)',{exact:true})).toHaveValue('50');await expect(diary.getByLabel('Hidratos (g) por 100 g',{exact:true})).toHaveValue('');expect(s.writes()).toBe(0);
 await expect(diary.getByText('Usar uma refeição do meu plano como base',{exact:true})).toHaveCount(0);
 await diary.getByLabel('Quantidade (g)',{exact:true}).fill('40');expect(s.writes()).toBe(0);
 // Explicit save only, route captures edited value in this fixture.
 let written=0;await page.route('**/rpc/aura_student_nutrition_meal_save',r=>{const c=r.request().postDataJSON().p_command;expect(c.items[0].quantity.amount).toBe(40);expect(c.items[0].composition.nutrients.carbs).toBeNull();written++;return reply(r,{mealId:'00000000-0000-0000-0000-000000009100',revision:1,replayed:false});});
 await diary.getByRole('button',{name:'Guardar refeição',exact:true}).click();await expect.poll(()=>written).toBe(1);
});

test('private plan copy clears closed preview, refuses changed plan on recheck and remains usable at 320px',async({page})=>{
 test.skip(process.env.NEXT_PUBLIC_AURA_RECIPE_PREVIEW!=='1','Opt-in draft copy');
 await page.setViewportSize({width:320,height:900});const s=await setup(page);
 await page.getByRole('button',{name:'Nutrição privada',exact:true}).click();
 const diary=page.getByRole('region',{name:'Nutrição persistente'}),summary=diary.getByText('Usar uma refeição do meu plano como base',{exact:true});
 await summary.focus();await page.keyboard.press('Enter');await expect(diary.getByLabel('Refeição do plano')).toBeVisible();
 await diary.getByLabel('Refeição do plano').selectOption(M);await diary.getByLabel('Opção a copiar').selectOption(ALT);
 await expect(diary.getByText('Alimento fictício cozinhado · 50 g',{exact:true})).toBeVisible();
 await summary.click();await expect(diary.getByText('Alimento fictício cozinhado · 50 g',{exact:true})).toHaveCount(0);
 await summary.click();await expect(diary.getByLabel('Refeição do plano')).toHaveValue('');
 await diary.getByLabel('Refeição do plano').selectOption(M);await diary.getByLabel('Opção a copiar').selectOption(ALT);
 await page.route('**/rpc/aura_student_nutrition_plan_read',r=>reply(r,{...plan(),revision:2}));
 await diary.getByRole('button',{name:'Copiar para rascunho'}).click();
 await expect(diary).toContainText('nada foi copiado');await expect(diary.getByLabel('Nome do alimento',{exact:true})).toHaveValue('');
 expect(s.writes()).toBe(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 const heading=diary.getByRole('heading',{name:'Registar refeição',exact:true});
 await expect(heading).toBeVisible();
 expect(await heading.evaluate(h=>!!(h.compareDocumentPosition(h.closest('section').querySelector('.tablewrap'))&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
});
