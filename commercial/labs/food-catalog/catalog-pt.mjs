// Editorial translations of exact FDC descriptions from the first real import.
// Not Portuguese food equivalence; no nutritional values are copied or invented.
export const REVIEWED_SOURCE_SHA='27d1fe3fd89edfbe528ed915da5619320e1d004d4594603a1b19bdb1511590cc';
export const PT_CANDIDATES=Object.freeze([
 [748608,'Oil, olive, extra virgin','Azeite virgem extra','as-sold',['azeite']],
 [746784,'Sugars, granulated','Açúcar granulado','as-sold',['acucar']],
 [789828,'Butter, stick, unsalted','Manteiga sem sal','as-sold',['manteiga']],
 [790577,'Onions, red, raw','Cebola roxa, crua','raw',['cebola']],
 [790646,'Onions, yellow, raw','Cebola amarela, crua','raw',['cebola']],
 [1104647,'Garlic, raw','Alho, cru','raw',['alho']],
 [2346388,'Lettuce, iceberg, raw','Alface iceberg, crua','raw',['alface']],
 [2346393,'Nuts, almonds, whole, raw','Amêndoa inteira, crua','raw',['amendoas']],
 [2346394,'Nuts, walnuts, English, halves, raw','Noz comum, em metades, crua','raw',['nozes']],
 [2346398,'Pineapple, raw','Ananás, cru','raw',['abacaxi']],
 [2346400,'Beans, snap, green, raw','Feijão-verde, cru','raw',['feijao verde']],
 [2346401,'Potatoes, russet, without skin, raw','Batata Russet, sem pele, crua','raw',['batata']],
 [2346404,'Sweet potatoes, orange flesh, without skin, raw','Batata-doce de polpa laranja, sem pele, crua','raw',['batata doce']],
 [2346406,'Cucumber, with peel, raw','Pepino com casca, cru','raw',['pepino']],
 [2346409,'Strawberries, raw','Morango, cru','raw',['morangos']],
 [2346410,'Raspberries, raw','Framboesa, crua','raw',['framboesas']],
 [2346411,'Blueberries, raw','Mirtilo, cru','raw',['mirtilos']],
 [2512380,'Rice, brown, long grain, unenriched, raw','Arroz integral de grão longo, não enriquecido, cru','raw',['arroz integral']],
 [2512381,'Rice, white, long grain, unenriched, raw','Arroz branco de grão longo, não enriquecido, cru','raw',['arroz']],
 [2644282,'Chickpeas, (garbanzo beans, bengal gram), dry','Grão-de-bico seco','dry',['grao de bico']],
 [2644283,'Lentils, dry','Lentilhas secas','dry',['lentilhas']],
 [2644288,'Chickpeas (garbanzo beans, bengal gram), canned, sodium added, drained and rinsed','Grão-de-bico em conserva, com sódio adicionado, escorrido e passado por água','canned-drained-rinsed',['grao de bico']],
 [2646170,'Chicken, breast, boneless, skinless, raw','Peito de frango, sem osso nem pele, cru','raw',['frango']],
 [2646171,'Chicken, thigh, boneless, skinless, raw','Coxa de frango, sem osso nem pele, crua','raw',['frango']],
 [2710832,'Mandarin, seedless, peeled, raw','Tangerina sem sementes, descascada, crua','raw',['tangerina']],
 [2727584,'Leeks, bulb and greens, root removed, raw','Alho-francês, bolbo e folhas, sem raiz, cru','raw',['alho frances']]
]);
const fold=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-PT').replace(/[^a-z0-9]+/g,' ').trim();
export function localizeCandidates(catalog){
 if(catalog?.source?.inputSha256!==REVIEWED_SOURCE_SHA||catalog.source.release!=='2026-04'||catalog.source.dataset!=='Foundation Foods'||catalog.status!=='review-only')throw Error('Fonte não corresponde à revisão editorial.');
 const candidates=[],omitted=[];
 for(const [id,description,name,preparation,aliases] of PT_CANDIDATES){
  const matches=catalog.foods.filter(f=>f.fdcId===id);
  if(matches.length!==1||matches[0].description!==description||matches[0].source.inputSha256!==REVIEWED_SOURCE_SHA||matches[0].reviewFlags.length){omitted.push(id);continue;}
  candidates.push({...matches[0],localization:{language:'pt-PT',name,aliases,preparation,classification:'editorial-candidate',marketEquivalence:'not-established'},preparation});
 }
 return {status:'review-only',source:catalog.source,candidates,omitted};
}
export function searchCandidates(localized,query,{preparation=null,limit=20}={}){
 if(typeof query!=='string'||query.length>100||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Pesquisa inválida.');
 const tokens=fold(query).split(' ').filter(Boolean);
 if(!tokens.length)return [];
 return localized.candidates.filter(f=>(preparation===null||f.preparation===preparation)&&tokens.every(token=>fold([f.localization.name,...f.localization.aliases].join(' ')).includes(token))).sort((a,b)=>a.localization.name.localeCompare(b.localization.name,'pt-PT')||a.fdcId-b.fdcId).slice(0,limit);
}
