import test from 'node:test';
import assert from 'node:assert/strict';
import {freezeRecipe,freezePlan,verifyPlan,planSelection,freezePlanConsumption,verifyPlanConsumption,readEnvelope} from './versioned-snapshots.mjs';
import {syntheticFood,syntheticInput,id} from './versioned-snapshots.fixture.mjs';
const a=syntheticFood(10),b=syntheticFood(12),foods=[a,b];
const r1=freezeRecipe(syntheticInput(a),[a]);
const r2=freezeRecipe(syntheticInput(b,{revision:2,parentSha:r1.sha256}),[b],r1);
const recipes=[{snapshot:r1,parent:null},{snapshot:r2,parent:r1}];
const ref=(r,revision)=>({recipeId:id(9000),revision,snapshotSha:r.sha256});
const opt=(n,r,rev)=>({id:id(n),label:'Opção fictícia '+n,recipe:ref(r,rev)});
const input={organizationId:id(10),clientId:id(100),planId:id(9100),revision:1,parentSha:null,title:'Plano fictício',meals:[{id:id(9200),label:'Almoço',primary:opt(9201,r1,1),alternatives:[opt(9202,r2,2)]},{id:id(9300),label:'Jantar',primary:opt(9301,r1,1),alternatives:[]}]};
const p=freezePlan(input,recipes,foods);
const entry={organizationId:id(10),clientId:id(100),userId:id(4),entryId:id(9400),revision:1,parentSha:null,planSha:p.sha256,mealId:id(9200),optionId:id(9202),consumedOn:'2026-12-08',mealKind:'lunch',quantity:{kind:'declared-fraction',fraction:.8}};
test('plan freezes exact recipe versions, portion semantics, and one option per meal',()=>{
 const v=verifyPlan(p,recipes,foods);assert.equal(v.primaryTotals[1003].value,5);assert.equal(v.primaryTotals[1004].value,0);assert.equal(v.primaryTotals[1178].value,null);assert.equal(v.primaryTotals[1178].unknownOptionIds.length,2);
 const s=planSelection(p,recipes,foods,null,{[id(9200)]:id(9202)});assert.equal(s.totals[1003].value,5.5);assert.equal(s.consumptionDeclared,false);assert.equal(s.selected.length,2);
 assert.throws(()=>planSelection(p,recipes,foods,null,{[id(9200)]:id(9301)}));assert.throws(()=>planSelection(p,recipes,foods,null,{[id(999)]:id(9202)}));
 assert.equal(verifyPlan(p,recipes,foods).primaryTotals[1003].value,5);
});
test('historical plan cannot substitute a missing recipe version or cross scope',()=>{
 assert.throws(()=>verifyPlan(p,[recipes[1]],foods));assert.throws(()=>freezePlan({...input,clientId:id(101)},recipes,foods));
 const x=structuredClone(input);x.meals[0].primary.recipe.revision=2;assert.throws(()=>freezePlan(x,recipes,foods));
 x.meals[0].primary.recipe=ref(r1,1);x.meals[0].alternatives[0].id=x.meals[0].primary.id;assert.throws(()=>freezePlan(x,recipes,foods));
 const noPortion=freezeRecipe(syntheticInput(a,{serving:null}),[a]);const y=structuredClone(input);y.meals[0].primary.recipe=ref(noPortion,1);assert.throws(()=>freezePlan(y,[...recipes,{snapshot:noPortion}],foods));
});
test('explicit plan revision preserves old selection and refuses wrong parent',()=>{
 const next=structuredClone(input);next.revision=2;next.parentSha=p.sha256;next.meals[0].primary=opt(9201,r2,2);
 const p2=freezePlan(next,recipes,foods,p);assert.equal(verifyPlan(p2,recipes,foods,p).primaryTotals[1003].value,5.5);assert.equal(verifyPlan(p,recipes,foods).primaryTotals[1003].value,5);
 assert.throws(()=>freezePlan({...next,planId:id(999)},recipes,foods,p));assert.throws(()=>freezePlan(next,recipes,foods,null));
});
test('consumed fraction is separately declared, unknown weight and nutrients stay unknown',()=>{
 const e=freezePlanConsumption(entry,p,recipes,foods),v=verifyPlanConsumption(e,p,recipes,foods);
 assert.ok(Math.abs(v.estimate.nutrients[1003].value-2.4)<1e-10);assert.equal(v.estimate.edibleG,null);assert.equal(v.estimate.nutrients[1178].value,null);assert.equal(v.estimate.nutrients[1004].value,0);
 assert.equal(verifyPlan(p,recipes,foods).primaryTotals[1003].value,5);
 assert.throws(()=>freezePlanConsumption({...entry,quantity:{kind:'weighed',grams:10}},p,recipes,foods));assert.throws(()=>freezePlanConsumption({...entry,quantity:{kind:'declared-fraction',fraction:0}},p,recipes,foods));
});
test('measured weight permits bounded weighed consumption, revision retains original',()=>{
 const r=freezeRecipe(syntheticInput(a,{recipeId:id(9500),finished:{grams:75,kind:'measured-ready-to-serve',reference:'Synthetic measurement'}}),[a]);
 const x=structuredClone(input);x.meals=[{id:id(9200),label:'Almoço',primary:{id:id(9202),label:'Fictício',recipe:{recipeId:id(9500),revision:1,snapshotSha:r.sha256}},alternatives:[]}];
 const rr=[{snapshot:r}],plan=freezePlan(x,rr,foods),e={...entry,planSha:plan.sha256,quantity:{kind:'weighed',grams:20}},first=freezePlanConsumption(e,plan,rr,foods);
 assert.equal(verifyPlanConsumption(first,plan,rr,foods).estimate.edibleG,20);assert.equal(verifyPlanConsumption(first,plan,rr,foods).estimate.nutrients[1003].value,2);
 const second=freezePlanConsumption({...e,revision:2,parentSha:first.sha256,quantity:{kind:'weighed',grams:10}},plan,rr,foods,{entryParent:first});
 assert.equal(verifyPlanConsumption(second,plan,rr,foods,{entryParent:first}).estimate.nutrients[1003].value,1);
 assert.throws(()=>freezePlanConsumption({...e,quantity:{kind:'weighed',grams:26}},plan,rr,foods));
 assert.throws(()=>freezePlanConsumption({...e,revision:2,parentSha:first.sha256,userId:id(8)},plan,rr,foods,{entryParent:first}));
});
test('explicit consumption rejects wrong plan, option, date or modified envelope',()=>{
 for(const patch of [{planSha:'f'.repeat(64)},{mealId:id(9300)},{clientId:id(101)},{optionId:id(999)},{consumedOn:'2026-02-30'},{quantity:{kind:'declared-fraction',fraction:1.1}}])assert.throws(()=>freezePlanConsumption({...entry,...patch},p,recipes,foods));
 const e=freezePlanConsumption(entry,p,recipes,foods);assert.throws(()=>verifyPlanConsumption({...e,canonicalJson:e.canonicalJson+' '},p,recipes,foods));assert.equal(readEnvelope(e).input.optionId,id(9202));
});
