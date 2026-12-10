const {test,expect}=require('@playwright/test');
const {fixture,A,C,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_CHECKIN==='1',path='/aluno/acompanhamento/conectado',id='00000000-0000-0000-0000-000000000710';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
test('Check-in student voluntary partial answer, exact retry, reviewed feedback and revocation',async({page})=>{
 test.skip(!enabled,'Explicit Check-in fixture build only');test.setTimeout(60000);
 await fixture(page);await page.setViewportSize({width:320,height:900});
 let allowed=true,attempts=0,original,record={id,professionalLabel:'Synthetic coach',revision:1,state:'invited',opensOn:today,dueOn:today,answers:null,feedback:null,submittedAt:null,reviewedAt:null};
 await page.route('**/rest/v1/client_users**',r=>reply(r,allowed?[{organization_id:A,client_id:C,user_id:U,revoked_at:null}]:[]));
 await page.route('**/rpc/aura_student_session_requirement',r=>reply(r,{mode:'recent',satisfied:true,sessionExpiresAt:null,reason:'none',maximumDays:null}));
 await page.route('**/rpc/aura_student_training_plans_v1',r=>reply(r,{planIds:[],hasMore:false}));
 await page.route('**/rpc/aura_checkin_*_v1',async r=>{
  const a=r.request().postDataJSON();expect(a.o).toBe(A);expect(a.c).toBe(C);expect(a.u).toBe(U);expect(a.audience).toBe('student');
  const name=new URL(r.request().url()).pathname.split('/').at(-1);
  if(name==='aura_checkin_list_v1')return reply(r,{items:[record],recipient:null,nextCursor:null,day:today});
  if(name==='aura_checkin_action_v1'){expect(a.op).toBe('submit');attempts++;if(attempts===1){original=a;expect(a.b).toEqual({training:4,nutrition:null,energy:null,satisfaction:null,note:null});record={...record,state:'submitted',revision:2,answers:a.b,submittedAt:today+'T10:00:00Z'};return r.abort('failed');}expect(a).toEqual(original);return reply(r,{id,requestId:a.rid,revision:2,state:'submitted',replayed:true});}
  return reply(r,{code:'42501'},403);
 });
 await page.goto(path);const nav=page.getByRole('navigation',{name:'Módulos do acompanhamento'});await nav.getByRole('button',{name:'Check-ins',exact:true}).click();
 const view=page.getByRole('region',{name:'Check-ins de acompanhamento'});await view.getByLabel('Check-in',{exact:true}).selectOption(id);
 await expect(view.getByRole('button',{name:'Enviar respostas'})).toBeDisabled();
 await view.getByLabel('Como correu o treino?',{exact:true}).selectOption('4');
 page.once('dialog',d=>d.accept());await view.getByRole('button',{name:'Enviar respostas'}).click();await expect(view.getByRole('button',{name:'Repetir pedido exato'})).toBeVisible();
 await nav.getByRole('button',{name:'Treino',exact:true}).click();await expect(view).toBeVisible();
 page.once('dialog',d=>d.accept());await view.getByRole('button',{name:'Repetir pedido exato'}).click();await expect(view.getByText('Operação confirmada.')).toBeVisible();await expect(view.getByRole('heading',{name:'Por rever',exact:true})).toBeVisible();expect(attempts).toBe(2);
 record={...record,state:'reviewed',revision:3,feedback:'Synthetic feedback',reviewedAt:today+'T11:00:00Z'};
 await view.getByRole('button',{name:'Atualizar check-ins'}).click();await expect(view.getByText('Synthetic feedback',{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 allowed=false;await page.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect(view).toHaveCount(0);
});
