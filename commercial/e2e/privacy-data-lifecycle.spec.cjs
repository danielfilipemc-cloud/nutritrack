const {test,expect}=require('@playwright/test');
const {fixture,A,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_DATA_LIFECYCLE==='1';
const stamp=today+'T10:00:00Z',cid='00000000-0000-0000-0000-000000000701',subject='00000000-0000-0000-0000-000000000004';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
test('Lifecycle retention route disabled by default',async({page})=>{
 test.skip(enabled,'Default-off build only');await page.goto('/negocio/privacidade/conservacao');await expect(page.getByRole('heading',{name:'Propostas de conservação indisponíveis'})).toBeVisible();
});
test('Consent history is explicitly loaded and cannot masquerade as effective permission',async({page})=>{
 test.skip(!enabled,'Explicit lifecycle build only');await fixture(page);let calls=0;
 await page.route('**/rpc/aura_privacy_consent_history_v1',r=>{calls++;expect(r.request().postDataJSON()).toEqual({u:U,after_id:null});return reply(r,{userId:U,historicalOnly:true,items:[{id:cid,organizationId:A,purpose:'progress_photos',documentVersion:'fixture-v1',accepted:false,recordedAt:stamp}],nextCursor:null});});
 await page.goto('/aluno/privacidade');const panel=page.getByRole('region',{name:'Histórico de consentimentos'});
 await expect(panel).toBeVisible();expect(calls).toBe(0);
 await panel.getByRole('button',{name:'Consultar declarações'}).click();await expect(panel.getByText('Fotografias de evolução — Retirada registada')).toBeVisible();await expect(panel.getByText('uma autorização atual',{exact:false})).toBeVisible();
 await panel.getByRole('button',{name:'Ocultar histórico'}).click();await expect(panel.getByText('fixture-v1',{exact:false})).toHaveCount(0);
});
test('Owner explicitly previews an erasure case without a destructive control',async({page})=>{
 test.skip(!enabled,'Explicit lifecycle build only');await fixture(page);await page.setViewportSize({width:320,height:900});let calls=0;
 const item={id:cid,organizationId:A,kind:'erasure',status:'in_review',revision:2,blockReason:null,outcome:null,createdAt:stamp,updatedAt:stamp,subjectId:subject,reference:null};
 await page.route('**/rpc/aura_privacy_cases_read_v1',r=>{const a=r.request().postDataJSON();return reply(r,{organizationId:A,organizations:[],items:[item],nextCursor:null,selected:a.selected===cid?item:null,events:a.selected===cid?[{revision:1,operation:'create',recordedAt:stamp},{revision:2,operation:'review',recordedAt:stamp}]:[]});});
 await page.route('**/rpc/aura_privacy_erasure_preview_v1',r=>{calls++;expect(r.request().postDataJSON()).toEqual({u:U,o:A,cid,expected:2});return reply(r,{format:'aura.erasure-preview.v1',organizationId:A,caseId:cid,caseRevision:2,generatedAt:stamp,complete:false,executionAllowed:false,own:{links:1,personalMeals:0,recoveryValues:1,recoveryTombstones:0,trainingPublications:1,trainingExecutions:1,trainingReviews:0,threads:1,messagesSent:2,messagesReceived:1,checkins:1,photos:0,photoTombstones:0,photoShareAssociations:0,resultShareEvents:0,legacyConsentEvents:0,legacyPrivacyRequests:0,assistedCases:1},linkedCandidates:{profiles:1,assessments:0,assessmentVersions:0,objectives:0,agreements:0,financeObligations:0,financeEntries:0,convertedCrmLeads:0},staffMembership:false,legacyRetentionConfigured:false});});
 await page.goto('/negocio/privacidade?org='+A);
 await page.getByRole('button',{name:'Consultar pedido 000701'}).click();
 const panel=page.getByRole('region',{name:'Inventário não destrutivo'});await expect(panel).toBeVisible();expect(calls).toBe(0);
 await panel.getByRole('button',{name:'Simular inventário de eliminação'}).click();await expect(panel.getByText('Eliminação não autorizada.')).toBeVisible();await expect(panel.locator('dl div').filter({hasText:'Mensagens enviadas'})).toContainText('2');
 await expect(panel.getByRole('button',{name:/^Eliminar/})).toHaveCount(0);
 await panel.getByRole('button',{name:'Ocultar inventário'}).click();await expect(panel.getByText('Mensagens enviadas')).toHaveCount(0);
});
test('Owner creates inactive category proposal with explicit anchor and no preselected duration',async({page})=>{
 test.skip(!enabled,'Explicit lifecycle build only');await fixture(page);await page.setViewportSize({width:320,height:900});let item=null;
 await page.route('**/rpc/aura_privacy_retention_proposals_read_v1',r=>reply(r,{organizationId:A,effective:false,items:item?[item]:[]}));
 await page.route('**/rpc/aura_privacy_retention_proposal_save_v1',r=>{const a=r.request().postDataJSON();expect(a.u).toBe(U);expect(a.o).toBe(A);expect(a.cat).toBe('photos');expect(a.expected).toBe(0);expect(a.b).toEqual({mode:'time-limited',days:30,anchor:'end-of-service',reference:'fixture_review'});item={category:a.cat,revision:1,...a.b,recordedAt:stamp};return reply(r,{category:a.cat,requestId:a.rid,revision:1,replayed:false});});
 await page.goto('/negocio/privacidade/conservacao?org='+A);const panel=page.getByRole('region',{name:'Propostas de conservação'});
 await panel.getByLabel('Categoria',{exact:true}).selectOption('photos');await panel.getByLabel('Tipo de proposta').selectOption('time-limited');
 await expect(panel.getByLabel('Duração proposta (dias)')).toHaveValue('');await panel.getByLabel('Duração proposta (dias)').fill('30');
 await panel.getByLabel('Evento inicial proposto').selectOption('end-of-service');await panel.getByLabel('Referência de revisão (sem dados pessoais)').fill('fixture_review');
 page.once('dialog',d=>d.accept());await panel.getByRole('button',{name:'Guardar proposta'}).click();
 await expect(panel.getByText('Proposta registada. Nenhuma regra foi ativada.')).toBeVisible();
 await expect(panel.locator('dl div').filter({hasText:'Fotografias'})).toContainText('30 dias (proposta)');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
});
