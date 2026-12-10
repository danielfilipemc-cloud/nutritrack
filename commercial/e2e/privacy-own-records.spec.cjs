const {test,expect}=require('@playwright/test');
const {fixture,A,C,U,today}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_PRIVACY_OWN_RECORDS==='1';
const reply=(r,data,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
test('Own data route remains disabled by default',async({page})=>{
 test.skip(enabled,'Default-off build only');await page.goto('/aluno/privacidade');await expect(page.getByRole('heading',{name:'Privacidade indisponível'})).toBeVisible();
});
test('Own data export needs explicit confirmation, no active link, rejects denial and downloads only selected partial data',async({page})=>{
 test.skip(!enabled,'Explicit privacy fixture build only');await fixture(page);await page.setViewportSize({width:320,height:900});
 let allowed=true,calls=0;
 await page.route('**/rest/v1/client_users**',r=>reply(r,[]));
 await page.route('**/rpc/aura_privacy_own_records_v1',r=>{calls++;expect(r.request().postDataJSON()).toEqual({u:U});return allowed?reply(r,{format:'aura.own-authored-records.v1',completeAccountExport:false,userId:U,generatedAt:today+'T10:00:00Z',counts:{recovery:0,training:0,messages:1,checkins:0},data:{recovery:[],training:[],messages:[{organizationId:A,clientId:C,threadId:'00000000-0000-0000-0000-000000000701',seq:1,topic:'general',body:'Synthetic own message',sentAt:today+'T10:00:00Z'}],checkins:[]}}):reply(r,{code:'42501'},403);});
 await page.goto('/aluno/privacidade');const button=page.getByRole('button',{name:'Exportar registos próprios'});
 await expect(button).toBeVisible();expect(calls).toBe(0);
 page.once('dialog',d=>d.dismiss());await button.click();expect(calls).toBe(0);
 const download=page.waitForEvent('download');page.once('dialog',d=>d.accept());await button.click();const file=await download;
 expect(file.suggestedFilename()).toBe('aura-registos-proprios.json');const data=JSON.parse(await require('node:fs/promises').readFile(await file.path(),'utf8'));expect(data.completeAccountExport).toBe(false);expect(data.data.messages[0].body).toBe('Synthetic own message');expect(data.userId).toBe(U);
 await expect(page.getByText('Synthetic own message',{exact:true})).toHaveCount(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 allowed=false;page.once('dialog',d=>d.accept());await button.click();await expect(page.getByText('Não foi possível exportar.',{exact:false})).toBeVisible();
});
