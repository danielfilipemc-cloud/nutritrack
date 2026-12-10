const {test,expect}=require('@playwright/test');
const {fixture,A,C,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_FINANCE==='1';
const sid='00000000-0000-0000-0000-000000000700',aid='00000000-0000-0000-0000-000000000701';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
function nextMonth(start){const [y,m,d]=start.split('-').map(Number);return new Date(Date.UTC(y,m,Math.min(d,new Date(Date.UTC(y,m+1,0)).getUTCDate()))).toISOString().slice(0,10);}
async function mock(page,role='owner'){
 await fixture(page,{role});let obligation=null,entries=[],allowed=true;
 await page.route('**/rpc/aura_finance_*_v1',async r=>{
  const a=r.request().postDataJSON();expect(a.u).toBe(U);expect(a.o).toBe(A);
  if(!allowed)return reply(r,{code:'42501'},403);
  const name=new URL(r.request().url()).pathname.split('/').at(-1);
  if(name==='aura_finance_read_v1'){
   const net=entries.reduce((s,x)=>s+x.amountCents,0),assessed=obligation&&!obligation.voided?4900:0;
   return reply(r,{business:{organizationId:A,day:today,canManage:role==='owner',services:[{id:sid,name:'Serviço fictício',priceCents:6900,months:1,active:true,revision:2}],clients:[{id:C,name:'Aluno Fictício A',archived:false}],nextClient:null,selectedClient:a.client,agreements:a.client===C?[{id:aid,clientId:C,serviceId:sid,serviceName:'Serviço fictício',priceCents:4900,months:1,startsOn:today,endsBefore:nextMonth(today),cancelled:false,revision:1}]:[],summary:{active:1,scheduled:0,expired:0,cancelled:0,contractedCents:4900,renewals:0}},obligations:a.client===C&&obligation?[{...obligation,receivedCents:net}]:[],selectedAgreement:a.agreement,entries:a.agreement===aid?entries:[],summary:{assessedCents:assessed,receivedCents:net,outstandingCents:assessed-net,overdueCents:0,unassessed:obligation?0:1}});
  }
  expect(role).toBe('owner');expect(a.aid).toBe(aid);expect(a.expected).toBe(obligation?.revision??0);
  if(a.op==='open'){obligation={agreementId:aid,amountCents:4900,dueOn:a.b.dueOn,revision:1,voided:false};}
  else if(a.op==='receipt'){entries.push({id:a.rid,seq:a.expected+1,kind:'receipt',amountCents:a.b.amountCents,receivedOn:a.b.receivedOn,method:a.b.method,reverses:null,reason:null,recordedAt:today+'T10:00:00Z'});obligation.revision++;}
  else if(a.op==='reverse'){const entry=entries.find(x=>x.id===a.b.entryId);entries.push({id:a.rid,seq:a.expected+1,kind:'reverse',amountCents:-entry.amountCents,receivedOn:null,method:null,reverses:entry.id,reason:a.b.reason,recordedAt:today+'T11:00:00Z'});obligation.revision++;}
  else return reply(r,{code:'22023'},400);
  return reply(r,{agreementId:aid,requestId:a.rid,revision:a.expected+1,replayed:false});
 });
 return {deny(){allowed=false;}};
}
test('Finance route disabled by default',async({page})=>{
 test.skip(enabled,'Default-off build only');await page.goto('/negocio/financas');await expect(page.getByRole('heading',{name:'Finanças indisponíveis'})).toBeVisible();
});
test('Finance explicit obligation, partial receipt and correction on mobile',async({page})=>{
 test.skip(!enabled,'Explicit finance fixture build only');test.setTimeout(60000);const f=await mock(page);await page.setViewportSize({width:320,height:900});await page.goto('/negocio/financas?org='+A);
 const area=page.getByRole('region',{name:'Registos por adesão'}),summary=page.getByRole('region',{name:'Indicadores financeiros'});
 await area.getByRole('combobox',{name:'Cliente',exact:true}).selectOption(C);
 await area.getByRole('combobox',{name:'Adesão',exact:true}).selectOption(aid);
 await expect(area.getByText('Uma adesão não é automaticamente uma dívida.',{exact:false})).toBeVisible();
 page.once('dialog',d=>d.accept());await area.getByRole('button',{name:'Registar valor a receber'}).click();
 await area.getByLabel('Montante recebido (€)',{exact:true}).fill('20');
 await area.getByRole('combobox',{name:'Meio de pagamento'}).selectOption('mbway');
 page.once('dialog',d=>d.accept());await area.getByRole('button',{name:'Registar recebimento'}).click();
 await expect(area.getByText('Por receber: 29,00',{exact:false})).toBeVisible();
 await expect(summary.getByText('29,00',{exact:false})).toBeVisible();
 await area.getByRole('button',{name:'Corrigir movimento 2'}).click();await area.getByLabel('Motivo da correção',{exact:true}).fill('Registo incorreto');
 page.once('dialog',d=>d.accept());await area.getByRole('button',{name:'Confirmar correção'}).click();
 await expect(area.getByText('Correção de registo',{exact:false})).toBeVisible();
 await expect(area.getByText('Por receber: 49,00',{exact:false})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 f.deny();await page.getByRole('button',{name:'Atualizar finanças'}).click();await expect(page.getByRole('alert').filter({hasText:'Finanças indisponíveis'})).toBeVisible();await expect(area).toHaveCount(0);
});
test('Finance admin cannot constitute or alter obligations',async({page})=>{
 test.skip(!enabled,'Explicit finance fixture build only');await mock(page,'admin');await page.goto('/negocio/financas?org='+A);
 const area=page.getByRole('region',{name:'Registos por adesão'});
 await area.getByRole('combobox',{name:'Cliente',exact:true}).selectOption(C);await area.getByRole('combobox',{name:'Adesão',exact:true}).selectOption(aid);
 await expect(area.getByText('Uma adesão não é automaticamente uma dívida.',{exact:false})).toBeVisible();
 await expect(area.getByRole('button',{name:'Registar valor a receber'})).toHaveCount(0);
});
