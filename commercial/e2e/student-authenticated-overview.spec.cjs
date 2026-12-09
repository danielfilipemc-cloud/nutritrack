const {test,expect}=require('@playwright/test');
const {fixture,A,B,C,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_AUTHENTICATED_OVERVIEW==='1';
const D='00000000-0000-0000-0000-000000000200';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
const link=(org=A,client=C)=>({organization_id:org,client_id:client,user_id:U,revoked_at:null});
const good={mode:'recent',satisfied:true,sessionExpiresAt:null,reason:'none',maximumDays:null};
const path='/aluno/acompanhamento';
async function setup(page){
 await fixture(page);
 await page.route('**/rest/v1/client_users**',r=>reply(r,[link()]));
 await page.route('**/rpc/aura_student_session_requirement',r=>reply(r,good));
 await page.route('**/rpc/aura_student_nutrition_diary',r=>reply(r,{meals:[],nextCursor:null}));
 await page.route('**/rpc/aura_student_assessments',r=>reply(r,[{id:D,assessed_on:today,weight_kg:80,height_cm:175,waist_cm:null}]));
}
test('disabled overview never calls Auth or personal reads from this route',async({page})=>{
 test.skip(enabled,'Default-off build only');
 let reads=0;
 await page.route('**/rest/v1/**',r=>{reads++;return reply(r,[]);});
 await page.goto(path);
 await expect(page.getByRole('heading',{name:'Acompanhamento indisponível'})).toBeVisible();
 expect(reads).toBe(0);
});
test('verified linked account sees independently scoped published summary and no private module fallback',async({page})=>{
 test.skip(!enabled,'Explicit overview fixture build only');
 await page.setViewportSize({width:320,height:900});await setup(page);
 const calls=[];page.on('request',r=>{const url=new URL(r.url());if(url.pathname.includes('/rpc/'))calls.push({name:url.pathname.split('/').at(-1),args:r.postDataJSON()});});
 await page.goto(path);
 const summary=page.getByRole('region',{name:'Resumo pessoal autenticado'});
 await expect(summary).toContainText('80 kg');await expect(summary).toContainText('Sem refeições registadas hoje.');
 if(process.env.NEXT_PUBLIC_AURA_CONNECTED_STUDENT==='1')await expect(summary.getByRole('link',{name:'Abrir treino, recuperação e evolução'})).toBeVisible();else await expect(summary).toContainText('Treino, recuperação e evolução integrada ainda não estão disponíveis');
 expect(calls.filter(c=>c.name==='aura_student_session_requirement').length).toBeGreaterThanOrEqual(2);
 expect(calls.filter(c=>['aura_student_nutrition_diary','aura_student_assessments'].includes(c.name)).every(c=>c.args.p_org===A&&c.args.p_client===C)).toBe(true);
 expect(calls.every(c=>['aura_student_session_requirement','aura_student_nutrition_diary','aura_student_assessments'].includes(c.name))).toBe(true);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 await page.route('**/rpc/aura_student_nutrition_diary',r=>reply(r,{code:'42501'},403));
 await page.getByRole('button',{name:'Atualizar acompanhamento'}).click();
 await expect(summary).toContainText('Nutrição indisponível neste momento.');await expect(summary).toContainText('80 kg');
 await page.route('**/rpc/aura_student_session_requirement',r=>reply(r,{...good,satisfied:false,reason:'mfa-required'}));
 await page.getByRole('button',{name:'Atualizar acompanhamento'}).click();
 await expect(page.getByRole('alert').filter({hasText:'Não foi possível confirmar o acesso.'})).toBeVisible();
 await expect(summary).toHaveCount(0);await expect(page.getByText('80 kg',{exact:true})).toHaveCount(0);
});
test('revocation during a read suppresses successful data and foreign scope is never inferred',async({page})=>{
 test.skip(!enabled,'Explicit overview fixture build only');
 await setup(page);let linked=true;
 await page.route('**/rest/v1/client_users**',r=>reply(r,linked?[link()]:[]));
 await page.route('**/rpc/aura_student_assessments',r=>{linked=false;return reply(r,[{id:D,assessed_on:today,weight_kg:80,height_cm:175,waist_cm:null}]);});
 await page.goto(path);
 await expect(page.getByRole('alert').filter({hasText:'Não foi possível confirmar o acesso.'})).toBeVisible();
 await expect(page.getByRole('region',{name:'Resumo pessoal autenticado'})).toHaveCount(0);
 await expect(page.getByText('80 kg',{exact:true})).toHaveCount(0);
});
test('multiple establishments require an explicit full-scope selection',async({page})=>{
 test.skip(!enabled,'Explicit overview fixture build only');
 await setup(page);await page.route('**/rest/v1/client_users**',r=>reply(r,[link(A,C),link(B,D)]));
 let reads=0;await page.route('**/rpc/aura_student_assessments',r=>{reads++;const scope=r.request().postDataJSON();expect(scope.p_org).toBe(B);expect(scope.p_client).toBe(D);return reply(r,[]);});
 await page.goto(path);
 await expect(page.getByText('Seleciona o acompanhamento a consultar.')).toBeVisible();expect(reads).toBe(0);
 await page.getByRole('combobox',{name:'Acompanhamento'}).selectOption(B+':'+D);
 await expect(page.getByRole('region',{name:'Resumo pessoal autenticado'})).toContainText('Sem avaliações publicadas.');
 expect(reads).toBeGreaterThan(0);
});
