import test from 'node:test';
import assert from 'node:assert/strict';
import {appendMealFood,mealDraftSummary,isPristineMealFood,type MealFoodDraft} from '../lib/nutrition-meal-draft';
import {foodItems} from '../lib/nutrition-editor';
import {nutritionTotals} from '../lib/nutrition-contract';
const empty:MealFoodDraft={label:'',grams:'100',calories:'',protein:'',carbs:'',fat:''};
const a:MealFoodDraft={label:'Alimento fictício',grams:'150',calories:'200',protein:'10',carbs:'',fat:'0'};
const b:MealFoodDraft={...a,label:'Outro alimento',grams:'50',calories:'100',protein:'20',carbs:'20',fat:'0'};
test('one draft receives new foods without replacing an edited placeholder or merging by name',()=>{
 assert.equal(isPristineMealFood(empty),true);assert.deepEqual(appendMealFood([empty],a),[a]);
 const edited={...empty,grams:'90'};assert.deepEqual(appendMealFood([edited],a),[edited,a]);
 assert.deepEqual(appendMealFood([a],a),[a,a]);assert.deepEqual(appendMealFood([a],b),[a,b]);assert.throws(()=>appendMealFood(Array(50).fill(a),b));
});
test('summary uses the same validated snapshot as saving and distinguishes null and zero',()=>{
 const r=mealDraftSummary([a,b]);assert.equal(r.status,'ready');if(r.status!=='ready')throw Error('fixture');
 assert.deepEqual(r.estimate,nutritionTotals(foodItems([a,b]).map(({composition,quantity})=>({composition,quantity}))));
 assert.deepEqual(r.estimate.nutrients,{calories:350,protein:25,carbs:null,fat:0});assert.equal(r.estimate.missing.carbs,1);
});
test('summary never presents stale or partial totals for incomplete, impossible or empty drafts',()=>{
 assert.equal(mealDraftSummary([empty]).status,'empty');assert.equal(mealDraftSummary([]).status,'incomplete');
 assert.equal(mealDraftSummary([a,{...b,grams:'0'}]).status,'incomplete');
 assert.equal(mealDraftSummary([a,{...b,protein:'80',carbs:'80'}]).status,'incomplete');
 assert.equal(mealDraftSummary([a,empty]).status,'incomplete');
 assert.equal(mealDraftSummary([{...empty,label:'Alimento sem composição'}]).status,'ready');
});
