const {test,expect}=require('@playwright/test');
const {fixture,A,C,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_CONNECT==='1',path='/aluno/acompanhamento/conectado';
const thread='00000000-0000-0000-0000-000000000700';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
test('Connect student message, lost receipt exact retry and closure',async({page})=>{
 test.skip(!enabled,'Explicit Connect fixture build only');test.setTimeout(60000);
 await fixture(page);await page.setViewportSize({width:320,height:900});
 let allowed=true,closed=false,rows=[],attempts=0,original;
 await page.route('**/rest/v1/client_users**',r=>reply(r,allowed?[{organization_id:A,client_id:C,user_id:U,revoked_at:null}]:[]));
 await page.route('**/rpc/aura_student_session_requirement',r=>reply(r,{mode:'recent',satisfied:true,sessionExpiresAt:null,reason:'none',maximumDays:null}));
 await page.route('**/rpc/aura_student_training_plans_v1',r=>reply(r,{planIds:[],hasMore:false}));
 await page.route('**/rpc/aura_connect_*_v1',async r=>{
  const a=r.request().postDataJSON();expect(a.o).toBe(A);expect(a.c).toBe(C);expect(a.u).toBe(U);expect(a.audience).toBe('student');
  const name=new URL(r.request().url()).pathname.split('/').at(-1);
  if(name==='aura_connect_list_v1')return reply(r,{items:[{id:thread,label:'Synthetic coach',closed,started:rows.length>0}],recipient:null});
  expect(a.tid).toBe(thread);
  if(name==='aura_connect_read_v1')return reply(r,{threadId:thread,closed,started:rows.length>0,items:rows,nextBefore:null});
  if(name==='aura_connect_send_v1'){attempts++;if(attempts===1){original=a;rows=[{seq:1,sender:'student',topic:a.category,body:a.message,sentAt:today+'T10:00:00Z'}];return r.abort('failed');}expect(a).toEqual(original);return reply(r,{threadId:thread,requestId:a.rid,seq:1,replayed:true});}
  if(name==='aura_connect_close_v1'){closed=true;return reply(r,{threadId:thread,closed:true});}
  return reply(r,{code:'42501'},403);
 });
 await page.goto(path);const nav=page.getByRole('navigation',{name:'Módulos do acompanhamento'});await nav.getByRole('button',{name:'Mensagens',exact:true}).click();
 const chat=page.getByRole('region',{name:'Mensagens de acompanhamento'});await expect(chat.getByText('Envia a primeira mensagem se quiseres iniciar a conversa.')).toBeVisible();
 await chat.getByLabel('Mensagem',{exact:true}).fill('Questão fictícia');await chat.getByLabel('Assunto',{exact:true}).selectOption('training');
 await chat.getByRole('button',{name:'Enviar mensagem'}).click();await expect(chat.getByRole('button',{name:'Repetir pedido exato'})).toBeVisible();
 await nav.getByRole('button',{name:'Treino',exact:true}).click();await expect(chat).toBeVisible();
 page.once('dialog',d=>d.accept());await chat.getByRole('button',{name:'Repetir pedido exato'}).click();await expect(chat.getByText('Mensagem confirmada.')).toBeVisible();await expect(chat.getByText('Questão fictícia',{exact:true})).toHaveCount(1);expect(attempts).toBe(2);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 page.once('dialog',d=>d.accept());await chat.getByRole('button',{name:'Encerrar conversa'}).click();await expect(chat.getByText('Conversa encerrada. Não aceita novas mensagens.')).toBeVisible();await expect(chat.getByRole('button',{name:'Enviar mensagem'})).toHaveCount(0);
 allowed=false;await page.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect(chat).toHaveCount(0);
});
