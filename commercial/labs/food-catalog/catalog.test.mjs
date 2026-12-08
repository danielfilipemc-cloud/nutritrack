import test from 'node:test';
import assert from 'node:assert/strict';
import {SOURCE,normalizeFoundationFood,importFoundation,portionGrams,edibleGrams,estimateEdiblePortion} from './catalog.mjs';
const sha='a'.repeat(64);
const row=(id,unit,amount,extra={})=>({nutrient:{id,name:'Synthetic nutrient '+id,unitName:unit},amount,...extra});
const fixture=()=>({fdcId:123,dataType:'Foundation',description:'Synthetic raw ingredient — not real USDA data',foodNutrients:[row(1003,'g',10),row(1004,'G',0),row(1005,'G',20),row(1079,'G',5),row(2047,'KCAL',120),row(2048,'KCAL',125),row(1087,'MG',30),row(1114,'UG',0,{loq:0.1})],foodPortions:[{id:1,amount:2,gramWeight:150,measureUnit:{name:'piece'},modifier:'synthetic pieces'}]});
test('original nutrient definitions and independent energy methods retained',()=>{
 const f=normalizeFoundationFood(fixture(),sha);assert.equal(f.source.release,SOURCE.release);assert.equal(f.nutrients[1005].value,20);assert.equal(f.nutrients[1005].rows[0].component,'carbohydrate-by-difference-including-fibre');assert.equal(f.nutrients[1079].value,5);assert.equal(f.nutrients[2047].value,120);assert.equal(f.nutrients[2048].value,125);assert.equal(f.nutrients[1008].value,null);assert.equal(f.preparation,'unreviewed');assert.equal(f.reviewStatus,'candidate');assert.equal(f.basis.part,'edible');
});
test('zero, unknown, below quantification limit and duplicate components are distinct',()=>{
 const raw=fixture();raw.foodNutrients.push(row(1003,'G',11));const f=normalizeFoundationFood(raw,sha);assert.equal(f.nutrients[1003].state,'ambiguous');assert.equal(f.nutrients[1003].value,null);assert.equal(f.nutrients[1003].rows.length,2);assert.equal(f.nutrients[1004].value,0);assert.equal(f.nutrients[1089].state,'missing');assert.equal(f.nutrients[1114].state,'quantification-limit');assert.equal(f.nutrients[1114].value,null);assert.equal(f.nutrients[1114].rows[0].reportedAmount,0);
});
test('portion sizes are food-specific; scaled micronutrients preserve units and null',()=>{
 const f=normalizeFoundationFood(fixture(),sha),g=portionGrams(f,1,1);assert.equal(g,75);assert.throws(()=>portionGrams(f,2,1));assert.throws(()=>portionGrams(f,1,0));const x=estimateEdiblePortion(f,g);assert.deepEqual(x.components[1087],{unit:'MG',value:22.5});assert.deepEqual(x.components[1114],{unit:'UG',value:null});assert.equal(x.components[1004].value,0);assert.equal(x.components[1005].value,15);
});
test('gross to edible requires explicit source-bound fraction and refuses unrelated evidence',()=>{
 const f=normalizeFoundationFood(fixture(),sha),e={foodKey:f.key,inputSha256:sha,fraction:.75,reference:'Synthetic measurement only'};assert.equal(edibleGrams(f,200,e),150);for(const invalid of [{...e,foodKey:'foreign'},{...e,inputSha256:'b'.repeat(64)},{...e,fraction:1.2},{...e,reference:''}])assert.throws(()=>edibleGrams(f,200,invalid));
});
test('import quarantines invalid units, does not accept duplicate food ids or other sources',()=>{
 const bad=fixture();bad.fdcId=124;bad.foodNutrients.push(row(1089,'G',2));const r=importFoundation({FoundationFoods:[fixture(),bad]},sha);assert.equal(r.acceptedCount,1);assert.equal(r.quarantinedCount,1);assert.equal(r.quarantine[0].fdcId,124);assert.throws(()=>importFoundation({FoundationFoods:[fixture(),fixture()]},sha));assert.throws(()=>importFoundation({SRLegacyFoods:[fixture()]},sha));assert.throws(()=>normalizeFoundationFood({...fixture(),dataType:'Branded'},sha));
});
test('impossible composition flagged rather than normalized; no unsupported portions',()=>{
 const raw=fixture();raw.foodNutrients=[row(1003,'G',80),row(1004,'G',80),row(1005,'G',80)];raw.foodPortions.push({...raw.foodPortions[0]});const f=normalizeFoundationFood(raw,sha);assert.ok(f.reviewFlags.includes('nominal-macro-mass'));assert.equal(f.portions.length,0);assert.equal(f.omittedPortionCount,2);assert.throws(()=>estimateEdiblePortion(f,100));
});

test('microgram spelling aliases preserve original unit and amount, no cross-unit conversion',()=>{
 for(const unit of ['UG','ug','µg','μg']){
  const raw=fixture();raw.foodNutrients.push(row(1177,unit,23.5));
  const f=normalizeFoundationFood(raw,sha);assert.equal(f.nutrients[1177].value,23.5);assert.equal(f.nutrients[1177].rows[0].unit,'UG');assert.equal(f.nutrients[1177].rows[0].sourceUnit,unit);
 }
 for(const unit of ['MG','IU','G']){const raw=fixture();raw.foodNutrients.push(row(1177,unit,23.5));assert.throws(()=>normalizeFoundationFood(raw,sha));}
});

test('null and malformed source records remain quarantined, never treated as foods',()=>{const r=importFoundation({FoundationFoods:[null,fixture(),{fdcId:555,dataType:'Foundation',description:'Synthetic',foodNutrients:null}]},sha);assert.equal(r.acceptedCount,1);assert.equal(r.quarantinedCount,2);assert.equal(r.quarantine[0].fdcId,null);assert.equal(r.quarantine[1].fdcId,555);});
