const {test,expect}=require('@playwright/test');
const {fixture,A,C,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_PROGRESS==='1',path='/aluno/acompanhamento/conectado';
const tid='00000000-0000-0000-0000-000000000710';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAALUlEQVR4nGOsmLaFgZaAiaamj1owasGoBaMWjFowasGoBaMWjFowasGoBVQEAN3qAgJHQ7aVAAAAAElFTkSuQmCC','base64');
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
test('Progress privacy route is disabled by default',async({page})=>{
 test.skip(enabled,'Default-off build only');await page.goto('/aluno/progresso/privacidade');await expect(page.getByRole('heading',{name:'Fotografias indisponíveis'})).toBeVisible();
});
test('Progress normalizes synthetic files, keeps comparison scoped, shares explicitly, then deletes after link loss',async({page})=>{
 test.skip(!enabled,'Explicit Progress fixture build only');test.setTimeout(60000);
 await fixture(page);await page.setViewportSize({width:320,height:900});
 let linked=true,photos=[],payloads=new Map();
 await page.route('**/rest/v1/client_users**',r=>reply(r,linked?[{organization_id:A,client_id:C,user_id:U,revoked_at:null}]:[]));
 await page.route('**/rpc/aura_student_session_requirement',r=>reply(r,{mode:'recent',satisfied:true,sessionExpiresAt:null,reason:'none',maximumDays:null}));
 await page.route('**/rpc/aura_student_training_plans_v1',r=>reply(r,{planIds:[],hasMore:false}));
 await page.route('**/rpc/aura_progress_*_v1',async r=>{
  const a=r.request().postDataJSON();expect(a.u).toBe(U);
  if(a.audience==='privacy'){expect(a.o).toBeNull();expect(a.c).toBeNull();}
  else{expect(a.audience).toBe('student');expect(a.o).toBe(A);expect(a.c).toBe(C);if(!linked)return reply(r,{code:'42501'},403);}
  const name=new URL(r.request().url()).pathname.split('/').at(-1);
  if(name==='aura_progress_list_v1')return reply(r,{items:photos.slice().sort((x,y)=>y.day.localeCompare(x.day)||x.id.localeCompare(y.id)).map(x=>({...x,shared:linked&&x.shared})),contacts:a.audience==='student'?[{id:tid,label:'Synthetic coach'}]:[],day:today});
  if(name==='aura_progress_read_v1'){const photo=photos.find(x=>x.id===a.pid);if(!photo)return reply(r,{code:'42501'},403);return reply(r,{id:photo.id,revision:photo.revision,jpeg:payloads.get(photo.id)});}
  if(name==='aura_progress_action_v1'){
   if(a.op==='create'){expect(a.b.adultConfirmed).toBe(true);expect(Object.keys(a.b).sort()).toEqual(['adultConfirmed','day','jpeg','pose']);expect(a.b.jpeg.startsWith('/9j/')).toBe(true);const bytes=Buffer.from(a.b.jpeg,'base64').length;expect(bytes).toBeLessThanOrEqual(153600);
    photos.push({id:a.pid,day:a.b.day,pose:a.b.pose,revision:1,bytes,shared:false,threadId:null});payloads.set(a.pid,a.b.jpeg);
   }else{const p=photos.find(x=>x.id===a.pid);expect(p.revision).toBe(a.expected);if(a.op==='share'){expect(a.b.threadId).toBe(tid);p.shared=true;p.threadId=tid;p.revision++;}else if(a.op==='delete'){expect(a.audience).toBe('privacy');photos=photos.filter(x=>x.id!==p.id);payloads.delete(p.id);}else if(a.op==='withdraw'){p.shared=false;p.threadId=null;p.revision++;}}
   return reply(r,{id:a.pid,requestId:a.rid,revision:a.expected+1,deleted:a.op==='delete',replayed:false});
  }
  return reply(r,{code:'42501'},403);
 });
 await page.goto(path);const nav=page.getByRole('navigation',{name:'Módulos do acompanhamento'});await nav.getByRole('button',{name:'Fotografias',exact:true}).click();
 const view=page.getByRole('region',{name:'Fotografias de progresso'});
 const file=view.getByLabel('Selecionar fotografia',{exact:true}),adult=view.getByRole('checkbox',{name:/Confirmo ter 18/});
 await expect(file).toBeDisabled();
 for(let i=0;i<2;i++){
  await adult.check();await file.setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});
  await expect(view.getByRole('img',{name:'Pré-visualização privada'})).toBeVisible();
  page.once('dialog',d=>d.accept());await view.getByRole('button',{name:'Guardar fotografia privada'}).click();await expect(view.getByText('Operação confirmada.',{exact:true})).toBeVisible();
  await expect(view.getByText((i+1)+' fotografias disponíveis.',{exact:false})).toBeVisible();
 }
 const first=photos[0].id,second=photos[1].id;
 await view.getByRole('combobox',{name:'Primeira fotografia',exact:true}).selectOption(first);await view.getByRole('combobox',{name:'Segunda fotografia',exact:true}).selectOption(second);
 await expect(view.getByRole('img',{name:'Fotografia de Frente de '+today})).toHaveCount(2);
 await expect(view.getByText('Privada.',{exact:true})).toBeVisible();
 await view.getByRole('combobox',{name:'Profissional autorizado',exact:true}).selectOption(tid);page.once('dialog',d=>d.accept());await view.getByRole('button',{name:'Partilhar fotografia'}).click();
 await expect(view.getByText('Partilhada com o profissional autorizado.',{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 linked=false;await page.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect(view).toHaveCount(0);
 await page.goto('/aluno/progresso/privacidade');const privacy=page.getByRole('region',{name:'Fotografias de progresso'});
 await privacy.getByRole('combobox',{name:'Primeira fotografia',exact:true}).selectOption(first);
 await expect(privacy.getByRole('link',{name:'Guardar cópia'})).toBeVisible();
 await expect(privacy.getByRole('button',{name:'Partilhar fotografia'})).toHaveCount(0);
 page.once('dialog',d=>d.accept());await privacy.getByRole('button',{name:'Eliminar fotografia'}).click();
 await expect(privacy.getByText('Fotografia eliminada da área ativa.')).toBeVisible();await expect(privacy.getByText('1 fotografias disponíveis.',{exact:false})).toBeVisible();expect(payloads.has(first)).toBe(false);
});
