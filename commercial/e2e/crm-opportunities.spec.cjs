const {test,expect}=require('@playwright/test');
const {fixture,A,C,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_CRM==='1';
const sid='00000000-0000-0000-0000-000000000700',aid='00000000-0000-0000-0000-000000000701';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
function nextMonth(start){const [y,m,d]=start.split('-').map(Number);return new Date(Date.UTC(y,m,Math.min(d,new Date(Date.UTC(y,m+1,0)).getUTCDate()))).toISOString().slice(0,10);}
async function mock(page,role='owner'){
 await fixture(page,{role});let lead=null,events=[],allowed=true;
 const proposal={serviceId:sid,name:'Serviço fictício',serviceRevision:1,priceCents:4900,months:1};
 await page.route('**/rpc/aura_crm_*_v1',async r=>{
  const a=r.request().postDataJSON();expect(a.u).toBe(U);expect(a.o).toBe(A);
  if(!allowed)return reply(r,{code:'42501'},403);
  const name=new URL(r.request().url()).pathname.split('/').at(-1);
  if(name==='aura_crm_read_v1'){
   const summary={new:0,contacted:0,proposal:0,won:0,lost:0,due:0};if(lead){summary[lead.stage]=1;if(lead.followupOn&&!lead.stopped&&lead.followupOn<=today)summary.due=1;}
   const items=lead?[{...lead,contact:null}]:[];
   return reply(r,{business:{organizationId:A,day:today,canManage:role==='owner',services:[{id:sid,name:proposal.name,priceCents:4900,months:1,active:true,revision:1}],clients:[{id:C,name:'Aluno Fictício A',archived:false}],nextClient:null,selectedClient:a.client,agreements:a.client===C?[{id:aid,clientId:C,serviceId:sid,serviceName:proposal.name,priceCents:4900,months:1,startsOn:today,endsBefore:nextMonth(today),cancelled:false,revision:1}]:[],summary:{active:1,scheduled:0,expired:0,cancelled:0,contractedCents:4900,renewals:0}},items,nextCursor:null,selected:a.selected===lead?.id?lead:null,events:a.selected===lead?.id?events:[],summary});
  }
  expect(role).toBe('owner');expect(a.expected).toBe(lead?.revision??0);
  if(a.op==='create'){lead={id:a.lid,name:a.b.name,stage:'new',source:a.b.source,followupOn:null,stopped:false,revision:1,erased:false,createdAt:today+'T10:00:00Z',closedAt:null,proposal:null,lossReason:null,agreementId:null,contact:{channel:a.b.channel,value:a.b.contact}};}
  else if(a.op==='contact'){lead.stage='contacted';lead.revision++;}
  else if(a.op==='schedule'){lead.followupOn=a.b.day;lead.revision++;}
  else if(a.op==='proposal'){expect(a.b.serviceId).toBe(sid);expect(a.b.serviceRevision).toBe(1);lead.stage='proposal';lead.proposal=proposal;lead.revision++;}
  else if(a.op==='win'){expect(a.b.agreementId).toBe(aid);lead.stage='won';lead.agreementId=aid;lead.followupOn=null;lead.closedAt=today+'T11:00:00Z';lead.revision++;}
  else return reply(r,{code:'22023'},400);
  events.push({seq:lead.revision,operation:a.op,recordedAt:today+'T10:00:00Z'});
  return reply(r,{id:a.lid,requestId:a.rid,revision:a.expected+1,replayed:false});
 });
 return {deny(){allowed=false;}};
}
test('CRM route disabled by default',async({page})=>{
 test.skip(enabled,'Default-off build only');await page.goto('/negocio/crm');await expect(page.getByRole('heading',{name:'CRM indisponível'})).toBeVisible();
});
test('CRM owner registers prospect, schedules followup, records proposal and confirms existing agreement',async({page})=>{
 test.skip(!enabled,'Explicit CRM fixture build only');test.setTimeout(60000);const f=await mock(page);await page.setViewportSize({width:320,height:900});await page.goto('/negocio/crm?org='+A);
 const list=page.getByRole('region',{name:'Potenciais clientes'}),detail=page.getByRole('region',{name:'Detalhe da oportunidade'});
 await list.getByLabel('Nome',{exact:true}).fill('Contacto fictício');
 await list.getByLabel('Contacto',{exact:true}).fill('fixture@example.invalid');
 page.once('dialog',d=>d.accept());await list.getByRole('button',{name:'Guardar contacto'}).click();
 await expect(detail.getByText('fixture@example.invalid',{exact:false})).toBeVisible();await expect(list.getByText('fixture@example.invalid',{exact:false})).toHaveCount(0);
 page.once('dialog',d=>d.accept());await detail.getByRole('button',{name:'Registar primeiro contacto'}).click();
 await expect(detail.getByText('Contactado · Outro',{exact:true})).toBeVisible();
 page.once('dialog',d=>d.accept());await detail.getByRole('button',{name:'Guardar seguimento'}).click();
 await expect(detail.getByText('Data atual: '+today)).toBeVisible();
 await detail.getByRole('combobox',{name:'Serviço proposto'}).selectOption(sid);page.once('dialog',d=>d.accept());await detail.getByRole('button',{name:'Registar proposta'}).click();
 await expect(detail.getByText('Proposta registada:',{exact:false})).toBeVisible();
 await detail.getByRole('combobox',{name:'Cliente existente',exact:true}).selectOption(C);
 await detail.getByRole('combobox',{name:'Adesão correspondente'}).selectOption(aid);
 page.once('dialog',d=>d.accept());await detail.getByRole('button',{name:'Confirmar conversão'}).click();
 await expect(detail.getByText('Conversão associada a uma adesão existente.',{exact:false})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 f.deny();await page.getByRole('button',{name:'Atualizar CRM'}).click();await expect(page.getByRole('alert').filter({hasText:'CRM indisponível'})).toBeVisible();await expect(list).toHaveCount(0);
});
test('CRM administrator receives read-only commercial area',async({page})=>{
 test.skip(!enabled,'Explicit CRM fixture build only');await mock(page,'admin');await page.goto('/negocio/crm?org='+A);
 const list=page.getByRole('region',{name:'Potenciais clientes'});await expect(list).toContainText('Sem oportunidades nesta página.');await expect(list.getByRole('button',{name:'Guardar contacto'})).toHaveCount(0);
});
