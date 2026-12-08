import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeFoundationFood,COMPONENTS} from './catalog.mjs';
import {prepareBatch,preparedPortion,preparedMeal} from './recipe-preparation.mjs';
const clone=v=>JSON.parse(JSON.stringify(v));
const sha='a'.repeat(64);
const row=(id,amount,unit=COMPONENTS[id][1])=>({nutrient:{id,name:'Synthetic '+id,unitName:unit},amount});
const food=(id,preparation='raw',rows=[row(1003,10),row(1004,5),row(1005,20),row(1079,3),row(1162,40),row(2047,165),row(2048,160),row(1087,12),row(1114,0)])=>({...normalizeFoundationFood({fdcId:id,dataType:'Foundation',description:'Synthetic fixture — NOT real food data',foodNutrients:rows},sha),preparation});
const first=food(1),second=food(2,'cooked');
const catalog={status:'review-only',foods:[first,second]};
const ingredient=(f,id='i1',edibleG=200)=>({id,foodKey:f.key,inputSha256:sha,preparation:f.preparation,edibleG,treatment:'unchanged'});
const batch=(ingredients=[ingredient(first)],finishedG=150)=>({schemaVersion:1,id:'batch-1',allInputsDeclared:true,distribution:'homogeneous-assumption',ingredients,finished:finishedG===null?null:{grams:finishedG,kind:'measured-ready-to-serve',reference:'Synthetic measured mass'}});
const retention=(i,k,fraction,extra={})=>({foodKey:i.foodKey,inputSha256:i.inputSha256,ingredientId:i.id,method:'boil-drain',component:COMPONENTS[k][0],unit:COMPONENTS[k][1],basis:'true-retention-fraction',fraction,reference:'Synthetic factor, not a cooking recommendation',version:'fixture-1',...extra});
const processed=(f=first)=>{const i={...ingredient(f),treatment:'processed',method:'boil-drain',retention:{}};i.retention={1003:retention(i,1003,.9),1162:retention(i,1162,.5)};return i;};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,String(a)+' != '+String(b));
test('true retention changes amount; measured yield changes concentration independently',()=>{
 const r=prepareBatch(catalog,batch([processed()]));
 close(r.declaredYieldRatio,.75);close(r.nutrients[1003].value,18);close(r.per100g[1003].value,12);close(r.nutrients[1162].value,40);close(r.per100g[1162].value,40/150*100);
 assert.equal(r.nutrients[1004].value,null);assert.equal(r.nutrients[2047].value,null);assert.equal(r.nutrients[1004].missing[0].reason,'retention-not-provided');
});
test('explicit unchanged cooked ingredient is not treated again or conflated with raw',()=>{
 const r=prepareBatch(catalog,batch([ingredient(second)],200));close(r.nutrients[1162].value,80);
 assert.throws(()=>prepareBatch(catalog,batch([{...ingredient(second),preparation:'raw'}])));
 assert.throws(()=>prepareBatch(catalog,batch([{...ingredient(second),method:'boil'}])));
});
test('unknown initial nutrient stays unknown even with a zero factor',()=>{
 const i=processed();i.retention[1178]=retention(i,1178,0);i.retention[1114]=retention(i,1114,1);
 const r=prepareBatch(catalog,batch([i]));assert.equal(r.nutrients[1178].value,null);assert.equal(r.nutrients[1114].value,0);
});
test('factors cannot be transferred between foods, ingredients, methods, units or sources',()=>{
 for(const extra of [{foodKey:'foreign'},{ingredientId:'other'},{method:'roast'},{inputSha256:'b'.repeat(64)},{component:'other'},{unit:'MG'},{basis:'concentration-ratio'},{fraction:1.2},{fraction:-.1},{reference:''},{version:''}]){
  const i=processed();i.retention[1003]=retention(i,1003,.9,extra);assert.throws(()=>prepareBatch(catalog,batch([i])));
 }
});
test('input mass, not gross or guessed volume; reject unknown preparation and flagged foods',()=>{
 assert.throws(()=>prepareBatch(catalog,{...batch(),allInputsDeclared:false}));
 assert.throws(()=>prepareBatch(catalog,batch([ingredient(first),ingredient(second)])));
 assert.throws(()=>prepareBatch({...catalog,foods:[{...first,reviewFlags:['nominal-macro-mass']}]},batch()));
 assert.throws(()=>prepareBatch({...catalog,foods:[{...first,basis:{...first.basis,part:'gross'}}]},batch()));
 assert.throws(()=>prepareBatch({...catalog,foods:[{...first,preparation:'unreviewed'}]},batch([{...ingredient(first),preparation:'unreviewed'}])));
 assert.throws(()=>prepareBatch(catalog,batch([{...ingredient(first),edibleG:0}])));
});
test('two independent energy methods and carbohydrate/fibre are not merged',()=>{
 const r=prepareBatch(catalog,batch([ingredient(first)],200));assert.equal(r.nutrients[2047].value,330);assert.equal(r.nutrients[2048].value,320);assert.equal(r.nutrients[1008].value,null);assert.equal(r.nutrients[1005].value,40);assert.equal(r.nutrients[1079].value,6);
});
test('weighed and equal portions of a representative batch scale totals, not rounded density',()=>{
 const r=prepareBatch(catalog,batch([processed()]));
 const p=preparedPortion(r,{kind:'weighed',grams:60});close(p.nutrients[1003].value,7.2);close(p.nutrients[1162].value,16);
 const q=preparedPortion(r,{kind:'equal-share',count:3});close(q.edibleG,50);close(q.nutrients[1003].value,6);
 assert.throws(()=>preparedPortion(r,{kind:'weighed',grams:151}));assert.throws(()=>preparedPortion(r,{kind:'equal-share',count:0}));
});
test('unknown yield does not invent cooked weight; equal share only assumes representative mixture',()=>{
 const r=prepareBatch(catalog,batch([processed()],null));assert.equal(r.per100g,null);assert.equal(r.declaredYieldRatio,null);assert.throws(()=>preparedPortion(r,{kind:'weighed',grams:60}));
 const p=preparedPortion(r,{kind:'equal-share',count:2});assert.equal(p.edibleG,null);close(p.nutrients[1003].value,9);
 assert.throws(()=>preparedPortion(prepareBatch(catalog,{...batch(),distribution:'not-established'}),{kind:'equal-share',count:2}));
});
test('incoherent finished mass requires review and blocks portion calculations',()=>{
 const r=prepareBatch(catalog,batch([ingredient(first)],20));assert.equal(r.reviewRequired,true);assert.equal(r.per100g,null);assert.throws(()=>preparedPortion(r,{kind:'equal-share',count:2}));
});
test('meal aggregates explicit allocations, unknowns propagate, duplicates refused',()=>{
 const a=prepareBatch(catalog,batch([processed()]));
 const b=prepareBatch(catalog,{...batch([ingredient(second)],200),id:'batch-2'});
 const allocation=[{batch:a,portion:{kind:'equal-share',count:2}},{batch:b,portion:{kind:'weighed',grams:100}}];
 const m=preparedMeal(allocation);close(m.edibleG,175);close(m.nutrients[1003].value,19);close(m.nutrients[1162].value,60);
 assert.equal(m.nutrients[1004].value,null);assert.equal(m.nutrients[1004].missing[0].batchId,'batch-1');assert.equal(m.consumptionDeclared,false);
 assert.throws(()=>preparedMeal([allocation[0],allocation[0]]));
});
test('unknown component cannot be forged into known zero, mismatched source row rejected',()=>{
 const f=clone(first);f.nutrients[1178].value=0;
 assert.throws(()=>prepareBatch({status:'review-only',foods:[f]},batch()));
 const g=clone(first);g.nutrients[1087].rows[0].unit='UG';
 assert.throws(()=>prepareBatch({status:'review-only',foods:[g]},batch()));
});
test('provenance and source snapshots are not modified; unsupported factors are rejected',()=>{
 const i=processed(),b=batch([i]),before=clone(b),foods=clone(catalog);
 const r=prepareBatch(catalog,b);assert.deepEqual(b,before);assert.deepEqual(catalog,foods);
 assert.equal(r.ingredients[0].applied[1003].evidence.version,'fixture-1');assert.equal(r.ingredients[0].inputSha256,sha);
 i.retention[99999]={fraction:1};assert.throws(()=>prepareBatch(catalog,b));
});
test('in-memory results are immutable; copied or fabricated results require recalculation',()=>{
 const r=prepareBatch(catalog,batch([processed()]));assert.ok(Object.isFrozen(r.nutrients[1003]));
 assert.throws(()=>preparedPortion(clone(r),{kind:'equal-share',count:2}));
 assert.throws(()=>preparedMeal([{batch:clone(r),portion:{kind:'equal-share',count:2}}]));
});
