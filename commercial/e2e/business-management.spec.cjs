const {test,expect}=require('@playwright/test');
const {fixture,A,B,C,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_BUSINESS_MANAGEMENT==='1';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
function end(start,months){const [y,m,d]=start.split('-').map(Number);return new Date(Date.UTC(y,m-1+months,Math.min(d,new Date(Date.UTC(y,m+months,0)).getUTCDate()))).toISOString().slice(0,10);}
async function mock(page,role='owner'){
 await fixture(page,{role});let services=[],agreements=[],allowed=true;
 const calls=[];
 await page.route('**/rpc/aura_business_*_v1',async r=>{
  const a=r.request().postDataJSON();expect(a.u).toBe(U);calls.push(a);
  if(!allowed)return reply(r,{code:'42501'},403);
  const name=new URL(r.request().url()).pathname.split('/').at(-1);
  if(name==='aura_business_read_v1'){
   const own=a.o===A,visible=own?agreements:[],active=visible.filter(x=>!x.cancelled&&x.startsOn<=today&&x.endsBefore>today);
   return reply(r,{organizationId:a.o,day:today,canManage:role==='owner',services:own?services.slice().sort((x,y)=>x.id.localeCompare(y.id)):[],clients:own?[{id:C,name:'Aluno Fictício A',archived:false}]:[],nextClient:null,selectedClient:a.client,agreements:visible.filter(x=>x.clientId===a.client).sort((x,y)=>y.startsOn.localeCompare(x.startsOn)||x.id.localeCompare(y.id)),summary:{active:active.length,scheduled:visible.filter(x=>!x.cancelled&&x.startsOn>today).length,expired:visible.filter(x=>!x.cancelled&&x.endsBefore<=today).length,cancelled:visible.filter(x=>x.cancelled).length,contractedCents:active.reduce((s,x)=>s+x.priceCents,0),renewals:0}});
  }
  expect(a.o).toBe(A);expect(role).toBe('owner');
  if(a.op==='service'){const old=services.find(x=>x.id===a.eid);expect(a.expected).toBe(old?.revision??0);services=services.filter(x=>x.id!==a.eid).concat({id:a.eid,...a.b,revision:a.expected+1});}
  else if(a.op==='agreement'){const s=services.find(x=>x.id===a.b.serviceId);expect(a.b.serviceRevision).toBe(s.revision);expect(a.b.clientId).toBe(C);agreements.push({id:a.eid,clientId:C,serviceId:s.id,serviceName:s.name,priceCents:s.priceCents,months:s.months,startsOn:a.b.startsOn,endsBefore:end(a.b.startsOn,s.months),cancelled:false,revision:1});}
  else if(a.op==='cancel'){const x=agreements.find(x=>x.id===a.eid);expect(a.expected).toBe(1);x.cancelled=true;x.revision=2;}
  else return reply(r,{code:'22023'},400);
  return reply(r,{id:a.eid,requestId:a.rid,revision:a.expected+1,replayed:false});
 });
 return {calls,deny(){allowed=false;},seed(){services=[{id:'00000000-0000-0000-0000-000000000700',name:'Serviço fictício',priceCents:4900,months:1,active:true,revision:1}];}};
}
test('Business route disabled by default',async({page})=>{
 test.skip(enabled,'Default-off build only');await page.goto('/negocio');await expect(page.getByRole('heading',{name:'Gestão comercial indisponível'})).toBeVisible();
});
test('Business owner creates service, preserves agreement price and prepares a renewal on mobile',async({page})=>{
 test.skip(!enabled,'Explicit business fixture build only');test.setTimeout(60000);
 const f=await mock(page);await page.setViewportSize({width:320,height:900});await page.goto('/negocio?org='+A);
 const svc=page.getByRole('region',{name:'Serviços comerciais'}),members=page.getByRole('region',{name:'Adesões comerciais'});
 await svc.getByLabel('Nome do serviço',{exact:true}).fill('Serviço fictício');
 await svc.getByLabel('Preço por período (€)',{exact:true}).fill('49,90');
 await svc.getByRole('button',{name:'Guardar serviço'}).click();await expect(svc.getByRole('button',{name:'Editar Serviço fictício'})).toBeVisible();
 await members.getByRole('combobox',{name:'Cliente',exact:true}).selectOption(C);
 const offer=f.calls.find(a=>a.op==='service').eid;
 await members.getByRole('combobox',{name:'Serviço',exact:true}).selectOption(offer);
 page.once('dialog',d=>d.accept());await members.getByRole('button',{name:'Registar adesão'}).click();
 const agreement=members.locator('article').filter({hasText:'Serviço fictício'});
 await expect(agreement).toContainText('49,90');
 await svc.getByRole('button',{name:'Editar Serviço fictício'}).click();await svc.getByLabel('Preço por período (€)',{exact:true}).fill('69,90');await svc.getByRole('button',{name:'Guardar serviço'}).click();
 await expect(svc.locator('article')).toContainText('69,90');await expect(agreement).toContainText('49,90');
 await members.getByRole('button',{name:'Preparar renovação'}).click();await expect(members.getByLabel('Início',{exact:true})).toHaveValue(end(today,1));
 await expect(members.getByText('As condições ficam preservadas nesta adesão.',{exact:false})).toContainText('69,90');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 f.deny();await page.getByRole('button',{name:'Atualizar gestão comercial'}).click();await expect(page.getByRole('alert').filter({hasText:'Gestão comercial indisponível'})).toBeVisible();await expect(svc).toHaveCount(0);
});
test('Business administrator has no write controls and establishment switch clears prior commercial data',async({page})=>{
 test.skip(!enabled,'Explicit business fixture build only');const f=await mock(page,'admin');f.seed();await page.goto('/negocio?org='+A);
 const svc=page.getByRole('region',{name:'Serviços comerciais'});await expect(svc).toContainText('Serviço fictício');await expect(svc.getByRole('button',{name:'Guardar serviço'})).toHaveCount(0);
 await page.getByRole('combobox',{name:/^Estabelecimento/}).selectOption(B);await expect(svc).toContainText('Sem serviços registados.');await expect(svc.getByText('Serviço fictício',{exact:true})).toHaveCount(0);
 expect(f.calls.every(a=>!a.op)).toBe(true);
});
