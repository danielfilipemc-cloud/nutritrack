const {test,expect}=require('@playwright/test');
const {fixture,A,B,C,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_PROFESSIONAL_360==='1';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
test('professional 360 disabled in normal build',async({page})=>{
 test.skip(enabled,'Default-off build only');await page.goto('/360');await expect(page.getByRole('heading',{name:'AURA 360 indisponível'})).toBeVisible();
});
test('professional 360 authorized portfolio, local priority filter, literal search and late access denial',async({page})=>{
 test.skip(!enabled,'Explicit 360 fixture build only');await fixture(page);await page.setViewportSize({width:320,height:900});
 let allowed=true;const calls=[];
 await page.route('**/rpc/aura_professional_360_v1',async r=>{
  const a=r.request().postDataJSON();calls.push(a);expect(a.p_expected_user).toBe(U);
  if(!allowed)return reply(r,{code:'42501'},403);
  const items=a.p_org===A&&a.p_search!=='%'?[{id:C,name:'Aluno Fictício A',assessment:null,followup:{nextReview:today,activeGoals:1,overdueGoals:0},training:{publishedPlans:1,unreviewedExecutions:2},nutrition:false,schedule:false}]:[];
  return reply(r,{organizationId:a.p_org,day:today,items,nextCursor:null});
 });
 await page.goto('/360?org='+A);
 const portfolio=page.getByRole('region',{name:'Carteira de alunos',exact:true});await expect(portfolio.getByRole('heading',{name:'Aluno Fictício A',exact:true})).toBeVisible();
 const card=portfolio.locator('article').filter({hasText:'Aluno Fictício A'});await expect(card).toContainText('2 execuções por rever');await expect(card).toContainText('Sem acesso');await expect(card.getByRole('link',{name:'Avaliações',exact:true})).toHaveCount(0);await expect(card.getByRole('link',{name:'Nutrição',exact:true})).toHaveCount(0);
 await portfolio.getByLabel('Mostrar apenas prioridades desta página').check();await expect(card).toBeVisible();
 await portfolio.getByLabel('Pesquisar aluno na carteira').fill('%');await portfolio.getByRole('button',{name:'Pesquisar carteira'}).click();await expect(portfolio.getByText('Sem prioridades identificadas nesta página.')).toBeVisible();
 expect(calls.at(-1).p_search).toBe('%');
 await portfolio.getByLabel('Pesquisar aluno na carteira').fill('');await portfolio.getByRole('button',{name:'Pesquisar carteira'}).click();await expect(card).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 await page.getByRole('combobox',{name:/^Estabelecimento/}).selectOption(B);await expect(portfolio.getByText('Sem prioridades identificadas nesta página.').or(portfolio.getByText('Sem alunos para esta pesquisa e permissões.'))).toBeVisible();await expect(card).toHaveCount(0);
 await page.getByRole('combobox',{name:/^Estabelecimento/}).selectOption(A);await expect(card).toBeVisible();
 allowed=false;await page.getByRole('button',{name:'Atualizar carteira e permissões'}).click();await expect(portfolio.getByRole('alert')).toContainText('Carteira indisponível');await expect(card).toHaveCount(0);
});
