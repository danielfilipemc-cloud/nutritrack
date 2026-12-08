// USDA Release 6 (2007), PDF printed pages 5 and 8. Review-only subset.
import {COMPONENTS} from './catalog.mjs';
import {REVIEWED_SOURCE_SHA} from './catalog-pt.mjs';
export const RETENTION_SOURCE='https://www.ars.usda.gov/ARSUserFiles/80400525/Data/retn/retn06.pdf';
export const RETENTION_VERSION='USDA-RETN6-2007';
const ids=[1087,1089,1090,1091,1092,1093,1095,1162,1177,1178];
// Ca Fe Mg P K Na Zn C total folate B12; checked against table columns.
// Published rounded estimates, not evidence that each cell is measured true retention.
const rows=[
 ['0801',5,'CHICKEN,BROILED','broil-top-heat',[95,90,75,80,80,80,100,80,60,65]],
 ['0805',5,'CHICKEN,ROASTED','roast', [95,90,75,80,80,80,100,80,60,65]],
 ['0855',5,'CHICKEN,SIMMERED,WO/DRIPPINGS','simmer-discard-liquid',[80,90,65,70,60,70,100,80,60,50]],
 ['0856',5,'CHICKEN,SIMMERED,W/DRIPPINGS','simmer-keep-liquid',[100,100,100,100,100,100,100,85,70,65]],
 ['3308',8,'POTATOES,BOILED(PARED)DRAIN','boil-peeled-drain',[95,95,95,95,90,95,95,75,75,100]]
];
export const PROFILES=Object.freeze(rows.map(([code,page,description,method,values])=>Object.freeze({code,page,description,method,percent:Object.freeze(Object.fromEntries(ids.map((id,i)=>[id,values[i]])))})));
const chicken=new Map([[2646170,'Chicken, breast, boneless, skinless, raw'],[2646171,'Chicken, thigh, boneless, skinless, raw']]);
const potato=new Map([[2346401,'Potatoes, russet, without skin, raw']]);
const assert=(ok,message)=>{if(!ok)throw new RangeError(message);};
function match(food,ingredient,code){
 const profile=PROFILES.find(p=>p.code===code),map=code==='3308'?potato:chicken;
 assert(profile&&food?.source?.inputSha256===REVIEWED_SOURCE_SHA&&food.key==='usda:foundation:2026-04:'+food.fdcId&&map.get(food.fdcId)===food.description&&food.preparation==='raw'&&food.reviewFlags?.length===0,'Sem correspondência revista para alimento e fonte.');
 assert(ingredient?.foodKey===food.key&&ingredient.inputSha256===REVIEWED_SOURCE_SHA&&ingredient.preparation==='raw'&&ingredient.treatment==='processed'&&ingredient.method===profile.method&&typeof ingredient.id==='string'&&ingredient.id.length>0,'Método, ingrediente ou estado incompatível.');
 return profile;
}
export function candidateFactors(food,ingredient,{code,acceptGroupEstimate=false}={}){
 assert(acceptGroupEstimate===true,'Confirma que se trata de uma aproximação por grupo alimentar, não de uma medição.');
 const p=match(food,ingredient,code);
 return Object.fromEntries(ids.map(id=>[id,{foodKey:food.key,inputSha256:REVIEWED_SOURCE_SHA,ingredientId:ingredient.id,method:p.method,component:COMPONENTS[id][0],unit:COMPONENTS[id][1],basis:'published-usda-retention-estimate',fraction:p.percent[id]/100,reference:RETENTION_SOURCE,version:RETENTION_VERSION,code:p.code,page:p.page,groupEstimateAccepted:true}]));
}
export function verifyPublishedFactor(food,ingredient,key,factor){
 const expected=candidateFactors(food,ingredient,{code:factor.code,acceptGroupEstimate:factor.groupEstimateAccepted})[key];
 assert(expected&&Object.keys(expected).length===Object.keys(factor).length&&Object.entries(expected).every(([k,v])=>factor[k]===v),'Fator publicado alterado ou componente não suportado.');
 return {fraction:expected.fraction,evidence:{reference:expected.reference,version:expected.version,method:expected.method,component:expected.component,unit:expected.unit,basis:expected.basis,code:expected.code,page:expected.page,groupEstimateAccepted:true}};
}
