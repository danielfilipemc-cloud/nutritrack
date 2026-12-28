const {test,expect}=require('@playwright/test');const {fixture,A,B,C,U}=require('./fixtures.cjs');
const on=process.env.NEXT_PUBLIC_AURA_PLAN_OFFERS==='1',id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const D=id(200),P=id(8001),S=id(8002),LINKED='2026-11-01T10:00:00Z',HASH='a'.repeat(64),connected='/aluno/acompanhamento/conectado';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
const food=(label,g)=>({label,source:'manual',quantity:{amount:g,unit:'g'},composition:{contractVersion:1,basis:{amount:100,unit:'g'},nutrients:{calories:200,protein:10,carbs:null,fat:5}}});
const body=(title='Plano entregue fictício')=>({title,notes:'Notas fictícias',meals:[{id:id(8010),label:'Almoço fictício',time:'13:00',primary:{source:'manual',items:[food('Arroz fictício',100)]},alternatives:[]}]});
const denied=r=>reply(r,{code:'42501'},403),conflict=r=>reply(r,{code:'PT409'},409);
/** Offer list newest first, as the server returns it. */
async function staff(page,{offers=[],plans=true,write=true}={}){
 await fixture(page);const s={offers,calls:{},fail:{},receipts:new Map(),write,revoked:false,published:true};const count=n=>{s.calls[n]=(s.calls[n]||0)+1;};
 const rpc=(name,handler)=>page.route('**/rpc/'+name,r=>{count(name);const a=r.request().postDataJSON();expect(a.p_org).toBe(A);expect(a.p_client).toBe(C);if(name.includes('offer'))expect(a.p_actor).toBe(U);return s.revoked?denied(r):handler(r,a);});
 await page.route('**/rest/v1/nutrition_capabilities?*',r=>reply(r,{can_write:s.write}));
 await rpc('aura_nutrition_diary',r=>reply(r,{meals:[],nextCursor:null}));
 const version=()=>({documentId:P,kind:'plan',revision:2,status:s.published?'published':'withdrawn',body:body(),reason:'Fictício',recordedBy:U});
 await rpc('aura_nutrition_document_list',(r,a)=>reply(r,{documents:a.p_kind==='plan'&&plans?[{current:version(),published:s.published?version():null}]:[],nextCursor:null}));
 await rpc('aura_nutrition_offer_recipients_v1',r=>reply(r,{recipient:{recipientId:S,linkedAt:LINKED,clientName:'Aluno Fictício A'}}));
 await rpc('aura_nutrition_offer_staff_list_v1',(r,a)=>{const from=a.p_after?s.offers.findIndex(o=>o.offerId===a.p_after)+1:0,rows=s.offers.slice(from,from+20);return reply(r,{offers:rows,nextCursor:s.offers.length>from+20?rows.at(-1).offerId:null});});
 await rpc('aura_nutrition_offer_request_status_v1',(r,a)=>reply(r,s.receipts.get(a.p_request)||null));
 await rpc('aura_nutrition_offer_create_v1',(r,a)=>{
  if(s.fail.create==='conflict'){s.fail.create=null;return conflict(r);}if(/^(22023|55P03|PT503)$/.test(s.fail.create||'')){const code=s.fail.create;s.fail.create=null;return reply(r,{code},400);}
  expect(a).toMatchObject({p_recipient:S,p_linked_at:LINKED,p_document:P,p_revision:2});const offerId=id(8900+s.offers.length);
  s.offers=[row(offerId,a.p_request,Date.now()),...s.offers.map(o=>({...o,cancelled:true}))];s.receipts.set(a.p_request,{offerId,recipientId:S,documentId:P,documentRevision:2});
  return s.fail.create==='lost'?r.abort('failed'):reply(r,{offerId,replayed:false});
 });
 await rpc('aura_nutrition_offer_cancel_v1',(r,a)=>{if(s.fail.cancel==='never-arrived')return r.abort('failed');s.offers=s.offers.map(o=>o.offerId===a.p_offer?{...o,cancelled:true}:o);return s.fail.cancel==='lost'?r.abort('failed'):reply(r,{offerId:a.p_offer,cancelled:true});});
 await page.goto(`/alunos/${C}?org=${A}&section=nutrition`);await page.getByRole('button',{name:'Receitas e planos',exact:true}).click();
 s.docs=page.getByRole('region',{name:'Documentos nutricionais'});s.panel=page.getByRole('region',{name:'Entrega de plano nutricional'});
 s.plans=()=>s.docs.getByRole('button',{name:'Planos',exact:true}).click();s.choose=()=>s.docs.getByRole('button',{name:'Escolher para disponibilizar',exact:true}).click();
 s.offer=async()=>{await s.panel.getByRole('checkbox',{name:/Confirmei o aluno associado/}).check();await s.panel.getByRole('button',{name:'Disponibilizar versão',exact:true}).click();};
 s.cancel=async()=>{await s.panel.getByRole('checkbox',{name:/Confirmo o cancelamento/}).check();await s.panel.getByRole('button',{name:'Cancelar entrega',exact:true}).click();};
 return s;
}
const row=(offerId,requestId,at)=>({offerId,recipientId:S,documentId:P,documentRevision:2,documentTitle:'Plano entregue fictício',requestId,createdAt:new Date(at).toISOString(),cancelled:false,sourceAvailable:true});
async function student(page,{two=false,revision=0,start=connected,linked=true}={}){
 await fixture(page);const s={calls:{},links:0,linkFault:false,allowed:true,fail:null,revoked:false,revision,status:revision?'available':'none',current:revision?body('Plano pessoal anterior'):null,offer:{offerId:id(8901),title:'Plano entregue fictício'},accepted:null,receipts:new Map(),hold:null};
 const count=n=>{s.calls[n]=(s.calls[n]||0)+1;};
 await page.route('**/rpc/aura_student_session_requirement',r=>reply(r,{mode:'recent',satisfied:s.allowed,sessionExpiresAt:null,reason:s.allowed?'none':'mfa-required',maximumDays:null}));
 await page.route('**/rest/v1/client_users**',r=>{s.links++;if(s.linkFault)return reply(r,{code:'XX000'},500);return reply(r,s.revoked||!linked?[]:[{organization_id:A,client_id:C,user_id:U,revoked_at:null,...(decodeURIComponent(r.request().url()).includes('clients(')?{clients:{full_name:'Conta fictícia'}}:{})},...(two?[{organization_id:B,client_id:D,user_id:U,revoked_at:null}]:[])]);});
 const rpc=(name,handler)=>page.route('**/rpc/'+name,r=>{count(name);return s.revoked?denied(r):handler(r,r.request().postDataJSON());});
 await rpc('aura_student_training_plans_v1',r=>reply(r,{planIds:[],hasMore:false}));
 await rpc('aura_student_nutrition_plan_read',(r,a)=>reply(r,a.p_client===C?{scope:{organizationId:A,clientId:C,userId:U},revision:s.revision,status:s.status,recordedAt:s.revision?LINKED:null,sourceLabel:s.revision?'Plano fictício':null,body:s.current}:{scope:{organizationId:a.p_org,clientId:a.p_client,userId:U},revision:0,status:'none',recordedAt:null,sourceLabel:null,body:null}));
 await rpc('aura_student_plan_source_alert_v1',(r,a)=>s.alert==='broken'?reply(r,{code:'XX000'},500):s.alert==='denied'?denied(r):s.alert==='missing'?reply(r,{code:'PGRST202'},404):reply(r,{scope:{organizationId:a.p_org,clientId:a.p_client,userId:U},sourceWithdrawn:s.alert==='withdrawn'&&a.p_client===C&&s.status==='available'}));
 await rpc('aura_nutrition_offer_read_v1',async(r,a)=>{expect(a.p_actor).toBe(U);if(s.broken)return reply(r,{code:'XX000'},500);if(a.p_client!==C)return reply(r,null);const data=s.offer?{offerId:s.offer.offerId,documentId:P,documentRevision:2,sourceHash:HASH,source:body(s.offer.title),personalBody:body(s.offer.title)}:null;if(s.hold)await s.hold;return reply(r,data).catch(()=>{});});
 await rpc('aura_nutrition_offer_accepted_v1',(r,a)=>s.noFactor?denied(r):reply(r,a.p_client===C&&s.accepted?{...s.accepted,isCurrent:s.accepted.acceptedRevision===s.revision&&s.status==='available'}:null));
 await rpc('aura_nutrition_offer_decision_status_v1',(r,a)=>reply(r,s.receipts.get(a.p_request)||null));
 await rpc('aura_nutrition_offer_decide_v1',async(r,a)=>{
  if(s.delay)await s.delay;
  if(s.fail==='never-arrived')return r.abort('failed');if(['55P03','PT503'].includes(s.fail)){const code=s.fail;s.fail=null;return reply(r,{code},code==='PT503'?503:500);}if(a.p_expected!==s.revision||a.p_source_hash!==HASH)return conflict(r);
  s.revision++;s.receipts.set(a.p_request,{offerId:a.p_offer,operation:a.p_operation,expectedRevision:a.p_expected,personalRevision:s.revision});
  if(a.p_operation==='accept'){s.status='available';s.current=body(s.offer.title);s.accepted={offerId:a.p_offer,documentId:P,documentRevision:2,sourceHash:HASH,source:s.current,acceptedRevision:s.revision,sourceAvailable:true,sourceState:'available'};s.offer=null;}else{s.status='withdrawn';s.current=null;}
  return s.fail==='lost'?r.abort('failed'):reply(r,{offerId:a.p_offer,operation:a.p_operation,personalRevision:s.revision,replayed:false});
 });
 await rpc('aura_student_nutrition_plan_change',(r,a)=>{const c=a.p_command;s.revision++;s.current=c.body;return reply(r,{requestId:c.requestId,entryRevision:1,planRevision:s.revision,kind:c.operation,replayed:false});});
 await rpc('aura_student_nutrition_diary',r=>reply(r,{meals:[],nextCursor:null}));await rpc('aura_student_nutrition_context',r=>reply(r,{canWrite:true}));
 await page.goto(start);s.link=page.getByRole('link',{name:'Ver planos enviados pelo profissional',exact:true});s.nav=page.getByRole('navigation',{name:'Módulos do acompanhamento'});
 s.open=()=>s.nav.getByRole('button',{name:'Plano alimentar',exact:true}).click();
 s.offers=page.getByRole('region',{name:'Planos disponibilizados'});s.plan=page.getByRole('region',{name:'O meu plano alimentar'});
 s.accept=async()=>{await s.offers.getByRole('checkbox',{name:/aceito criar uma nova versão/}).check();await s.offers.getByRole('button',{name:'Aceitar plano',exact:true}).click();};
 return s;
}
const fits=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2);

