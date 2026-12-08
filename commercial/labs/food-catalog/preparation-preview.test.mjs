import test from 'node:test';
import assert from 'node:assert/strict';
import {previewFoods,previewMethods,preparationPreview,searchFoodDirectory} from './preparation-preview.mjs';
const input={foodId:2646170,method:'roast',grams:200,acceptGroupEstimate:true};
const metric=(r,id)=>r.metrics.find(n=>n.id===id);
test('real source projection, published factor and unknowns',()=>{
 assert.equal(previewFoods.length,3);const r=preparationPreview(input);assert.equal(r.status,'estimate');
 assert.equal(metric(r,1092).initial,660);assert.equal(metric(r,1092).retained,528);assert.equal(metric(r,1162).initial,null);assert.equal(metric(r,1178).retained,null);assert.equal(r.profile.code,'0805');
});
test('unsupported combinations fail closed and confirmation is explicit',()=>{
 for(const method of ['air-fryer','steam','grill-other','saute','stew','reheat','boil-peeled-drain']){
  const r=preparationPreview({...input,method});assert.equal(r.status,'unsupported');assert.ok(r.metrics.every(m=>m.retained===null&&m.factorPercent===null));
 }
 assert.equal(preparationPreview({...input,acceptGroupEstimate:false}).status,'confirmation-required');assert.equal(previewMethods(2346401).filter(m=>m.supported).length,1);assert.equal(previewMethods(2646170).filter(m=>m.supported).length,4);
});
test('liquid choices and overhead heat use separate codes, quantities are bounded',()=>{
 const a=preparationPreview({...input,method:'simmer-discard-liquid'}),b=preparationPreview({...input,method:'simmer-keep-liquid'}),c=preparationPreview({...input,method:'broil-top-heat'});
 assert.equal(metric(a,1092).retained,396);assert.equal(metric(b,1092).retained,660);assert.equal(c.profile.code,'0801');
 const p=preparationPreview({...input,foodId:2346401,grams:250,method:'boil-peeled-drain'});assert.equal(metric(p,1092).retained,1012.5);
 for(const grams of [0,-1,Infinity,5001,NaN])assert.throws(()=>preparationPreview({...input,grams}));
 assert.throws(()=>preparationPreview({...input,foodId:999}));
});

test('directory searches Portuguese names without automatic substitutions or V1 writes',()=>{const r=searchFoodDirectory('grao de bico');assert.equal(r.length,2);assert.ok(r.every(x=>!x.canPreview));assert.equal(searchFoodDirectory('frango').length,2);assert.ok(searchFoodDirectory('frango').every(x=>x.canPreview));assert.equal(searchFoodDirectory('arroz cozido').length,0);assert.equal(searchFoodDirectory('').length,0);});
