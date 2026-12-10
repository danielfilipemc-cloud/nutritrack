const {test,expect}=require('@playwright/test');
const {fixture,A,C,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_PRIVACY_REQUESTS==='1';
const cid='00000000-0000-0000-0000-000000000701',subject='00000000-0000-0000-0000-000000000004',stamp=today+'T10:00:00Z';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
async function mock(page,manager=false){
 await fixture(page);let item=manager?{id:cid,organizationId:A,kind:'erasure',status:'requested',revision:1,blockReason:null,outcome:null,createdAt:stamp,updatedAt:stamp,subjectId:subject,reference:null}:null,events=manager?[{revision:1,operation:'create',recordedAt:stamp}]:[],allowed=true;
 await page.route('**/rest/v1/client_users**',r=>reply(r,[]));
 await page.route('**/rpc/aura_privacy_case*_v1',async r=>{
  const a=r.request().postDataJSON();expect(a.u).toBe(U);
  if(!allowed)return reply(r,{code:'42501'},403);
  const name=new URL(r.request().url()).pathname.split('/').at(-1);
  if(name==='aura_privacy_cases_read_v1'){expect(a.o).toBe(manager?A:null);const selected=a.selected===item?.id?item:null;return reply(r,{organizationId:manager?A:null,organizations:manager?[]:[{id:A,name:'Estabelecimento fictício'}],items:item?[item]:[],nextCursor:null,selected,events:selected?events:[]});}
  expect(a.o).toBe(A);expect(a.manager).toBe(manager);expect(a.expected).toBe(item?.revision??0);
  if(a.op==='create'){item={id:a.cid,organizationId:A,kind:a.b.kind,status:'requested',revision:1,blockReason:null,outcome:null,createdAt:stamp,updatedAt:stamp,subjectId:null,reference:null};}
  else if(a.op==='withdraw'){item.status='withdrawn';item.revision++;}
  else if(a.op==='review'){item.status='in_review';item.blockReason=null;item.revision++;}
  else if(a.op==='block'){item.status='blocked';item.blockReason=a.b.reason;item.revision++;}
  else if(a.op==='respond'){item.status='responded';item.outcome=a.b.outcome;item.reference=a.b.reference;item.revision++;}
  else return reply(r,{code:'22023'},400);
  events.push({revision:item.revision,operation:a.op,recordedAt:stamp});return reply(r,{id:a.cid,requestId:a.rid,revision:item.revision,replayed:false});
 });
 return {deny(){allowed=false;}};
}
test('Assisted privacy routes disabled by default',async({page})=>{
 test.skip(enabled,'Default-off build only');await page.goto('/aluno/privacidade/pedidos');await expect(page.getByRole('heading',{name:'Pedidos de privacidade indisponíveis'})).toBeVisible();await page.goto('/negocio/privacidade');await expect(page.getByRole('heading',{name:'Pedidos de privacidade indisponíveis'})).toBeVisible();
});
test('Former participant creates and withdraws a request without deletion',async({page})=>{
 test.skip(!enabled,'Explicit privacy fixture build only');await mock(page);await page.setViewportSize({width:320,height:900});await page.goto('/aluno/privacidade/pedidos');
 const view=page.getByRole('region',{name:'Pedidos assistidos de privacidade'});
 await view.getByRole('combobox',{name:'Estabelecimento do pedido'}).selectOption(A);await view.getByRole('combobox',{name:'Tipo de pedido'}).selectOption('erasure');
 page.once('dialog',d=>d.accept());await view.getByRole('button',{name:'Registar pedido',exact:true}).click();
 await expect(view.getByRole('heading',{name:'Eliminação de dados — Recebido'})).toBeVisible();
 page.once('dialog',d=>d.accept());await view.getByRole('button',{name:'Retirar pedido',exact:true}).click();
 await expect(view.getByRole('heading',{name:'Eliminação de dados — Retirado'})).toBeVisible();
 await expect(view.getByRole('button',{name:'Retirar pedido',exact:true})).toHaveCount(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
});
test('Owner reviews and records external response; revoked access removes queue',async({page})=>{
 test.skip(!enabled,'Explicit privacy fixture build only');const f=await mock(page,true);await page.goto('/negocio/privacidade?org='+A);
 const view=page.getByRole('region',{name:'Pedidos assistidos de privacidade'});
 await view.getByRole('button',{name:'Consultar pedido 000701'}).click();page.once('dialog',d=>d.accept());await view.getByRole('button',{name:'Iniciar análise'}).click();
 await view.getByLabel('Referência externa (sem dados pessoais)').fill('case_123');await view.getByLabel('Resultado declarado').selectOption('partial');
 page.once('dialog',d=>d.accept());await view.getByRole('button',{name:'Registar resposta'}).click();
 await expect(view.getByRole('heading',{name:'Eliminação de dados — Resposta registada'})).toBeVisible();await expect(view.getByText('Este estado não comprova', {exact:false})).toBeVisible();
 f.deny();await view.getByRole('button',{name:'Atualizar pedidos'}).click();await expect(view.getByRole('alert').filter({hasText:'Pedidos indisponíveis'})).toBeVisible();await expect(view.getByText('case_123',{exact:false})).toHaveCount(0);
});