test('delivery stays absent by default and sends no request',async({page})=>{
 test.skip(on,'Default-off build only');let calls=0;await page.route('**/rpc/aura_nutrition_offer_**',r=>{calls++;return denied(r);});
 await fixture(page);await page.goto(`/alunos/${C}?org=${A}&section=nutrition`);await expect(page.getByRole('heading',{name:'Aluno Fictício A'}).first()).toBeVisible();await expect(page.getByRole('region',{name:'Entrega de plano nutricional'})).toHaveCount(0);
 await page.goto(connected);await expect(page.getByRole('heading',{level:1})).toBeVisible();await expect(page.getByRole('region',{name:'Planos disponibilizados'})).toHaveCount(0);expect(calls).toBe(0);
});
test('with every other nutrition module on, switching delivery off removes it from both pages',async({page})=>{
 test.skip(on||process.env.NEXT_PUBLIC_AURA_NATIVE_NUTRITION!=='1','Native build with delivery off only');
 const s=await staff(page);await s.plans();await expect(s.docs).toContainText('Plano entregue fictício');await expect(s.docs.getByRole('button',{name:'Editar documento'})).toBeVisible();await expect(s.docs.getByRole('button',{name:'Escolher para disponibilizar'})).toHaveCount(0);await expect(s.panel).toHaveCount(0);
 expect(Object.keys(s.calls).filter(n=>n.includes('offer'))).toEqual([]);
});
test('with delivery off the connected plan works as before',async({page})=>{
 test.skip(on||process.env.NEXT_PUBLIC_AURA_NATIVE_NUTRITION!=='1','Native build with delivery off only');
 const s=await student(page,{revision:1});await s.open();await expect(s.plan.getByRole('heading',{name:'Plano pessoal anterior'})).toBeVisible();await expect(s.offers).toHaveCount(0);expect(Object.keys(s.calls).filter(n=>n.includes('offer'))).toEqual([]);
 await page.goto('/aluno');await expect(s.plan.getByRole('heading',{name:'Plano pessoal anterior'})).toBeVisible();await expect(s.link).toHaveCount(0);
});
test('switching delivery off never hides the warning about a withdrawn plan',async({page})=>{
 test.skip(on||process.env.NEXT_PUBLIC_AURA_NATIVE_NUTRITION!=='1','Native build with delivery off only');
 await page.setViewportSize({width:320,height:900});const s=await student(page,{start:'/aluno',revision:1}),warning=page.getByRole('region',{name:'Aviso sobre o plano alimentar'}),focus=()=>page.evaluate(()=>window.dispatchEvent(new Event('focus'))),read=async()=>{const n=s.calls.aura_student_plan_source_alert_v1||0;await focus();await expect.poll(()=>s.calls.aura_student_plan_source_alert_v1||0).toBeGreaterThan(n);await page.waitForLoadState('networkidle');};
 await expect(s.plan.getByRole('heading',{name:'Plano pessoal anterior'})).toBeVisible();await expect(warning).toHaveCount(0);
 // A check that is not installed or fails is said, never taken as safe.
 for(const fault of ['missing','broken']){s.alert='quiet';await read();await expect(warning).toHaveCount(0);s.alert=fault;await read();await expect(warning).toContainText('Não foi possível confirmar se o profissional retirou o teu plano.');}
 s.alert='withdrawn';await read();await expect(warning.getByRole('alert')).toContainText('Não continues a utilizar esse plano');await expect(warning).not.toContainText('Abre a ligação');await expect(s.link).toHaveCount(0);await expect(s.plan.getByRole('heading',{name:'Plano pessoal anterior'})).toBeVisible();expect(await fits(page)).toBe(true);
 await page.goto(connected);for(const area of ['Hoje','Diário alimentar','Compras','Plano alimentar']){await s.nav.getByRole('button',{name:area,exact:true}).click();await expect(warning.getByRole('alert')).toBeVisible();}
 await expect(warning).toHaveCount(1);await expect(s.offers).toHaveCount(0);await expect(s.plan.getByRole('heading',{name:'Plano pessoal anterior'})).toBeVisible();expect(Object.keys(s.calls).filter(n=>n.includes('offer'))).toEqual([]);
});
test.describe('professional delivery',()=>{
 test.skip(!on,'Explicit plan delivery build only');
 test('chooses the published version, confirms the student, offers once and cancels',async({page})=>{
  await page.setViewportSize({width:320,height:900});const s=await staff(page);await expect(s.panel).toHaveCount(0);expect(s.calls.aura_nutrition_offer_staff_list_v1||0).toBe(0);
  await s.plans();await expect(s.panel).toContainText('Seleciona um plano publicado para disponibilizar.');await s.choose();
  await expect(s.panel).toContainText('Aluno Fictício A');const button=s.panel.getByRole('button',{name:'Disponibilizar versão',exact:true});await expect(button).toBeDisabled();
  const box=s.panel.getByRole('checkbox',{name:/Confirmei o aluno associado/});await box.focus();await page.keyboard.press('Space');await expect(button).toBeEnabled();await button.focus();await page.keyboard.press('Enter');
  await expect(s.panel).toContainText('Versão disponibilizada. O aluno decide se a aceita.');await expect(s.panel).toContainText('Este estado não informa se o aluno aceitou.');expect(s.calls.aura_nutrition_offer_create_v1).toBe(1);await expect(button).toBeDisabled();
  await s.cancel();await expect(s.panel).toContainText('Entrega cancelada.');await expect(s.panel.getByText('Cancelada. Este estado não informa se o aluno aceitou.',{exact:true})).toBeVisible();expect(s.calls.aura_nutrition_offer_cancel_v1).toBe(1);expect(await fits(page)).toBe(true);
 });
 test('a lost answer keeps the request, blocks repetition and leaving, and resolves only through its receipt',async({page})=>{
  const s=await staff(page);await s.plans();await s.choose();await expect(s.panel).toContainText('Aluno Fictício A');s.fail.create='lost';await s.offer();
  await expect(s.panel.getByRole('alert')).toContainText('Resultado por confirmar.');const reference=await s.panel.getByRole('alert').locator('code').innerText();expect([...s.receipts.keys()]).toEqual([reference]);
  await expect(s.panel.getByRole('button',{name:'Disponibilizar versão',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Água',exact:true})).toBeDisabled();
  await s.docs.getByRole('button',{name:'Receitas',exact:true}).click();await expect(s.panel).toBeHidden();await s.plans();await expect(s.panel.getByRole('alert').locator('code')).toHaveText(reference);
  const reads=s.calls.aura_nutrition_offer_staff_list_v1;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect.poll(()=>s.calls.aura_nutrition_offer_staff_list_v1).toBeGreaterThan(reads);await expect(s.panel).not.toContainText('A carregar entregas');await expect(s.panel.getByRole('alert').locator('code')).toHaveText(reference);
  const receipt=s.receipts.get(reference);s.receipts.clear();await s.panel.getByRole('button',{name:'Consultar recibo'}).click();await expect(s.panel).toContainText('Ainda não existe recibo.');await expect(s.panel.getByRole('alert')).toBeVisible();
  s.receipts.set(reference,receipt);await s.panel.getByRole('button',{name:'Consultar recibo'}).click();await expect(s.panel).toContainText('Entrega confirmada pelo recibo.');await expect(s.panel.getByRole('alert')).toHaveCount(0);expect(s.calls.aura_nutrition_offer_create_v1).toBe(1);
 });
 test('an uncertain cancellation is confirmed only by the listed state, on any page, and may be repeated by choice',async({page})=>{
  const base=Date.parse('2026-12-01T12:00:00Z'),many=Array.from({length:22},(_,i)=>({...row(id(8200+i),id(8300+i),base-i*60000),cancelled:i!==21})),s=await staff(page,{offers:many});await s.plans();
  await s.panel.getByRole('button',{name:'Carregar mais entregas'}).click();s.fail.cancel='never-arrived';await s.cancel();
  await expect(s.panel.getByRole('alert')).toBeVisible();await s.panel.getByRole('button',{name:'Verificar estado da entrega'}).click();await expect(s.panel).toContainText('A entrega ainda consta como ativa.');await expect(s.panel.getByRole('alert')).toHaveCount(0);
  await s.panel.getByRole('button',{name:'Carregar mais entregas'}).click();s.fail.cancel='lost';await s.cancel();await s.panel.getByRole('button',{name:'Verificar estado da entrega'}).click();
  await expect(s.panel).toContainText('Cancelamento confirmado na lista de entregas.');expect(s.calls.aura_nutrition_offer_cancel_v1).toBe(2);
 });
 test('conflict rereads and needs a new confirmation; revoked access clears names; read-only staff get no panel',async({page})=>{
  const s=await staff(page);await s.plans();await s.choose();await expect(s.panel).toContainText('Aluno Fictício A');s.fail.create='conflict';await s.offer();
  await expect(s.panel).toContainText('Nada foi alterado por este pedido.');await expect(s.panel.getByRole('checkbox',{name:/Confirmei/})).not.toBeChecked();
  s.revoked=true;await s.panel.getByRole('button',{name:'Atualizar entregas'}).click();await expect(s.panel).toContainText('Sem acesso a estes registos.');await expect(s.panel).not.toContainText('Aluno Fictício A');await expect(s.panel.getByRole('button',{name:'Disponibilizar versão',exact:true})).toHaveCount(0);
  s.revoked=false;s.write=false;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect(s.docs).toContainText('Plano entregue fictício');await expect(s.panel).toHaveCount(0);await expect(s.docs.getByRole('button',{name:'Escolher para disponibilizar'})).toHaveCount(0);
 });
});
test.describe('unsettled answers',()=>{
 test.skip(!on,'Explicit plan delivery build only');
 test('professional may leave an uncertain delivery only by choice; after a reload the real state is listed',async({page})=>{
  const s=await staff(page);await s.plans();await s.choose();await expect(s.panel).toContainText('Aluno Fictício A');s.fail.create='lost';await s.offer();await expect(s.panel.getByRole('alert')).toBeVisible();
  page.once('dialog',d=>d.accept());await s.panel.getByRole('button',{name:'Permitir saída sem repetir'}).click();await expect(s.panel).toContainText('continua por confirmar nesta vista');await expect(page.getByRole('button',{name:'Água',exact:true})).toBeEnabled();
  page.on('dialog',d=>d.accept());await page.reload();await page.getByRole('button',{name:'Receitas e planos',exact:true}).click();await s.plans();await expect(s.panel.getByRole('article')).toHaveCount(1);await expect(s.panel).toContainText('Publicação disponível.');expect(s.calls.aura_nutrition_offer_create_v1).toBe(1);
 });
 test('window focus during a write neither repeats nor loses it; the plan editor is locked meanwhile',async({page})=>{
  const s=await student(page,{revision:1});await s.open();let release;s.delay=new Promise(r=>{release=r;});await s.accept();await expect(s.plan.getByRole('button',{name:'Editar o meu plano',exact:true})).toBeDisabled();
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));release();await expect(s.offers).toContainText('É agora a versão 2');await expect(s.plan.getByRole('heading',{name:'Plano entregue fictício'})).toBeVisible();await expect(s.plan.getByRole('button',{name:'Editar o meu plano',exact:true})).toBeEnabled();expect(s.calls.aura_nutrition_offer_decide_v1).toBe(1);
 });
 test('access refused while consulting a receipt clears deliveries and plan but keeps the reference',async({page})=>{
  const s=await student(page,{revision:1});await s.open();await expect(s.plan.getByRole('heading',{name:'Plano pessoal anterior'})).toBeVisible();s.fail='lost';await s.accept();const reference=await s.offers.locator('code').innerText();
  s.revoked=true;await s.offers.getByRole('button',{name:'Consultar recibo'}).click();await expect(s.offers).toContainText('Sem acesso a estes registos.');await expect(s.offers).not.toContainText('Arroz fictício');await expect(s.plan).toContainText('Sem acesso ao plano.');await expect(s.plan).not.toContainText('Arroz fictício');await expect(s.offers.locator('code')).toHaveText(reference);
 });
 test('an old fault disappears after a good read and an old confirmation after a newer plan version',async({page})=>{
  const s=await student(page);await s.open();await expect(s.offers).toContainText('Plano entregue fictício');s.broken=true;await s.offers.getByRole('button',{name:'Atualizar entregas'}).click();await expect(s.offers).not.toContainText('Plano entregue fictício');s.broken=false;await page.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect(s.offers).toContainText('Plano entregue fictício');await expect(s.offers.getByRole('status').first()).toHaveText('');
  await s.accept();await expect(s.offers).toContainText('É agora a versão 1');await s.plan.getByLabel('O meu feedback').fill('Texto fictício por enviar');await s.plan.getByRole('button',{name:'Editar o meu plano',exact:true}).click();const form=s.plan.getByRole('form',{name:'Editar o meu plano'});await form.getByLabel('Motivo do ajuste').fill('Ajuste fictício');await form.getByRole('button',{name:'Guardar ajustes do plano'}).click();
  await expect(s.offers).toContainText('O teu plano já tem uma versão posterior.');await expect(s.offers).not.toContainText('É agora a versão 1');await expect(s.plan.getByLabel('O meu feedback')).toHaveValue('Texto fictício por enviar');
 });
});
test.describe('entry page link',()=>{
 test.skip(!on,'Explicit plan delivery build only');
 test('opens the deliveries directly by keyboard at 320px and is absent below the entry page',async({page})=>{
  await page.setViewportSize({width:320,height:900});const s=await student(page,{start:'/aluno'});await expect(s.link).toBeVisible();expect(await fits(page)).toBe(true);expect(Object.keys(s.calls).filter(n=>n.includes('offer'))).toEqual([]);
  await s.link.focus();await page.keyboard.press('Enter');await expect(s.nav.getByRole('button',{name:'Plano alimentar',exact:true})).toHaveAttribute('aria-pressed','true');await expect(page).toHaveURL(/conectado$/);await expect(s.offers).toContainText('Plano entregue fictício');await expect(s.link).toHaveCount(0);
  await page.reload();await expect(s.nav.getByRole('button',{name:'Hoje',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.goto('/aluno/acompanhamento');await expect(page.getByRole('heading',{level:1,name:'O meu acompanhamento'})).toBeVisible();await expect(s.link).toHaveCount(0);
  await page.goto(connected);await expect(s.nav.getByRole('button',{name:'Hoje',exact:true})).toHaveAttribute('aria-pressed','true');
 });
 test('is absent without a session or an active link',async({page})=>{
  await page.goto('/aluno');await expect(page.getByRole('link',{name:'Iniciar sessão',exact:true})).toBeVisible();await expect(page.getByRole('link',{name:'Ver planos enviados pelo profissional'})).toHaveCount(0);
  const s=await student(page,{start:'/aluno',linked:false});await expect(page.getByText('A tua conta ainda não está ligada a um acompanhamento.',{exact:false})).toBeVisible();await expect.poll(()=>s.links).toBeGreaterThanOrEqual(2);await page.waitForLoadState('networkidle');await expect(s.link).toHaveCount(0);
 });
 test('recovers after a failed read, follows a removed link and disappears with the session',async({page})=>{
  const s=await student(page,{start:'/aluno'});await expect(s.link).toBeVisible();const focus=()=>page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  s.linkFault=true;await focus();await expect(s.link).toHaveCount(0);s.linkFault=false;await focus();await expect(s.link).toBeVisible();s.revoked=true;await focus();await expect(s.link).toHaveCount(0);s.revoked=false;await focus();await expect(s.link).toBeVisible();
  await page.getByRole('button',{name:'Terminar sessão',exact:true}).click();await expect(s.link).toHaveCount(0);
 });
 test('a session without second factor is told where to confirm it',async({page})=>{
  const s=await student(page,{start:'/aluno'});s.allowed=false;await s.link.click();await expect(page.getByRole('link',{name:'confirma-o em Segurança',exact:true})).toHaveAttribute('href','/seguranca');await expect(s.offers).toHaveCount(0);
 });
 test('respects an unsaved draft and a pending write on the entry page',async({page})=>{
  const s=await student(page,{start:'/aluno',revision:1});await expect(s.link).toBeVisible();const feedback=s.plan.getByLabel('O meu feedback');await feedback.fill('Rascunho fictício');
  page.once('dialog',d=>d.dismiss());await s.link.click();await expect(page).toHaveURL(/\/aluno$/);await expect(feedback).toHaveValue('Rascunho fictício');
  await page.route('**/rpc/aura_student_nutrition_plan_change',r=>r.abort('failed'));await s.plan.getByRole('button',{name:'Guardar feedback privado'}).click();await expect(s.plan.getByRole('alert').first()).toContainText('Resultado por confirmar');
  await s.link.click();await expect(page.getByText('Aguarda a confirmação da operação antes de sair.',{exact:true})).toBeVisible();await expect(page).toHaveURL(/\/aluno$/);
 });
 test('read-only staff never see the panel and send no delivery request',async({page})=>{
  const s=await staff(page,{write:false});await s.plans();await expect(s.docs).toContainText('Plano entregue fictício');await expect(s.panel).toHaveCount(0);await expect(s.docs.getByRole('button',{name:'Escolher para disponibilizar'})).toHaveCount(0);expect(Object.keys(s.calls).filter(n=>n.includes('offer'))).toEqual([]);
 });
});
test.describe('student decision',()=>{
 test.skip(!on,'Explicit plan delivery build only');
 test('reviews, accepts by keyboard, sees the copy and withdraws it at 320px',async({page})=>{
  await page.setViewportSize({width:320,height:900});const s=await student(page);await s.open();await expect(s.offers).toContainText('Arroz fictício · 100 g');await expect(s.plan).toContainText('Ainda não tens um plano');
  const button=s.offers.getByRole('button',{name:'Aceitar plano',exact:true});await expect(button).toBeDisabled();await s.offers.getByRole('checkbox',{name:/aceito criar/}).focus();await page.keyboard.press('Space');await button.focus();await page.keyboard.press('Enter');
  await expect(s.offers).toContainText('Plano aceite. É agora a versão 1');await expect(s.plan.getByRole('heading',{name:'Plano entregue fictício'})).toBeVisible();await expect(s.offers).toContainText('Sem novas entregas disponíveis.');
  await s.offers.getByRole('checkbox',{name:/Confirmo a retirada/}).check();await s.offers.getByRole('button',{name:'Retirar a minha cópia'}).click();await expect(s.offers).toContainText('Cópia retirada na versão 2.');await expect(s.plan).toContainText('Este plano foi retirado.');
  expect(s.calls.aura_nutrition_offer_decide_v1).toBe(2);expect(await fits(page)).toBe(true);
 });
 test('lost acceptance blocks repetition and leaving until its receipt, also across session revalidation',async({page})=>{
  const s=await student(page);await s.open();s.fail='lost';await s.accept();await expect(s.offers.getByRole('alert')).toContainText('Resultado por confirmar.');const reference=await s.offers.locator('code').innerText();
  await s.nav.getByRole('button',{name:'Treino',exact:true}).click();await expect(page.getByText('Resolve primeiro a gravação pendente.',{exact:true})).toBeVisible();await expect(s.offers).toBeVisible();
  const reads=s.calls.aura_nutrition_offer_read_v1;await page.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect.poll(()=>s.calls.aura_nutrition_offer_read_v1).toBeGreaterThan(reads);await expect(s.offers).not.toContainText('A carregar entregas');await expect(s.offers.locator('code')).toHaveText(reference);await expect(s.plan.getByRole('button',{name:'Atualizar plano',exact:true})).toBeDisabled();
  await s.offers.getByRole('button',{name:'Consultar recibo'}).click();await expect(s.offers).toContainText('Plano aceite. É agora a versão 1');await expect(s.plan.getByRole('heading',{name:'Plano entregue fictício'})).toBeVisible();expect(s.calls.aura_nutrition_offer_decide_v1).toBe(1);
 });
 test('without a receipt nothing is claimed and leaving needs an explicit choice',async({page})=>{
  const s=await student(page);await s.open();s.fail='never-arrived';await s.accept();await s.offers.getByRole('button',{name:'Consultar recibo'}).click();await expect(s.offers).toContainText('Ainda não existe recibo.');
  page.once('dialog',d=>d.accept());await s.offers.getByRole('button',{name:'Permitir saída sem repetir'}).click();await expect(s.offers).toContainText('continua por confirmar nesta vista');await expect(page.getByText('Para o desbloquear, sai desta área, confirma a saída e volta a abrir Plano alimentar',{exact:false})).toBeVisible();await expect(s.plan.getByRole('button',{name:'Atualizar plano',exact:true})).toBeDisabled();
  page.once('dialog',d=>d.accept());await s.nav.getByRole('button',{name:'Treino',exact:true}).click();await expect(s.offers).toHaveCount(0);expect(s.calls.aura_nutrition_offer_decide_v1).toBe(1);
  await s.open();await expect(s.plan.getByRole('button',{name:'Atualizar plano',exact:true})).toBeEnabled();await expect(s.offers).toContainText('Plano entregue fictício');
 });
 test('an open plan draft blocks the decision and survives; saving it reloads the deliveries',async({page})=>{
  const s=await student(page,{revision:1});await s.open();await s.offers.getByRole('checkbox',{name:/aceito criar/}).check();await s.plan.getByRole('button',{name:'Editar o meu plano',exact:true}).click();
  await expect(s.offers).toContainText('Guarda ou descarta esse rascunho');await expect(s.offers.getByRole('button',{name:'Aceitar plano',exact:true})).toBeDisabled();
  const form=s.plan.getByRole('form',{name:'Editar o meu plano'});await form.getByLabel('Título do plano').fill('Ajuste fictício');page.once('dialog',d=>d.dismiss());await s.nav.getByRole('button',{name:'Treino',exact:true}).click();await expect(form.getByLabel('Título do plano')).toHaveValue('Ajuste fictício');
  const reads=s.calls.aura_nutrition_offer_read_v1;await form.getByLabel('Motivo do ajuste').fill('Preferência fictícia');await form.getByRole('button',{name:'Guardar ajustes do plano'}).click();await expect(s.plan.getByRole('heading',{name:'Ajuste fictício'})).toBeVisible();
  await expect.poll(()=>s.calls.aura_nutrition_offer_read_v1).toBeGreaterThan(reads);await expect(s.offers.getByRole('checkbox',{name:/aceito criar/})).not.toBeChecked();await s.accept();await expect(s.offers).toContainText('É agora a versão 3');
 });
 test('conflict rereads without claiming a change; revoked link and another student clear the content',async({page})=>{
  const s=await student(page,{two:true});const select=page.getByRole('combobox',{name:'Acompanhamento',exact:true});await select.selectOption(A+':'+C).catch(()=>select.selectOption({index:1}));await s.open();
  await expect(s.offers).toContainText('Plano entregue fictício');s.revision=4;s.status='available';s.current=body('Mudado noutro dispositivo');await s.accept();await expect(s.offers).toContainText('Este pedido não alterou nada.');await expect(s.offers.getByRole('button',{name:'Aceitar plano',exact:true})).toBeDisabled();
  let release;s.hold=new Promise(r=>{release=r;});await s.offers.getByRole('button',{name:'Atualizar entregas'}).click();await select.selectOption({index:2});await s.open();await expect(s.offers).toContainText('Sem novas entregas disponíveis.');release();s.hold=null;await page.waitForTimeout(200);await expect(s.offers).not.toContainText('Plano entregue fictício');
  await select.selectOption({index:1});await s.open();await expect(s.offers).toContainText('Plano entregue fictício');s.revoked=true;await page.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect(s.offers).toHaveCount(0);await expect(page.getByText('Plano entregue fictício')).toHaveCount(0);
 });
});
test.describe('withdrawn source and refused writes',()=>{
 test.skip(!on,'Explicit plan delivery build only');
 const warning=page=>page.getByRole('region',{name:'Aviso sobre o plano alimentar'});
 test('the warning is beside the plan on the entry page and on every connected area, and never twice',async({page})=>{
  await page.setViewportSize({width:320,height:900});const s=await student(page,{start:'/aluno',revision:1});await expect(s.plan.getByRole('heading',{name:'Plano pessoal anterior'})).toBeVisible();await expect(warning(page)).toHaveCount(0);
  s.alert='withdrawn';await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect(warning(page).getByRole('alert')).toContainText('Não continues a utilizar esse plano');await expect(s.plan.getByRole('heading',{name:'Plano pessoal anterior'})).toBeVisible();expect(await fits(page)).toBe(true);
  await s.link.click();await expect(s.offers).toContainText('Plano entregue fictício');await expect(warning(page)).toHaveCount(1);
  for(const area of ['Hoje','Diário alimentar','Treino']){await s.nav.getByRole('button',{name:area,exact:true}).click();await expect(warning(page).getByRole('alert')).toContainText('o profissional retirou um plano que aceitaste');}
  await page.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect(warning(page).getByRole('alert')).toBeVisible();expect(await fits(page)).toBe(true);
  s.status='withdrawn';s.current=null;await s.nav.getByRole('button',{name:'Hoje',exact:true}).click();await page.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect(warning(page)).toHaveCount(0);await expect(page.getByRole('article',{name:'Plano alimentar de consulta'})).toContainText('Este plano foi retirado.');
 });
 test('a failed check is said and recovers; without access, or without a session, there is no warning',async({page})=>{
  const s=await student(page,{start:'/aluno',revision:1}),focus=()=>page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect(s.link).toBeVisible();
  s.alert='broken';await focus();await expect(warning(page)).toContainText('Não foi possível confirmar se o profissional retirou o teu plano.');await expect(warning(page).getByRole('alert')).toHaveCount(0);
  s.alert='withdrawn';await focus();await expect(warning(page).getByRole('alert')).toBeVisible();
  // Neither a failed check nor a failed list of links weakens a withdrawal already known.
  s.alert='broken';const before=s.calls.aura_student_plan_source_alert_v1;await focus();await expect.poll(()=>s.calls.aura_student_plan_source_alert_v1).toBeGreaterThan(before);await page.waitForLoadState('networkidle');await expect(warning(page).getByRole('alert')).toBeVisible();
  s.linkFault=true;await focus();await expect(s.link).toHaveCount(0);await expect(warning(page).getByRole('alert')).toBeVisible();s.linkFault=false;s.alert='denied';await focus();await expect(warning(page)).toHaveCount(0);
  s.alert='withdrawn';await focus();await expect(warning(page).getByRole('alert')).toBeVisible();await page.getByRole('button',{name:'Terminar sessão',exact:true}).click();await expect(warning(page)).toHaveCount(0);
 });
 test('a write the database undid gives its reason and can be tried again; nothing stays uncertain',async({page})=>{
  const s=await staff(page);await s.plans();await s.choose();await expect(s.panel).toContainText('Aluno Fictício A');
  for(const [code,text] of [['22023','O pedido foi recusado e nada foi gravado.'],['55P03','Podes tentar de novo.'],['PT503','As entregas de planos estão suspensas de momento.']]){s.fail.create=code;await s.offer();await expect(s.panel).toContainText(text);await expect(s.panel.getByRole('alert')).toHaveCount(0);await expect(page.getByRole('button',{name:'Água',exact:true})).toBeEnabled();}
  await s.offer();await expect(s.panel).toContainText('Versão disponibilizada.');expect(s.calls.aura_nutrition_offer_create_v1).toBe(4);
 });
 test('the student is told that deliveries are suspended, keeps the plan and can accept later',async({page})=>{
  const s=await student(page,{revision:1});await s.open();s.fail='PT503';await s.accept();await expect(s.offers).toContainText('As entregas de planos estão suspensas de momento. Nada foi gravado nem alterado.');await expect(s.offers.getByRole('alert')).toHaveCount(0);await expect(s.plan.getByRole('heading',{name:'Plano pessoal anterior'})).toBeVisible();
  await s.accept();await expect(s.offers).toContainText('É agora a versão 2');
 });
 test('the student is told the service was busy, for a decision and for an own adjustment, and keeps the draft',async({page})=>{
  const s=await student(page,{revision:1});await s.open();s.fail='55P03';await s.accept();await expect(s.offers).toContainText('O serviço estava ocupado e nada foi gravado.');await expect(s.offers.getByRole('alert')).toHaveCount(0);
  await page.route('**/rpc/aura_student_nutrition_plan_change',r=>reply(r,{code:'55P03'},500));const feedback=s.plan.getByLabel('O meu feedback');await feedback.fill('Texto fictício');await s.plan.getByRole('button',{name:'Guardar feedback privado'}).click();
  await expect(s.plan).toContainText('O teu rascunho foi preservado.');await expect(s.plan).not.toContainText('Resultado por confirmar');await expect(feedback).toHaveValue('Texto fictício');
 });
 test('the plan area warns even when the deliveries panel is refused or has no reference, and only once',async({page})=>{
  const s=await student(page,{revision:1}),check=()=>page.getByRole('button',{name:'Verificar sessão',exact:true}).click(),shown=s.plan.getByRole('heading',{name:'Plano pessoal anterior'});s.alert='withdrawn';
  s.noFactor=true;await s.open();await expect(s.offers).toContainText('Sem acesso a estes registos.');await expect(shown).toBeVisible();await expect(warning(page).getByRole('alert')).toContainText('Não continues a utilizar esse plano');
  s.noFactor=false;await check();await expect(s.offers).toContainText('Plano entregue fictício');await expect(shown).toBeVisible();await expect(warning(page).getByRole('alert')).toBeVisible();
  s.accepted={offerId:id(8900),documentId:P,documentRevision:1,sourceHash:HASH,source:s.current,acceptedRevision:1,sourceAvailable:false,sourceState:'withdrawn'};await check();await expect(s.offers).toContainText('Atenção: o profissional retirou a publicação original.');await expect(warning(page)).toHaveCount(0);
  s.alert='quiet';await s.accept();await expect(s.offers).toContainText('É agora a versão 2');await expect(warning(page)).toHaveCount(0);
 });
 test('when the links cannot be read at all, the entry page says that the plan could not be confirmed',async({page})=>{
  const s=await student(page,{start:'/aluno',linked:false});await page.waitForLoadState('networkidle');await expect(warning(page)).toHaveCount(0);s.linkFault=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect(warning(page)).toContainText('Não foi possível confirmar se o profissional retirou o teu plano.');await expect(s.link).toHaveCount(0);
 });
 test('a withdrawal shown by the panel stays visible while it reloads, when every later read fails and in the other areas',async({page})=>{
  const s=await student(page,{revision:1}),alert=warning(page).getByRole('alert'),shown=s.plan.getByRole('heading',{name:'Plano pessoal anterior'}),reload=()=>s.offers.getByRole('button',{name:'Atualizar entregas',exact:true}).click();
  // The page itself never managed to read the withdrawal: only the panel knows it.
  s.alert='broken';s.accepted={offerId:id(8900),documentId:P,documentRevision:1,sourceHash:HASH,source:s.current,acceptedRevision:1,sourceAvailable:false,sourceState:'withdrawn'};
  await s.open();await expect(s.offers).toContainText('Atenção: o profissional retirou a publicação original.');await expect(warning(page)).toHaveCount(0);
  let release;s.hold=new Promise(r=>{release=r;});await reload();await expect(s.offers).toContainText('A carregar entregas');await expect(shown).toBeVisible();await expect(alert).toBeVisible();
  release();s.hold=null;await expect(s.offers).toContainText('Atenção: o profissional retirou a publicação original.');await expect(warning(page)).toHaveCount(0);
  s.broken=true;await reload();await expect(s.offers).not.toContainText('Atenção');await expect(shown).toBeVisible();await expect(alert).toContainText('Não continues a utilizar esse plano');
  await s.nav.getByRole('button',{name:'Hoje',exact:true}).click();await expect(alert).toBeVisible();await s.open();await expect(shown).toBeVisible();await expect(alert).toBeVisible();
 });
 test('one failed panel read does not hide the warning',async({page})=>{
  const s=await student(page,{revision:1});s.alert='withdrawn';s.broken=true;await s.open();await expect(s.plan.getByRole('heading',{name:'Plano pessoal anterior'})).toBeVisible();await expect(warning(page).getByRole('alert')).toBeVisible();
 });
 for(const known of ['page','panel'])test('after accepting another plan the old withdrawal is forgotten, even if the next check fails: known by the '+known,async({page})=>{
  const s=await student(page,{revision:1}),alert=warning(page).getByRole('alert');s.alert='withdrawn';
  if(known==='panel')s.accepted={offerId:id(8900),documentId:P,documentRevision:1,sourceHash:HASH,source:s.current,acceptedRevision:1,sourceAvailable:false,sourceState:'withdrawn'};
  await s.open();if(known==='page')await expect(alert).toBeVisible();else await expect(s.offers).toContainText('Atenção: o profissional retirou a publicação original.');
  s.alert='broken';await s.accept();await expect(s.offers).toContainText('É agora a versão 2');await expect(warning(page)).toContainText('Não foi possível confirmar se o profissional retirou o teu plano.');await expect(alert).toHaveCount(0);
  s.alert='quiet';await page.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect(warning(page)).toHaveCount(0);
 });
 for(const how of ['reload','conflict'])test('a corrected plan accepted on another device clears the old warning after a '+how,async({page})=>{
  const s=await student(page,{revision:1}),old={offerId:id(8900),documentId:P,documentRevision:1,sourceHash:HASH,source:s.current,acceptedRevision:1,sourceAvailable:false,sourceState:'withdrawn'};s.alert='withdrawn';s.accepted=old;
  await s.open();await expect(s.offers).toContainText('Atenção: o profissional retirou a publicação original.');
  s.revision=2;s.accepted={...old,documentRevision:3,acceptedRevision:2,sourceAvailable:true,sourceState:'available'};s.alert='quiet';
  if(how==='reload')await s.offers.getByRole('button',{name:'Atualizar entregas',exact:true}).click();else{await s.accept();await expect(s.offers).toContainText('Este pedido não alterou nada.');}
  await expect(s.offers).toContainText('versão pessoal aceite 2');await expect(s.offers).not.toContainText('Atenção');await expect(warning(page)).toHaveCount(0);
 });
 test('withdrawing the own copy ends the warning',async({page})=>{
  const s=await student(page,{revision:1});s.alert='withdrawn';s.accepted={offerId:id(8900),documentId:P,documentRevision:1,sourceHash:HASH,source:s.current,acceptedRevision:1,sourceAvailable:false,sourceState:'withdrawn'};
  await s.open();await s.offers.getByRole('checkbox',{name:/Confirmo a retirada desta cópia/}).check();await s.offers.getByRole('button',{name:'Retirar a minha cópia',exact:true}).click();await expect(s.offers).toContainText('Cópia retirada na versão 2.');await expect(s.plan).toContainText('Este plano foi retirado.');await expect(warning(page)).toHaveCount(0);
 });
});
