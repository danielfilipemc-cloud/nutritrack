// Experimental mixed-method recipe calculation, not a medical or V1 writer.
// FAO: https://www.fao.org/4/y4705e/y4705e23.htm
// EuroFIR: https://www.eurofir.org/report-on-collection-of-rules-on-use-of-recipe-calculation-procedures-including-the-use-of-yield-and-retention-factors-for-imputing-nutrient-values-for-composite-foods/
import {COMPONENTS,SOURCE} from './catalog.mjs';
import {verifyPublishedFactor} from './retention-usda.mjs';
const keys=Object.keys(COMPONENTS);
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const text=(v,max=400)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const token=v=>typeof v==='string'&&/^[a-zA-Z0-9._:-]{1,120}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const num=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
const check=(condition,message)=>{if(!condition)throw new RangeError(message);};
const grams=n=>num(n,.001,50000);
const states=['raw','dry','as-sold','canned-drained-rinsed','cooked'];
const unitsMax={G:100,MG:100000,UG:100000000,KCAL:1000};
const owns=(o,k)=>Object.hasOwn(o,k);
const batches=new WeakSet();
function freeze(v){if(v&&typeof v==='object'&&!Object.isFrozen(v)){for(const child of Object.values(v))freeze(child);Object.freeze(v);}return v;}
function verifyFood(food,ingredient){
 check(obj(food)&&food.schemaVersion===1&&food.reviewStatus==='candidate'&&Array.isArray(food.reviewFlags)&&food.reviewFlags.length===0,'Alimento fora do catálogo de revisão.');
 check(food.key===ingredient.foodKey&&food.key==='usda:foundation:2026-04:'+food.fdcId&&Number.isSafeInteger(food.fdcId)&&food.fdcId>0&&food.source?.provider===SOURCE.provider&&food.source?.dataset===SOURCE.dataset&&food.source?.release===SOURCE.release&&digest(food.source?.inputSha256)&&food.source.inputSha256===ingredient.inputSha256,'Identidade ou versão do alimento diferente.');
 check(food.basis?.amount===100&&food.basis?.unit==='g'&&food.basis?.part==='edible'&&states.includes(food.preparation)&&food.preparation===ingredient.preparation,'Estado e parte edível devem corresponder à fonte.');
 check(obj(food.nutrients),'Composição indisponível.');
 for(const k of keys){
  const n=food.nutrients[k],[component,unit]=COMPONENTS[k];
  check(obj(n)&&['reported','missing','ambiguous','quantification-limit'].includes(n.state),'Estado de nutriente inválido.');
  if(n.state==='reported')check(num(n.value,0,unitsMax[unit])&&Array.isArray(n.rows)&&n.rows.length===1&&String(n.rows[0].id)===k&&n.rows[0].component===component&&n.rows[0].unit===unit&&n.rows[0].reportedAmount===n.value,'Nutriente incompatível com a fonte.');
  else check(n.value===null,'Nutriente desconhecido não pode ter valor utilizável.');
 }
}
function factorFor(ingredient,food,k){
 if(ingredient.treatment==='unchanged')return {fraction:1,evidence:null};
 if(!owns(ingredient.retention,k))return null;
 const f=ingredient.retention[k],[component,unit]=COMPONENTS[k];
 if(obj(f)&&f.basis==='published-usda-retention-estimate')return verifyPublishedFactor(food,ingredient,k,f);
 // True retention is amount remaining / initial amount, not concentration ratio.
 // Only loss/no-loss factors supported. Gains require a separate reviewed model.
 check(obj(f)&&f.foodKey===food.key&&f.inputSha256===food.source.inputSha256&&f.ingredientId===ingredient.id&&f.method===ingredient.method&&f.component===component&&f.unit===unit&&f.basis==='true-retention-fraction'&&num(f.fraction,0,1)&&text(f.reference)&&text(f.version,100),'Fator de retenção incompatível com ingrediente, método ou nutriente.');
 return {fraction:f.fraction,evidence:{reference:f.reference,version:f.version,method:f.method,component,unit,basis:f.basis}};
}
const metric=(k,value,missing=[])=>({component:COMPONENTS[k][0],unit:COMPONENTS[k][1],value,missing});
function sumMetrics(rows){
 return Object.fromEntries(keys.map(k=>{
  const missing=rows.flatMap(row=>row[k].missing);
  return [k,metric(k,missing.length?null:rows.reduce((s,row)=>s+row[k].value,0),missing)];
 }));
}
/**
 * batch.ingredients: {id,foodKey,inputSha256,preparation,edibleG,treatment,
 * method?,retention?}. "unchanged" means added in its source state and fully
 * included without further processing or discard.
 * batch.finished: null or {grams,kind:'measured-ready-to-serve',reference}.
 * All additions (oil/water/etc.) must be declared. No assumed yield or retention.
 */
