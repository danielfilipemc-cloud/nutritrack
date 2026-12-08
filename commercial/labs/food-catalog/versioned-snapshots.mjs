// Server/offline candidate; no browser import, V1 conversion or trusted client writes.
import {createHash} from 'node:crypto';
import {importFoundation,portionGrams} from './catalog.mjs';
import {localizeCandidates,REVIEWED_SOURCE_SHA} from './catalog-pt.mjs';
import {candidateFactors} from './retention-usda.mjs';
import {prepareBatch,preparedPortion} from './recipe-preparation.mjs';
export const ENGINE='aura-preparation-2026-12-08-v1';
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const token=v=>typeof v==='string'&&/^[a-zA-Z0-9._:-]{1,120}$/.test(v);
const label=v=>typeof v==='string'&&v.trim().length>0&&v.length<=120&&!/[\x00-\x1f\x7f]/.test(v);
const num=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const check=(condition,message)=>{if(!condition)throw new RangeError(message);};
function exact(v,keys){check(obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)),'Unexpected contract fields');}
function canonical(value,depth=0){
 check(depth<=24,'Snapshot too deep');
 if(value===null||typeof value==='string'||typeof value==='boolean')return JSON.stringify(value);
 if(typeof value==='number'){check(Number.isFinite(value),'Nonfinite snapshot value');return JSON.stringify(value);}
 if(Array.isArray(value))return '['+value.map(v=>canonical(v,depth+1)).join(',')+']';
 check(obj(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null),'Invalid snapshot object');
 return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k],depth+1)).join(',')+'}';
}
const sha=s=>createHash('sha256').update(s,'utf8').digest('hex');
function envelope(payload){
 const canonicalJson=canonical(payload);
 check(Buffer.byteLength(canonicalJson,'utf8')<=1000000,'Snapshot too large');
 return Object.freeze({sha256:sha(canonicalJson),canonicalJson});
}
export function readEnvelope(snapshot){
 exact(snapshot,['sha256','canonicalJson']);
 check(hash(snapshot.sha256)&&typeof snapshot.canonicalJson==='string'&&Buffer.byteLength(snapshot.canonicalJson,'utf8')<=1000000&&sha(snapshot.canonicalJson)===snapshot.sha256,'Snapshot digest mismatch');
 const payload=JSON.parse(snapshot.canonicalJson);
 check(canonical(payload)===snapshot.canonicalJson,'Noncanonical snapshot bytes');
 return payload;
}
/** Trusted importer/fixture only. A digest verifies bytes, not source authenticity. */
export function freezeFoodRecord(food){
 check(obj(food)&&food.schemaVersion===1&&food.reviewStatus==='candidate'&&Array.isArray(food.reviewFlags)&&food.reviewFlags.length===0&&hash(food.source?.inputSha256)&&token(food.key)&&food.preparation!=='unreviewed','Food is not a classified review candidate');
 return envelope({schemaVersion:2,kind:'food-snapshot',food});
}
/** Exact archived source bytes, not a catalog supplied by an untrusted client. */
export function importVersionedFoods(bytes){
 check(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=50000000,'Invalid archive payload');
 const sourceSha=createHash('sha256').update(bytes).digest('hex');
 check(sourceSha===REVIEWED_SOURCE_SHA,'Source changed; new review required');
 const catalog=importFoundation(JSON.parse(bytes.toString('utf8')),sourceSha),localized=localizeCandidates(catalog);
 check(localized.omitted.length===0,'Editorial source identity mismatch');
 return localized.candidates.map(freezeFoodRecord);
}
function getFood(snapshots,id){
 const matches=snapshots.filter(s=>s.sha256===id);
 check(hash(id)&&matches.length===1,'Food snapshot unavailable or ambiguous');
 const payload=readEnvelope(matches[0]);
 exact(payload,['schemaVersion','kind','food']);
 check(payload.schemaVersion===2&&payload.kind==='food-snapshot','Wrong snapshot kind');
 return payload.food;
}
function identity(input){
 check(uuid(input.organizationId)&&uuid(input.clientId)&&uuid(input.recipeId)&&Number.isSafeInteger(input.revision)&&input.revision>=1&&input.revision<=2147483647,'Invalid recipe identity');
 check(input.revision===1?input.parentSha===null:hash(input.parentSha),'Invalid parent reference');
}
function verifyParent(input,parent){
 if(input.revision===1){check(parent===null,'First revision cannot have parent');return;}
 const p=readEnvelope(parent);
 check(parent.sha256===input.parentSha&&p.schemaVersion===2&&p.kind==='recipe-snapshot'&&p.input.organizationId===input.organizationId&&p.input.clientId===input.clientId&&p.input.recipeId===input.recipeId&&p.input.revision===input.revision-1,'Wrong parent recipe revision or scope');
}
/** Only explicit source portion or edible mass. No gross/volume inference. */
function quantity(food,q){
 check(obj(q),'Invalid quantity');
 if(q.kind==='edible-grams'){exact(q,['kind','grams']);check(num(q.grams,.001,5000),'Invalid edible mass');return q.grams;}
 exact(q,['kind','portionId','count']);
 check(q.kind==='source-portion'&&Number.isSafeInteger(q.portionId)&&num(q.count,.001,1000),'Invalid source portion');
 return portionGrams(food,q.portionId,q.count);
}
function createRecipe(input,snapshots){
 exact(input,['organizationId','clientId','recipeId','revision','parentSha','title','ingredients','finished','distribution','serving']);
 identity(input);
 check(label(input.title)&&Array.isArray(input.ingredients)&&input.ingredients.length>=1&&input.ingredients.length<=8&&Array.isArray(snapshots)&&snapshots.length<=1000,'Invalid recipe draft');
 const foods=new Map(),ingredients=[];
 for(const i of input.ingredients){
  exact(i,['id','foodSnapshotSha','quantity','treatment','method','profileCode','acceptGroupEstimate']);
  check(token(i.id)&&typeof i.acceptGroupEstimate==='boolean','Invalid ingredient');
  const food=getFood(snapshots,i.foodSnapshotSha),prior=foods.get(food.key);
  // Current preparation engine uses food key as identity; reject two revisions
  // of the same key in one recipe instead of substituting one of them.
  check(!prior||prior.sha===i.foodSnapshotSha,'Conflicting versions of one food in recipe');
  foods.set(food.key,{sha:i.foodSnapshotSha,food});
  const item={id:i.id,foodKey:food.key,inputSha256:food.source.inputSha256,preparation:food.preparation,edibleG:quantity(food,i.quantity),treatment:i.treatment};
  if(i.treatment==='unchanged')check(i.method===null&&i.profileCode===null&&i.acceptGroupEstimate===false,'Unexpected cooking profile');
  else{
   check(i.treatment==='processed'&&token(i.method),'Invalid preparation method');
   item.method=i.method;
   if(i.profileCode===null){check(i.acceptGroupEstimate===false,'No group estimate selected');item.retention={};}
   else item.retention=candidateFactors(food,item,{code:i.profileCode,acceptGroupEstimate:i.acceptGroupEstimate});
  }
  ingredients.push(item);
 }
 const batch=prepareBatch({status:'review-only',foods:[...foods.values()].map(x=>x.food)},{schemaVersion:1,id:input.recipeId,ingredients,allInputsDeclared:true,distribution:input.distribution,finished:input.finished});
 check(!batch.reviewRequired,'Recipe mass requires review');
 let portion=null;
 if(input.serving!==null){
  check(obj(input.serving),'Invalid serving');
  exact(input.serving,input.serving.kind==='weighed'?['kind','grams']:['kind','count']);
  portion=preparedPortion(batch,input.serving);
 }
 // Store exact original inputs and computed values. Do not silently recompute
 // with a different engine or catalog version when reading a historical recipe.
 return envelope({schemaVersion:2,kind:'recipe-snapshot',engine:ENGINE,input,foodSnapshotShas:[...new Set(input.ingredients.map(i=>i.foodSnapshotSha))].sort(),estimate:{inputMassG:batch.inputMassG,finishedG:batch.finishedG,declaredYieldRatio:batch.declaredYieldRatio,nutrients:batch.nutrients,per100g:batch.per100g,portion,ingredients:batch.ingredients}});
}
export function freezeRecipe(input,snapshots,parent=null){
 identity(input);verifyParent(input,parent);
 return createRecipe(input,snapshots);
}
/** Read and recompute only with this exact engine. An older engine must be
 * retained as a versioned implementation, not relabeled as the current one. */
