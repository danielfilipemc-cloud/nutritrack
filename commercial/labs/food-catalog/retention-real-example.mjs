import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {importFoundation} from './catalog.mjs';
import {localizeCandidates,REVIEWED_SOURCE_SHA} from './catalog-pt.mjs';
import {candidateFactors} from './retention-usda.mjs';
import {prepareBatch,preparedPortion,preparedMeal} from './recipe-preparation.mjs';
const bytes=await readFile(process.argv[2]),sha=createHash('sha256').update(bytes).digest('hex');
assert.equal(sha,REVIEWED_SOURCE_SHA);
const raw=importFoundation(JSON.parse(bytes.toString('utf8')),sha),catalog={status:'review-only',foods:localizeCandidates(raw).candidates};
const specs=[[2646170,'0805','roast',200],[2346401,'3308','boil-peeled-drain',250]];
const allocations=[];
for(const [id,code,method,edibleG] of specs){
 const food=catalog.foods.find(f=>f.fdcId===id);assert.ok(food);
 const i={id:'i'+id,foodKey:food.key,inputSha256:sha,preparation:'raw',edibleG,treatment:'processed',method};
 i.retention=candidateFactors(food,i,{code,acceptGroupEstimate:true});
 const r=prepareBatch(catalog,{schemaVersion:1,id:'batch'+id,ingredients:[i],allInputsDeclared:true,distribution:'homogeneous-assumption',finished:null});
 // Independent oracle from the original source nutrient and published percent.
 const expected=food.nutrients[1092].value*edibleG/100*i.retention[1092].fraction;
 assert.equal(food.nutrients[1092].state,'reported');assert.ok(Math.abs(r.nutrients[1092].value-expected)<1e-8);
 assert.equal(r.nutrients[1003].value,null);assert.equal(r.per100g,null);
 allocations.push({batch:r,portion:{kind:'equal-share',count:2}});
 console.log(JSON.stringify({food:food.description,code,inputGrams:edibleG,potassiumInputMg:food.nutrients[1092].value*edibleG/100,potassiumRetainedMg:r.nutrients[1092].value,portionPotassiumMg:preparedPortion(r,{kind:'equal-share',count:2}).nutrients[1092].value}));
}
const meal=preparedMeal(allocations);assert.equal(meal.edibleG,null);assert.equal(meal.consumptionDeclared,false);assert.equal(meal.nutrients[1003].value,null);
console.log(JSON.stringify({status:'review-only',realSource:true,exampleQuantities:'hypothetical',cookedWeightMeasured:false,mealPotassiumMg:meal.nutrients[1092].value}));
