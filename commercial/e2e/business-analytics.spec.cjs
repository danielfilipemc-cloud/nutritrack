const {test,expect}=require('@playwright/test');
const {fixture,A,B,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_ANALYTICS==='1';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
function plus(day,n){const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function page(org,days){
 const own=org===A,from=plus(today,1-days),n=own?days===30?2:3:0;
 const buckets=Array.from({length:Math.ceil(days/7)},(_,i)=>({from:plus(from,i*7),to:plus(from,Math.min(i*7+6,days-1)),leads:i===0?n:0,starts:i===0&&own?2:0,cancellations:0,activeClients:own?1:0,receivedCents:i===0&&own?2000:0}));
 return {organizationId:org,day:today,from,days,cohort:{total:n,new:own&&days===90?1:0,contacted:0,proposal:0,won:own?1:0,lost:own?1:0,sources:{referral:own?1:0,website:own?1:0,social:own&&days===90?1:0,'walk-in':0,other:0},losses:{price:own?1:0,timing:0,fit:0,'no-response':0,withdrawn:0,other:0}},membership:{activeClients:own?1:0,activeAgreements:own?2:0,starts:own?2:0,cancellations:0,eligibleRenewals:own?2:0,renewed:own?1:0},finance:{assessedCents:own?4900:0,receivedCents:own?3000:0,outstandingCents:own?1900:0,overdueCents:own?1900:0,periodReceivedCents:own?2000:0},buckets};
}
test('Analytics route is disabled by default',async({page})=>{
 test.skip(enabled,'Default-off build only');await page.goto('/negocio/analytics');await expect(page.getByRole('heading',{name:'Indicadores indisponíveis'})).toBeVisible();
});
test('Analytics owner sees accurate cohort, distinct clients, financial totals and date buckets on mobile',async({page:browser})=>{
 test.skip(!enabled,'Explicit Analytics fixture build only');await fixture(browser);await browser.setViewportSize({width:320,height:900});let allowed=true;
 await browser.route('**/rpc/aura_analytics_business_v1',r=>{const a=r.request().postDataJSON();expect(a.u).toBe(U);expect(a.o).toBe(A);expect([30,90]).toContain(a.days);return allowed?reply(r,page(a.o,a.days)):reply(r,{code:'42501'},403);});
 await browser.goto('/negocio/analytics?org='+A);
 const crm=browser.getByRole('region',{name:'Aquisição e conversão'}),members=browser.getByRole('region',{name:'Adesões e continuidade'}),finance=browser.getByRole('region',{name:'Indicadores de recebimentos'});
 await expect(crm.locator('.aura-business-stat').filter({hasText:'Ganhos / total da coorte'})).toContainText('50');
 await expect(members.locator('.aura-business-stat').filter({hasText:'Clientes únicos com adesão ativa hoje'})).toContainText('1');
 await expect(members.locator('.aura-business-stat').filter({hasText:'Adesões ativas hoje'})).toContainText('2');
 await expect(finance.locator('.aura-business-stat').filter({hasText:'Recebimentos válidos no período'})).toContainText('20,00');
 await expect(crm.getByRole('region',{name:'Novas oportunidades por intervalo'}).locator('.aura-analytics-bar')).toHaveCount(5);
 await browser.getByRole('combobox',{name:'Período de análise'}).selectOption('90');
 await expect(crm.locator('.aura-business-stat').filter({hasText:'Ganhos / total da coorte'})).toContainText('33,3');
 await expect(crm.getByRole('region',{name:'Novas oportunidades por intervalo'}).locator('.aura-analytics-bar')).toHaveCount(13);
 expect(await browser.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 allowed=false;await browser.getByRole('button',{name:'Atualizar indicadores'}).click();await expect(browser.getByRole('alert').filter({hasText:'Indicadores comerciais indisponíveis'})).toBeVisible();await expect(finance).toHaveCount(0);
});
test('Analytics admin tenant switch clears preceding aggregate and zero denominator is not a percent',async({page:browser})=>{
 test.skip(!enabled,'Explicit Analytics fixture build only');await fixture(browser,{role:'admin'});
 await browser.route('**/rpc/aura_analytics_business_v1',r=>{const a=r.request().postDataJSON();expect(a.u).toBe(U);expect([A,B]).toContain(a.o);return reply(r,page(a.o,a.days));});
 await browser.goto('/negocio/analytics?org='+A);
 const crm=browser.getByRole('region',{name:'Aquisição e conversão'});
 await expect(crm.locator('.aura-business-stat').filter({hasText:'Ganhos / total da coorte'})).toContainText('50');
 await browser.getByRole('combobox',{name:/^Estabelecimento/}).selectOption(B);
 await expect(crm.locator('.aura-business-stat').filter({hasText:'Ganhos / total da coorte'})).toContainText('Sem base de cálculo');
 await expect(crm.locator('.aura-business-stat').filter({hasText:'Oportunidades registadas'})).toContainText('0');
});
