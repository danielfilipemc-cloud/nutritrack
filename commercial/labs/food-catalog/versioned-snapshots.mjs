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
