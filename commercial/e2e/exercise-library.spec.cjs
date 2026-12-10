const {test,expect}=require('@playwright/test');
const {fixture}=require('./fixtures.cjs');
const enabled=process.env.NEXT_PUBLIC_AURA_EXERCISE_LIBRARY==='1';
test('Exercise Library disabled by default',async({page})=>{
 test.skip(enabled,'Default-off build only');
 await page.goto('/exercicios');await expect(page.getByRole('heading',{name:'Biblioteca indisponível'})).toBeVisible();
});
test('Exercise Library filters, accent aliases, original schematic and mobile width',async({page})=>{
 test.skip(!enabled,'Explicit library fixture build only');
 await fixture(page);await page.setViewportSize({width:320,height:900});await page.goto('/exercicios');
 const lib=page.getByRole('region',{name:'Biblioteca de exercícios',exact:true});
 await expect(lib.getByText('16 exercícios encontrados',{exact:true})).toBeVisible();
 const search=lib.getByRole('searchbox',{name:'Pesquisar exercício, músculo ou material'});
 await search.fill('gemeos');await expect(lib.getByText('1 exercícios encontrados',{exact:true})).toBeVisible();
 await expect(lib.getByRole('heading',{name:'Elevação de calcanhares',exact:true})).toBeVisible();
 await lib.getByRole('button',{name:'Limpar filtros'}).click();
 await lib.getByRole('combobox',{name:'Região corporal',exact:true}).selectOption('lower');
 await lib.getByRole('combobox',{name:'Equipamento',exact:true}).selectOption('free');
 await lib.getByRole('combobox',{name:'Exigência técnica',exact:true}).selectOption('loaded');
 await expect(lib.getByText('2 exercícios encontrados',{exact:true})).toBeVisible();
 await expect(lib.getByRole('heading',{name:'Peso morto romeno',exact:true})).toBeVisible();
 await lib.getByRole('button',{name:'Limpar filtros'}).click();await search.fill('chair squat');
 const card=lib.locator('article').filter({has:page.getByRole('heading',{name:'Agachamento ao banco',exact:true})});
 await expect(card).toBeVisible();await card.getByText('Movimento e orientação',{exact:true}).click();
 await expect(card.getByRole('img',{name:'Agachamento ao banco — esquema de movimento'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
});
