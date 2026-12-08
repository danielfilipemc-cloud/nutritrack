// Explicit projection of three records from reviewed artifact 16171732898.
// Not full composition, a cooked food record, or a V1 writer.
import {normalizeFoundationFood} from './catalog.mjs';
import {REVIEWED_SOURCE_SHA,PT_CANDIDATES,localizeCandidates,searchCandidates} from './catalog-pt.mjs';
import {PROFILES,candidateFactors,RETENTION_SOURCE,RETENTION_VERSION} from './retention-usda.mjs';
import {prepareBatch} from './recipe-preparation.mjs';
const selected=[
 [1087,'Cálcio','mg','Calcium, Ca'],[1089,'Ferro','mg','Iron, Fe'],[1092,'Potássio','mg','Potassium, K'],[1162,'Vitamina C','mg','Vitamin C, total ascorbic acid'],[1178,'Vitamina B12','µg','Vitamin B-12']
];
const rows=[
 [2646170,'Chicken, breast, boneless, skinless, raw','Peito de frango cru, sem osso nem pele',[[1087,33295226,3.94],[1089,33295209,.354],[1092,33295212,330]]],
 [2646171,'Chicken, thigh, boneless, skinless, raw','Coxa de frango crua, sem osso nem pele',[[1087,33295244,5.65],[1089,33295227,.602],[1092,33295230,272]]],
 [2346401,'Potatoes, russet, without skin, raw','Batata Russet crua, sem pele',[[1087,28912062,7.8],[1089,28912036,.384],[1092,28912039,450],[1162,28912043,10.9]]]
];
const foods=rows.map(([fdcId,description,label,data])=>({...normalizeFoundationFood({fdcId,description,dataType:'Foundation',foodNutrients:data.map(([id,rowId,amount])=>({id:rowId,nutrient:{id,name:selected.find(n=>n[0]===id)[3],unitName:'mg'},amount,foodNutrientDerivation:{code:'A'}}))},REVIEWED_SOURCE_SHA),preparation:'raw',label}));
const labels={roast:'Assado no forno','broil-top-heat':'Grelhado por calor direto superior (grill do forno)','simmer-discard-liquid':'Cozido em lume brando, descartar os líquidos','simmer-keep-liquid':'Cozido em lume brando, aproveitar os líquidos','boil-peeled-drain':'Cozer sem pele e escorrer','air-fryer':'Air fryer',steam:'Vapor','grill-other':'Grelhado (outro método)',saute:'Salteado',stew:'Estufado ou sopa',reheat:'Reaquecido'};
const mapping=id=>id===2346401?['3308']:['0805','0801','0855','0856'];
export const previewFoods=Object.freeze(foods.map(f=>Object.freeze({id:f.fdcId,label:f.label})));
export function previewMethods(foodId){
 if(!foods.some(f=>f.fdcId===foodId))return [];
 return Object.entries(labels).map(([id,label])=>({id,label,supported:PROFILES.some(p=>mapping(foodId).includes(p.code)&&p.method===id)}));
}
export function preparationPreview({foodId,method,grams,acceptGroupEstimate}){
 const food=foods.find(f=>f.fdcId===foodId);
 if(!food||!Object.hasOwn(labels,method)||typeof grams!=='number'||!Number.isFinite(grams)||grams<.001||grams>5000)throw new RangeError('Escolhe o alimento, método e peso edível cru válido.');
 const profile=PROFILES.find(p=>mapping(foodId).includes(p.code)&&p.method===method);
 const metrics=selected.map(([id,label,unit])=>({id,label,unit,initial:food.nutrients[id].value===null?null:food.nutrients[id].value*grams/100,retained:null,factorPercent:null}));
 const source={foodId,description:food.description,url:food.source.recordUrl,inputSha256:REVIEWED_SOURCE_SHA};
 if(!profile||acceptGroupEstimate!==true)return {status:profile?'confirmation-required':'unsupported',source,metrics,profile:null};
 const ingredient={id:'preview-ingredient',foodKey:food.key,inputSha256:REVIEWED_SOURCE_SHA,preparation:'raw',edibleG:grams,treatment:'processed',method};
 ingredient.retention=candidateFactors(food,ingredient,{code:profile.code,acceptGroupEstimate:true});
 // Isolated contribution of the selected ingredient. No other inputs are modeled.
 const batch=prepareBatch({status:'review-only',foods:[food]},{schemaVersion:1,id:'ingredient-preview',ingredients:[ingredient],allInputsDeclared:true,distribution:'not-established',finished:null});
 return {status:'estimate',source,metrics:metrics.map(n=>({...n,retained:batch.nutrients[n.id].value,factorPercent:profile.percent[n.id]??null})),profile:{code:profile.code,page:profile.page,version:RETENTION_VERSION,url:RETENTION_SOURCE}};
}
export function verifyPreviewSource(catalog){
 if(catalog?.source?.inputSha256!==REVIEWED_SOURCE_SHA)throw Error('Source hash mismatch');
 for(const f of foods){
  const found=catalog.foods.filter(x=>x.fdcId===f.fdcId);
  if(found.length!==1||found[0].description!==f.description||found[0].reviewFlags.length)throw Error('Source identity mismatch');
  for(const [id] of selected){
   const a=f.nutrients[id],b=found[0].nutrients[id];
   if(a.state!==b.state||a.value!==b.value||a.rows.length!==b.rows.length||a.rows.some((r,i)=>Object.entries(r).some(([k,v])=>v!==b.rows[i][k])))throw Error('Source nutrient mismatch '+f.fdcId+'/'+id);
  }
 }
 return {foods:foods.length,components:selected.length,checks:foods.length*selected.length};
}

const directory={candidates:PT_CANDIDATES.map(([fdcId,description,name,preparation,aliases])=>({fdcId,description,preparation,localization:{name,aliases}}))};
export function searchFoodDirectory(query){
 return searchCandidates(directory,query,{limit:26}).map(f=>({id:f.fdcId,name:f.localization.name,description:f.description,preparation:f.preparation,url:'https://fdc.nal.usda.gov/food-details/'+f.fdcId+'/nutrients',canPreview:foods.some(p=>p.fdcId===f.fdcId)}));
}
export function verifyFoodDirectory(catalog){
 const localized=localizeCandidates(catalog);
 if(localized.omitted.length||localized.candidates.length!==PT_CANDIDATES.length)throw Error('Editorial food identity mismatch');
 return {verified:localized.candidates.length};
}
