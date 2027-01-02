const {test,expect}=require('@playwright/test');
const {fixture,A,C,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_CONNECTED_STUDENT==='1',path='/aluno/acompanhamento/conectado';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),planId=id(700),scope={organizationId:A,clientId:C};
const plan={contractVersion:1,catalogVersion:'aura-training-2026-12-09-v1',scope,planId,revision:1,title:'Treino ligado fictício',from:'2000-01-01',to:'2100-12-31',sessions:[{id:id(701),title:'Sessão A',blocks:[{id:id(702),title:'Exercício',kind:'single',rounds:1,restSeconds:90,items:[{id:id(703),exerciseId:'squat',mode:'reps',counting:'total',target:{min:8,max:12},loadKg:5,rir:2}]}]}]};
const good={mode:'recent',satisfied:true,sessionExpiresAt:null,reason:'none',maximumDays:null};
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
test('connected route stays disabled by default',async({page})=>{
 test.skip(enabled,'Default-off build only');await page.goto(path);await expect(page.getByRole('heading',{name:'Acompanhamento integrado indisponível'})).toBeVisible();
});
test('connected modules reuse scoped ports and preserve uncertain Recovery command across navigation and revalidation',async({page})=>{
 test.skip(!enabled,'Explicit connected fixture build only');test.setTimeout(60000);
 await page.setViewportSize({width:320,height:900});await fixture(page);
 let allowed=true,linked=true,stored=null,revision=0,original,attempts=0;
 const rpcCalls=[];
 await page.route('**/rest/v1/client_users**',r=>reply(r,linked?[{organization_id:A,client_id:C,user_id:U,revoked_at:null}]:[]));
 await page.route('**/rpc/aura_student_session_requirement',r=>reply(r,allowed?good:{...good,satisfied:false,reason:'mfa-required'}));
 await page.route('**/rpc/aura_student_*_v1',async r=>{
  const name=new URL(r.request().url()).pathname.split('/').at(-1),a=r.request().postDataJSON();rpcCalls.push(name);
  // Always about the caller, like the plan read itself: it takes no expected account and answers with the scope.
  if(name==='aura_student_plan_source_alert_v1'){expect(a).toEqual({p_org:A,p_client:C});return reply(r,{scope:{organizationId:A,clientId:C,userId:U},sourceWithdrawn:false});}
  expect(a.p_org).toBe(A);expect(a.p_client).toBe(C);expect(a.p_expected_user).toBe(U);
  if(name==='aura_student_training_plans_v1')return reply(r,{planIds:[planId],hasMore:false});
  if(name==='aura_student_training_read_v1'){expect(a.p_plan).toBe(planId);return reply(r,{active:{publicationRevision:2,plan},executions:[],hasMore:false});}
  if(name==='aura_student_recovery_day_v1')return reply(r,{revision,body:stored});
  if(name==='aura_student_recovery_window_v1')return reply(r,stored&&a.p_end===today?[{revision,body:stored}]:[]);
  if(name==='aura_student_recovery_write_v1'){
   attempts++;
   if(attempts===1){original=a;stored=a.p_body;revision++;return r.abort('failed');}
   expect(a).toEqual(original);return reply(r,{requestId:a.p_request,day:a.p_day,revision,removed:false,replayed:true});
  }
  if(name==='aura_student_nutrition_range_v1'){
   expect([7,30,90]).toContain(a.p_days);
   const rows=Array.from({length:a.p_days},(_,i)=>{const d=new Date(a.p_end+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+i-a.p_days+1);return {day:d.toISOString().slice(0,10),page:{meals:[],nextCursor:null}};});
   return reply(r,rows);
  }
  if(name==='aura_student_published_assessments_v1')return reply(r,[{id:id(710),assessed_on:today,weight_kg:80,height_cm:175,waist_cm:null}]);
  return reply(r,{code:'42501'},403);
 });
 await page.goto(path);const nav=page.getByRole('navigation',{name:'Módulos do acompanhamento'}),train=page.getByRole('region',{name:'Treino nativo'}),rec=page.getByRole('region',{name:'Recuperação pessoal'});
 if(process.env.NEXT_PUBLIC_AURA_TODAY==='1')await nav.getByRole('button',{name:'Treino',exact:true}).click();
 await expect(train).toContainText('Treino ligado fictício');
 await nav.getByRole('button',{name:'Recuperação',exact:true}).click();
 await expect(rec.getByRole('heading',{name:/Novo registo/})).toBeVisible();
 await rec.getByLabel('Horas',{exact:true}).fill('7');
 page.once('dialog',d=>d.dismiss());await nav.getByRole('button',{name:'Evolução',exact:true}).click();await expect(rec.getByLabel('Horas',{exact:true})).toHaveValue('7');
 page.once('dialog',d=>d.accept());await rec.getByRole('button',{name:'Validar registo'}).click();await expect(rec.getByRole('alert')).toContainText('Resultado por confirmar.');
 await nav.getByRole('button',{name:'Treino',exact:true}).click();await expect(rec).toBeVisible();await expect(page.getByText('Resolve primeiro a gravação pendente.',{exact:true})).toBeVisible();
 allowed=false;await page.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect(rec).not.toBeVisible();await expect(page.getByText('Não foi possível confirmar o acesso.',{exact:false})).toBeVisible();
 allowed=true;await page.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect(rec.getByRole('button',{name:'Repetir pedido exato'})).toBeVisible();
 page.once('dialog',d=>d.accept());await rec.getByRole('button',{name:'Repetir pedido exato'}).click();await expect(rec).toContainText('Registo confirmado.');expect(attempts).toBe(2);
 await nav.getByRole('button',{name:'Evolução',exact:true}).click();const evo=page.getByRole('region',{name:'Evolução pessoal',exact:true});
 await expect(evo.getByRole('region',{name:'Evolução da recuperação'})).toContainText('Sono médio declarado: 7 h 0 min');
 for(const period of ['7','30','90']){
  await evo.getByLabel('Período da evolução pessoal').selectOption(period);
  await expect(evo.getByRole('region',{name:'Evolução da nutrição'})).toContainText('0/'+period+' dias com refeições registadas');
  await expect(evo.getByRole('region',{name:'Evolução das avaliações'})).toContainText('1 avaliação publicada carregada');
 }
 expect(rpcCalls).toContain('aura_student_nutrition_range_v1');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 linked=false;await page.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect(evo).toHaveCount(0);await expect(page.getByText('Não tens um acompanhamento ativo nesta conta.')).toBeVisible();
});