export function verifyRecipe(snapshot,snapshots,parent=null){
 const p=readEnvelope(snapshot);
 check(p.schemaVersion===2&&p.kind==='recipe-snapshot'&&p.engine===ENGINE,'Unsupported recipe or calculation version');
 const rebuilt=freezeRecipe(p.input,snapshots,parent);
 check(rebuilt.sha256===snapshot.sha256&&rebuilt.canonicalJson===snapshot.canonicalJson,'Stored recipe does not match calculation');
 return p;
}

// V2 plan and diary candidates. Server-side only. All references are resolved
// from a trusted repository, not a catalog or computed values supplied by the UI.
export const PLAN_ENGINE='aura-plan-2026-12-08-v1';
function scopedRevision(input,idKey,parent,kind,extraScope=[]){
 check(uuid(input.organizationId)&&uuid(input.clientId)&&uuid(input[idKey])&&Number.isInteger(input.revision)&&input.revision>=1&&input.revision<=2147483647,'Invalid document scope');
 for(const k of extraScope)check(uuid(input[k]),'Invalid personal scope');
 if(input.revision===1){check(input.parentSha===null&&parent===null,'First revision cannot have parent');return;}
 const p=readEnvelope(parent);
 check(hash(input.parentSha)&&parent.sha256===input.parentSha&&p.schemaVersion===2&&p.kind===kind&&p.input.revision===input.revision-1&&['organizationId','clientId',idKey,...extraScope].every(k=>p.input[k]===input[k]),'Wrong parent revision or scope');
}
function sourceRecipe(ref,recipes,foods,scope){
 exact(ref,['recipeId','revision','snapshotSha']);
 check(uuid(ref.recipeId)&&Number.isInteger(ref.revision)&&ref.revision>=1&&hash(ref.snapshotSha),'Invalid recipe reference');
 const matches=recipes.filter(r=>r.snapshot?.sha256===ref.snapshotSha);
 check(matches.length===1,'Exact recipe snapshot unavailable or ambiguous');
 const r=verifyRecipe(matches[0].snapshot,foods,matches[0].parent??null);
 check(r.input.organizationId===scope.organizationId&&r.input.clientId===scope.clientId&&r.input.recipeId===ref.recipeId&&r.input.revision===ref.revision,'Recipe reference scope/version mismatch');
 check(r.estimate.portion!==null,'An explicit representative recipe portion is required');
 return r.estimate.portion;
}
function metricSummary(portion){
 return Object.fromEntries(Object.entries(portion.nutrients).map(([k,n])=>[k,{component:n.component,unit:n.unit,value:n.value}]));
}
function sumSelections(options){
 const metrics=options.map(o=>o.nutrients);
 return Object.fromEntries(Object.keys(metrics[0]).map(k=>{
  const n=metrics[0][k];
  check(metrics.every(m=>m[k]?.unit===n.unit&&m[k]?.component===n.component),'Incompatible nutrient definitions');
  const unknown=options.filter(o=>o.nutrients[k].value===null).map(o=>o.id);
  return [k,{component:n.component,unit:n.unit,value:unknown.length?null:metrics.reduce((s,m)=>s+m[k].value,0),unknownOptionIds:unknown}];
 }));
}
function createPlan(input,recipes,foods,parent){
 exact(input,['organizationId','clientId','planId','revision','parentSha','title','meals']);
 scopedRevision(input,'planId',parent,'plan-snapshot');
 check(label(input.title)&&Array.isArray(input.meals)&&input.meals.length>=1&&input.meals.length<=12&&Array.isArray(recipes)&&recipes.length<=1000&&Array.isArray(foods)&&foods.length<=1000,'Invalid plan');
 const ids=new Set(),refs=new Map();
 function reserve(id){check(uuid(id)&&!ids.has(id),'Duplicate or invalid option identity');ids.add(id);}
 function option(o){
  exact(o,['id','label','recipe']);reserve(o.id);check(label(o.label),'Invalid option label');
  const portion=sourceRecipe(o.recipe,recipes,foods,input);refs.set(o.recipe.snapshotSha,o.recipe);
  return {id:o.id,label:o.label,recipe:o.recipe,edibleG:portion.edibleG,nutrients:metricSummary(portion)};
 }
 const meals=input.meals.map(m=>{
  exact(m,['id','label','primary','alternatives']);reserve(m.id);
  check(label(m.label)&&Array.isArray(m.alternatives)&&m.alternatives.length<=3,'Invalid meal');
  return {id:m.id,label:m.label,primary:option(m.primary),alternatives:m.alternatives.map(option)};
 });
 return envelope({schemaVersion:2,kind:'plan-snapshot',engine:PLAN_ENGINE,input,recipeRefs:[...refs.values()].sort((a,b)=>a.snapshotSha.localeCompare(b.snapshotSha,'en')),meals,primaryTotals:sumSelections(meals.map(m=>m.primary))});
}
export function freezePlan(input,recipes,foods,parent=null){return createPlan(input,recipes,foods,parent);}
export function verifyPlan(snapshot,recipes,foods,parent=null){
 const p=readEnvelope(snapshot);check(p.schemaVersion===2&&p.kind==='plan-snapshot'&&p.engine===PLAN_ENGINE,'Unsupported plan version');
 const rebuilt=createPlan(p.input,recipes,foods,parent);
 check(rebuilt.sha256===snapshot.sha256&&rebuilt.canonicalJson===snapshot.canonicalJson,'Plan calculation mismatch');return p;
}
/** Choices are transient; missing choice means principal. No fallback for a
 * supplied invalid/foreign option, no alternatives added together. */
