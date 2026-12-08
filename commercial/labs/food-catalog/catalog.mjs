// Candidate catalog, not a medical database or V1 meal importer.
export const SOURCE=Object.freeze({provider:'USDA FoodData Central',dataset:'Foundation Foods',release:'2026-04',license:'CC0-1.0',download:'https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_foundation_food_json_2026-04-30.zip',documentation:'https://fdc.nal.usda.gov/Foundation_Foods_Documentation/'});
export const COMPONENTS=Object.freeze({
 1003:['protein','G'],1004:['total-lipid','G'],1005:['carbohydrate-by-difference-including-fibre','G'],1008:['energy-reported','KCAL'],2047:['energy-atwater-general','KCAL'],2048:['energy-atwater-specific','KCAL'],
 1079:['dietary-fibre-total','G'],1051:['water','G'],1018:['alcohol-ethyl','G'],1087:['calcium','MG'],1089:['iron','MG'],1090:['magnesium','MG'],1091:['phosphorus','MG'],1092:['potassium','MG'],1093:['sodium','MG'],1095:['zinc','MG'],1106:['vitamin-a-rae','UG'],1114:['vitamin-d-d2-d3','UG'],1162:['vitamin-c','MG'],1177:['folate-total','UG'],1178:['vitamin-b12','UG']
});
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const posId=v=>Number.isSafeInteger(v)&&v>0;
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const readable=(v,max=1000)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const requireThat=(ok,message)=>{if(!ok)throw new Error(message);};
const amountOk=(x,unit)=>finite(x)&&x>=0&&x<=(unit==='G'?100:unit==='KCAL'?1000:unit==='MG'?100000:100000000);
// Only spelling aliases of the same mass unit; no numeric conversion.
const canonicalUnit=v=>typeof v==='string'&&['ug','µg','μg'].includes(v.toLowerCase())?'UG':typeof v==='string'?v.toUpperCase():null;
const foodKey=id=>'usda:foundation:2026-04:'+id;
function normalizeNutrient(n){
 requireThat(record(n)&&record(n.nutrient)&&posId(n.nutrient.id),'Invalid nutrient row');
 const {id,name,unitName}=n.nutrient;
 if(!Object.hasOwn(COMPONENTS,id))return null;
 const [component,unit]=COMPONENTS[id];
 requireThat(readable(name)&&canonicalUnit(unitName)===unit,'Unexpected nutrient unit or name: '+id);
 const value=n.amount===undefined||n.amount===null?null:n.amount;
 requireThat(value===null||amountOk(value,unit),'Invalid nutrient amount: '+id);
 const loq=n.loq===undefined||n.loq===null?null:n.loq;
 requireThat(loq===null||(finite(loq)&&loq>=0),'Invalid nutrient quantification limit');
 const derivation=record(n.foodNutrientDerivation)?n.foodNutrientDerivation:null;
 // Below/at LOQ is not reported as exact zero; preserve the supplied amount and limit.
 return {id,component,name,unit,sourceUnit:unitName,reportedAmount:value,loq,derivationCode:readable(derivation?.code,80)?derivation.code:null,sourceRowId:posId(n.id)?n.id:null};
}
function normalizedPortion(p){
 if(!record(p)||!posId(p.id)||!finite(p.amount)||p.amount<=0||!finite(p.gramWeight)||p.gramWeight<=0||p.gramWeight>100000)return null;
 const modifier=readable(p.modifier,200)?p.modifier:null;
 const unit=readable(p.measureUnit?.name,100)?p.measureUnit.name:null;
 const description=readable(p.portionDescription,300)?p.portionDescription:null;
 if(!modifier&&!unit&&!description)return null;
 // Preserve source serving descriptor, never translate "cup" to a universal ml/g.
 return {id:p.id,amount:p.amount,gramWeight:p.gramWeight,modifier,unit,description};
}
export function normalizeFoundationFood(food,sourceSha256){
 requireThat(record(food)&&food.dataType==='Foundation'&&posId(food.fdcId)&&readable(food.description),'Invalid Foundation food identity');
 requireThat(digest(sourceSha256),'Invalid input digest');
 requireThat(Array.isArray(food.foodNutrients)&&food.foodNutrients.length<=1000,'Invalid nutrient list');
 const rows=food.foodNutrients.map(normalizeNutrient).filter(Boolean);
 const nutrients=Object.fromEntries(Object.keys(COMPONENTS).map(key=>{
  const id=Number(key),matches=rows.filter(n=>n.id===id);
  if(matches.length!==1)return [key,{state:matches.length?'ambiguous':'missing',value:null,rows:matches}];
  const row=matches[0];
  const below=row.loq!==null&&row.loq>0&&row.reportedAmount!==null&&row.reportedAmount<=row.loq;
  return [key,{state:row.reportedAmount===null?'missing':below?'quantification-limit':'reported',value:below?null:row.reportedAmount,rows:matches}];
 }));
 const rawPortions=food.foodPortions??[];
 requireThat(Array.isArray(rawPortions)&&rawPortions.length<=1000,'Invalid portion list');
 const usable=rawPortions.map(normalizedPortion).filter(Boolean);
 const portions=usable.filter(p=>usable.filter(q=>q.id===p.id).length===1);
 const macroIds=[1003,1004,1005];
 const knownMass=macroIds.reduce((s,id)=>s+(nutrients[id].value??0),0);
 return {schemaVersion:1,key:foodKey(food.fdcId),fdcId:food.fdcId,description:food.description,source:{...SOURCE,inputSha256:sourceSha256,recordUrl:'https://fdc.nal.usda.gov/food-details/'+food.fdcId+'/nutrients'},basis:{amount:100,unit:'g',part:'edible'},preparation:'unreviewed',reviewStatus:'candidate',nutrients,portions,omittedPortionCount:rawPortions.length-portions.length,reviewFlags:[...(knownMass>101.5?['nominal-macro-mass']:[]),...(Object.values(nutrients).some(n=>n.state==='ambiguous')?['duplicate-component']:[])]};
}
export function importFoundation(raw,sourceSha256){
 requireThat(record(raw)&&Array.isArray(raw.FoundationFoods)&&raw.FoundationFoods.length>0&&raw.FoundationFoods.length<=10000,'Unexpected Foundation Foods archive');
 requireThat(digest(sourceSha256),'Invalid input digest');
 const seen=new Set(),foods=[],quarantine=[];
 for(const item of raw.FoundationFoods){
  if(posId(item?.fdcId)){requireThat(!seen.has(item.fdcId),'Duplicate food identity: '+item.fdcId);seen.add(item.fdcId);}
  try{foods.push(normalizeFoundationFood(item,sourceSha256));}catch(e){quarantine.push({fdcId:posId(item?.fdcId)?item.fdcId:null,reason:String(e.message).slice(0,200)});}
 }
 foods.sort((a,b)=>a.fdcId-b.fdcId);
 requireThat(foods.length>0,'No usable food candidates');
 return {schemaVersion:1,source:{...SOURCE,inputSha256:sourceSha256},status:'review-only',inputCount:raw.FoundationFoods.length,acceptedCount:foods.length,quarantinedCount:quarantine.length,foods,quarantine};
}
export function portionGrams(food,portionId,count){
 requireThat(posId(portionId)&&finite(count)&&count>0,'Invalid portion count');
 const match=food.portions.filter(p=>p.id===portionId);
 requireThat(match.length===1,'Portion does not belong to this food');
 const p=match[0],grams=p.gramWeight*(count/p.amount);
 requireThat(finite(grams)&&grams>0&&grams<=5000,'Invalid portion mass');
 return grams;
}
export function edibleGrams(food,grossG,evidence){
 requireThat(finite(grossG)&&grossG>0&&grossG<=5000,'Invalid gross mass');
 requireThat(record(evidence)&&evidence.foodKey===food.key&&evidence.inputSha256===food.source.inputSha256&&readable(evidence.reference,400)&&finite(evidence.fraction)&&evidence.fraction>0&&evidence.fraction<=1,'Food-specific edible fraction required');
 return grossG*evidence.fraction;
}
export function estimateEdiblePortion(food,grams){
 requireThat(finite(grams)&&grams>0&&grams<=5000,'Invalid edible mass');
 requireThat(!food.reviewFlags.includes('nominal-macro-mass'),'Review composition before estimation');
 return {foodKey:food.key,inputSha256:food.source.inputSha256,edibleG:grams,preparation:food.preparation,estimateOnly:true,components:Object.fromEntries(Object.keys(COMPONENTS).map(key=>[key,{unit:COMPONENTS[key][1],value:food.nutrients[key].state==='reported'?food.nutrients[key].value*grams/100:null}]))};
}
// No function to produce NutritionItemV1: US carbs/energy methods and provenance
// cannot be silently collapsed into the existing four-field persisted contract.