export function prepareBatch(catalog,batch){
 check(obj(catalog)&&catalog.status==='review-only'&&Array.isArray(catalog.foods),'Catálogo de revisão necessário.');
 check(obj(batch)&&batch.schemaVersion===1&&token(batch.id)&&Array.isArray(batch.ingredients)&&batch.ingredients.length>=1&&batch.ingredients.length<=100,'Receita inválida.');
 check(batch.allInputsDeclared===true,'Confirma todos os ingredientes adicionados, incluindo água e gordura.');
 check(['homogeneous-assumption','not-established'].includes(batch.distribution),'Distribuição da receita por indicar.');
 const finished=batch.finished;
 check(finished===null||obj(finished)&&grams(finished.grams)&&finished.kind==='measured-ready-to-serve'&&text(finished.reference),'Peso final edível medido ou desconhecido.');
 const ids=new Set(),details=[];
 for(const i of batch.ingredients){
  check(obj(i)&&token(i.id)&&!ids.has(i.id)&&token(i.foodKey)&&digest(i.inputSha256)&&grams(i.edibleG),'Ingrediente ou quantidade inválida.');
  ids.add(i.id);
  check(i.treatment==='unchanged'||i.treatment==='processed','Indica se o ingrediente sofre preparação adicional.');
  if(i.treatment==='unchanged')check(i.method===undefined&&i.retention===undefined,'Não aplicar retenção a ingrediente sem preparação adicional.');
  else check(token(i.method)&&obj(i.retention)&&Object.keys(i.retention).every(k=>owns(COMPONENTS,k)),'Método e mapa de retenção explícitos necessários.');
  const matches=catalog.foods.filter(f=>f.key===i.foodKey);
  check(matches.length===1,'Alimento ausente ou ambíguo.');
  const food=matches[0];verifyFood(food,i);
  const applied={},nutrients={};
  for(const k of keys){
   const f=factorFor(i,food,k),n=food.nutrients[k];
   applied[k]=f;
   const missing=[];
   if(n.state!=='reported')missing.push({ingredientId:i.id,reason:'source-'+n.state});
   if(!f)missing.push({ingredientId:i.id,reason:'retention-not-provided'});
   nutrients[k]=metric(k,missing.length?null:n.value*i.edibleG/100*f.fraction,missing);
  }
  details.push({id:i.id,foodKey:food.key,inputSha256:food.source.inputSha256,preparation:food.preparation,edibleG:i.edibleG,treatment:i.treatment,method:i.method??null,applied,nutrients});
 }
 const inputMassG=details.reduce((s,i)=>s+i.edibleG,0);check(inputMassG<=50000,'Receita demasiado grande para esta versão.');
 const nutrients=sumMetrics(details.map(i=>i.nutrients)),finishedG=finished?.grams??null;
 // USDA carbohydrate-by-difference includes fibre. Do not count fibre twice.
 const knownMacroG=['1003','1004','1005'].reduce((s,k)=>s+details.reduce((n,i)=>n+(i.nutrients[k].value??0),0),0);
 const reviewRequired=finishedG!==null&&knownMacroG>finishedG*1.015+1e-8;
 const scale=(factor)=>Object.fromEntries(keys.map(k=>[k,metric(k,nutrients[k].value===null?null:nutrients[k].value*factor,nutrients[k].missing)]));
 const result=freeze({schemaVersion:1,id:batch.id,status:'review-only-estimate',distribution:batch.distribution,inputMassG,finishedG,finishedEvidence:finished===null?null:{grams:finished.grams,kind:finished.kind,reference:finished.reference},declaredYieldRatio:finishedG===null?null:finishedG/inputMassG,ingredients:details,nutrients,reviewRequired,per100g:finishedG===null||reviewRequired?null:scale(100/finishedG),limitations:['Estimativa dependente da fonte e da evidência de retenção fornecida, não confirmada pelo motor.','Sem fator implícito para perdas durante a confeção; não converte cru em cozinhado.','Hidratos USDA por diferença incluem fibra; métodos de energia permanecem separados.','Sem avaliação de adequação, alergénios, segurança alimentar ou absorção.']});
 batches.add(result);return result;
}
export function preparedPortion(batch,portion){
 check(obj(batch)&&batches.has(batch)&&!batch.reviewRequired,'Receita requer revisão ou recálculo.');
 check(batch.distribution==='homogeneous-assumption','Porção proporcional requer distribuição homogénea assumida.');
 check(obj(portion)&&['weighed','equal-share'].includes(portion.kind),'Tipo de porção inválido.');
 let fraction,edibleG;
 if(portion.kind==='weighed'){
  check(batch.finishedG!==null&&grams(portion.grams)&&portion.grams<=batch.finishedG,'Peso final medido necessário; porção não pode exceder a receita.');
  edibleG=portion.grams;fraction=edibleG/batch.finishedG;
 }else{
  check(Number.isInteger(portion.count)&&portion.count>=1&&portion.count<=1000,'Número de porções inválido.');
  fraction=1/portion.count;edibleG=batch.finishedG===null?null:batch.finishedG*fraction;
 }
 return freeze({status:'review-only-estimate',batchId:batch.id,kind:portion.kind,edibleG,fraction,nutrients:Object.fromEntries(keys.map(k=>[k,metric(k,batch.nutrients[k].value===null?null:batch.nutrients[k].value*fraction,batch.nutrients[k].missing.map(m=>({...m,batchId:batch.id})))])),assumption:'Porção representativa da mistura homogénea; não é uma medição da sua composição.'});
}
// Explicit allocations only, never all plan alternatives.
export function preparedMeal(allocations){
 check(Array.isArray(allocations)&&allocations.length>=1&&allocations.length<=24,'Refeição inválida.');
 const seen=new Set(),portions=[];
 for(const a of allocations){
  check(obj(a)&&token(a.batch?.id)&&!seen.has(a.batch.id),'Receita repetida ou inválida na refeição.');
  seen.add(a.batch.id);portions.push(preparedPortion(a.batch,a.portion));
 }
 return freeze({status:'review-only-estimate',portions,edibleG:portions.some(p=>p.edibleG===null)?null:portions.reduce((s,p)=>s+p.edibleG,0),nutrients:sumMetrics(portions.map(p=>p.nutrients)),consumptionDeclared:false});
}