export function planSelection(snapshot,recipes,foods,parent,choices={}){
 const p=verifyPlan(snapshot,recipes,foods,parent);check(obj(choices)&&Object.keys(choices).every(k=>p.meals.some(m=>m.id===k)),'Unknown meal selection');
 const selected=p.meals.map(m=>{
  if(!Object.hasOwn(choices,m.id))return m.primary;
  const o=[m.primary,...m.alternatives].find(x=>x.id===choices[m.id]);check(o,'Option not in selected meal');return o;
 });
 return {status:'review-only-estimate',planSha:snapshot.sha256,selected,totals:sumSelections(selected),consumptionDeclared:false};
}
function date(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith('0000-'))return false;
 const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
/** An explicit personal consumption record of ONE representative option.
 * Actual quantity is declared separately. Not a complete diary or authorization
 * API. A future trusted writer must derive userId from Auth and enforce dates,
 * current access, idempotency, privacy and allowed historical plan selection. */
export function freezePlanConsumption(input,plan,recipes,foods,{planParent=null,entryParent=null}={}){
 exact(input,['organizationId','clientId','userId','entryId','revision','parentSha','planSha','mealId','optionId','consumedOn','mealKind','quantity']);
 scopedRevision(input,'entryId',entryParent,'plan-consumption-snapshot',['userId']);
 check(hash(input.planSha)&&input.planSha===plan.sha256&&date(input.consumedOn)&&['breakfast','lunch','dinner','snack','other'].includes(input.mealKind),'Invalid explicit consumption declaration');
 const p=verifyPlan(plan,recipes,foods,planParent);
 check(p.input.organizationId===input.organizationId&&p.input.clientId===input.clientId,'Plan scope mismatch');
 const meal=p.meals.find(m=>m.id===input.mealId);
 const selected=meal&&[meal.primary,...meal.alternatives].find(o=>o.id===input.optionId);
 check(selected,'Option unavailable in exact plan');
 const q=input.quantity;let factor,edibleG;
 check(obj(q),'Actual quantity required');
 if(q.kind==='weighed'){
  exact(q,['kind','grams']);check(selected.edibleG!==null&&num(q.grams,.001,selected.edibleG),'Weighed portion requires known representative weight, at most one planned portion');
  edibleG=q.grams;factor=edibleG/selected.edibleG;
 }else{
  exact(q,['kind','fraction']);check(q.kind==='declared-fraction'&&num(q.fraction,.001,1),'Explicit fraction of one representative portion required');
  factor=q.fraction;edibleG=selected.edibleG===null?null:selected.edibleG*factor;
 }
 const nutrients=Object.fromEntries(Object.entries(selected.nutrients).map(([k,n])=>[k,{...n,value:n.value===null?null:n.value*factor}]));
 return envelope({schemaVersion:2,kind:'plan-consumption-snapshot',engine:PLAN_ENGINE,input,recipe:selected.recipe,estimate:{edibleG,factor,nutrients},basis:'declared-consumption-of-representative-portion'});
}
export function verifyPlanConsumption(snapshot,plan,recipes,foods,parents={}){
 const p=readEnvelope(snapshot);check(p.schemaVersion===2&&p.kind==='plan-consumption-snapshot'&&p.engine===PLAN_ENGINE,'Unsupported consumption version');
 const rebuilt=freezePlanConsumption(p.input,plan,recipes,foods,parents);
 check(rebuilt.sha256===snapshot.sha256&&rebuilt.canonicalJson===snapshot.canonicalJson,'Consumption calculation mismatch');return p;
}
