const {test,expect}=require('@playwright/test');
const {fixture,A,C,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_SHOPPING==='1',path='/aluno/acompanhamento/conectado';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const scope={organizationId:A,clientId:C,userId:U};
const food=(label,amount)=>({label,source:'manual',quantity:{amount,unit:'g'},composition:{contractVersion:1,basis:{amount:100,unit:'g'},nutrients:{calories:100,protein:10,carbs:10,fat:2}}});
const dish=(...items)=>({source:'manual',items});
const body={title:'Synthetic private plan',notes:null,meals:[
 {id:id(701),label:'Almoço',time:null,primary:dish(food('Arroz cozido',125),food('Frango cru',100)),alternatives:[{id:id(702),label:'Ovos',dish:dish(food('Arroz cozido',50),food('Ovo',60))}]},
 {id:id(703),label:'Jantar',time:null,primary:dish(food('Arroz cozido',75)),alternatives:[]}
]};
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
test('Shopping derives selected preparations, adjusts pantry, exports and hides withdrawn plan',async({page})=>{
 test.skip(!enabled,'Explicit Shopping fixture build only');test.setTimeout(60000);
 await fixture(page);await page.setViewportSize({width:320,height:900});
 let withdrawn=false,linked=true,reads=0;
 await page.route('**/rest/v1/client_users**',r=>reply(r,linked?[{organization_id:A,client_id:C,user_id:U,revoked_at:null}]:[]));
 await page.route('**/rpc/aura_student_session_requirement',r=>reply(r,{mode:'recent',satisfied:true,sessionExpiresAt:null,reason:'none',maximumDays:null}));
 await page.route('**/rpc/aura_student_training_plans_v1',r=>reply(r,{planIds:[],hasMore:false}));
 await page.route('**/rpc/aura_student_nutrition_plan_read',r=>{const a=r.request().postDataJSON();expect(a.p_org).toBe(A);expect(a.p_client).toBe(C);reads++;return reply(r,{scope,revision:withdrawn?2:1,status:withdrawn?'withdrawn':'available',recordedAt:today+'T10:00:00Z',sourceLabel:'Synthetic plan',body:withdrawn?null:body});});
 await page.goto(path);
 const nav=page.getByRole('navigation',{name:'Módulos do acompanhamento'});await nav.getByRole('button',{name:'Compras',exact:true}).click();
 const view=page.getByRole('region',{name:'Lista de compras',exact:true}),rice=view.getByRole('article',{name:'Arroz cozido',exact:true});
 await expect(rice).toContainText('Planeado: 200 g');await view.getByRole('combobox',{name:'Período de compras',exact:true}).selectOption('3');
 await expect(rice).toContainText('Planeado: 600 g');
 await view.getByRole('combobox',{name:'Almoço — Opção principal',exact:true}).selectOption('2');
 await view.getByRole('combobox',{name:'Almoço — Ovos',exact:true}).selectOption('1');await expect(rice).toContainText('Planeado: 525 g');
 await rice.getByRole('textbox',{name:'Em casa — Arroz cozido'}).fill('100,5');
 await expect(rice).toContainText('A adquirir: 424,5 g');
 await rice.getByRole('combobox',{name:'Categoria — Arroz cozido'}).selectOption('pantry');
 await rice.getByRole('checkbox',{name:'Marcar Arroz cozido'}).check();
 await view.getByRole('checkbox',{name:'Mostrar apenas linhas por marcar'}).check();await expect(rice).toHaveCount(0);
 await view.getByRole('checkbox',{name:'Mostrar apenas linhas por marcar'}).uncheck();await expect(rice).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 const before=reads,download=page.waitForEvent('download');await view.getByRole('button',{name:'Exportar lista de compras'}).click();const file=await download;expect(file.suggestedFilename()).toBe('aura-lista-compras.txt');expect(reads).toBeGreaterThan(before);
 await expect(view.getByText('Lista exportada.',{exact:false})).toBeVisible();
 const handoff=page.waitForEvent('download');page.once('dialog',d=>d.accept());await view.getByRole('button',{name:'Preparar lista para Continente'}).click();const merchantFile=await handoff;expect(merchantFile.suggestedFilename()).toBe('aura-continente.json');
 const bytes=await require('node:fs/promises').readFile(await merchantFile.path(),'utf8');const handoffData=JSON.parse(bytes);expect(handoffData.format).toBe('aura-shopping-handoff-v1');expect(handoffData.items.some(x=>x.label==='Arroz cozido')).toBe(false);expect(bytes).not.toContain(U);expect(bytes).not.toContain(A);expect(bytes).not.toContain('Synthetic private plan');
 await expect(view.getByText('Lista exportada.',{exact:false})).toBeVisible();

 withdrawn=true;await view.getByRole('button',{name:'Atualizar plano da lista'}).click();await expect(view.getByText('O plano foi retirado.',{exact:false})).toBeVisible();await expect(rice).toHaveCount(0);await expect(view.getByRole('button',{name:'Exportar lista de compras'})).toHaveCount(0);
 linked=false;await page.getByRole('button',{name:'Verificar sessão',exact:true}).click();await expect(view).toHaveCount(0);
});
