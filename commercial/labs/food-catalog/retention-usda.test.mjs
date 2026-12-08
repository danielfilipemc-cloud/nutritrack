import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeFoundationFood,COMPONENTS} from './catalog.mjs';
import {REVIEWED_SOURCE_SHA} from './catalog-pt.mjs';
import {PROFILES,candidateFactors} from './retention-usda.mjs';
import {prepareBatch,preparedPortion} from './recipe-preparation.mjs';
const food=(id=2646170,description='Chicken, breast, boneless, skinless, raw')=>({...normalizeFoundationFood({fdcId:id,description,dataType:'Foundation',foodNutrients:[{nutrient:{id:1162,name:'Synthetic vitamin C',unitName:'MG'},amount:20},{nutrient:{id:1092,name:'Synthetic potassium',unitName:'MG'},amount:200},{nutrient:{id:1003,name:'Synthetic protein',unitName:'G'},amount:10}]},REVIEWED_SOURCE_SHA),preparation:'raw'});
const ingredient=(f,method='roast')=>({id:'i1',foodKey:f.key,inputSha256:REVIEWED_SOURCE_SHA,preparation:'raw',edibleG:200,treatment:'processed',method});
const batch=i=>({schemaVersion:1,id:'batch-1',allInputsDeclared:true,distribution:'homogeneous-assumption',ingredients:[i],finished:null});
const calc=(f,i)=>prepareBatch({status:'review-only',foods:[f]},batch(i));
test('transcribed source profiles distinguish liquid use and preparation; no macros or vitamin A RAE invented',()=>{
 const f=food(),i=ingredient(f);const a=candidateFactors(f,i,{code:'0805',acceptGroupEstimate:true});
 assert.equal(PROFILES.length,4);assert.equal(Object.keys(a).length,10);assert.equal(a[1092].fraction,.8);assert.equal(a[1178].fraction,.65);assert.equal(a[1003],undefined);assert.equal(a[1106],undefined);assert.equal(a[1114],undefined);
 const b=candidateFactors(f,ingredient(f,'simmer-discard-liquid'),{code:'0855',acceptGroupEstimate:true});
 const c=candidateFactors(f,ingredient(f,'simmer-keep-liquid'),{code:'0856',acceptGroupEstimate:true});
 assert.equal(b[1092].fraction,.6);assert.equal(c[1092].fraction,1);assert.equal(b[1178].fraction,.5);assert.equal(c[1178].fraction,.65);
});
test('published estimates remain explicitly distinct from measured true retention, with no assumed macros',()=>{
 const f=food(),i=ingredient(f);i.retention=candidateFactors(f,i,{code:'0805',acceptGroupEstimate:true});const r=calc(f,i);
 assert.equal(r.nutrients[1162].value,32);assert.equal(r.nutrients[1092].value,320);assert.equal(r.nutrients[1003].value,null);assert.equal(r.finishedG,null);assert.equal(r.per100g,null);
 assert.equal(r.ingredients[0].applied[1162].evidence.basis,'published-usda-retention-estimate');assert.equal(preparedPortion(r,{kind:'equal-share',count:2}).nutrients[1162].value,16);
});
test('no automatic or fuzzy matching, require source identity and explicit acceptance',()=>{
 const f=food(),i=ingredient(f);
 for(const options of [{code:'0805'},{code:'0855',acceptGroupEstimate:true},{code:'3308',acceptGroupEstimate:true},{code:'9999',acceptGroupEstimate:true}])assert.throws(()=>candidateFactors(f,i,options));
 assert.throws(()=>candidateFactors({...f,description:'Other chicken'},i,{code:'0805',acceptGroupEstimate:true}));
 assert.throws(()=>candidateFactors({...f,source:{...f.source,inputSha256:'b'.repeat(64)}},i,{code:'0805',acceptGroupEstimate:true}));
});
test('tampered percentages and unapproved components cannot enter the recipe calculation',()=>{
 const f=food(),i=ingredient(f);const orig=candidateFactors(f,i,{code:'0805',acceptGroupEstimate:true});
 for(const change of [{fraction:.99},{page:7},{code:'0855'},{groupEstimateAccepted:false},{version:'other'},{ingredientId:'other'}]){
  assert.throws(()=>calc(f,{...i,retention:{...orig,1162:{...orig[1162],...change}}}));
 }
 assert.throws(()=>calc(f,{...i,retention:{...orig,1003:{...orig[1162],component:COMPONENTS[1003][0],unit:'G'}}}));
});
test('peeled potato matches drained preparation but not sweet potato or unpeeled',()=>{
 const f=food(2346401,'Potatoes, russet, without skin, raw'),i=ingredient(f,'boil-peeled-drain');
 const factors=candidateFactors(f,i,{code:'3308',acceptGroupEstimate:true});assert.equal(factors[1162].fraction,.75);assert.equal(factors[1092].fraction,.9);
 assert.throws(()=>candidateFactors({...f,description:'Potatoes, with skin, raw'},i,{code:'3308',acceptGroupEstimate:true}));
 const sweet=food(2346404,'Sweet potatoes, orange flesh, without skin, raw');assert.throws(()=>candidateFactors(sweet,ingredient(sweet,'boil-peeled-drain'),{code:'3308',acceptGroupEstimate:true}));
});
