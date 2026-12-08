import test from 'node:test';
import assert from 'node:assert/strict';
import {declaredIngredients,recipeEstimate,plannedEstimate,compareMealOptions} from '../lib/nutrition-document-estimates';
import type {NutritionItemV1} from '../lib/nutrition-command';
import type {FrozenDish,PlanBody} from '../lib/nutrition-document-command';
const item=(g:number,energy:number|null=100,protein:number|null=10,carbs:number|null=20,fat:number|null=0):NutritionItemV1=>({label:'Ingrediente sintético',source:'manual',quantity:{amount:g,unit:'g'},composition:{contractVersion:1,basis:{amount:100,unit:'g'},nutrients:{calories:energy,protein,carbs,fat}}});
const dish=(...items:NutritionItemV1[]):FrozenDish=>({source:'manual',items});
const plan=():PlanBody<FrozenDish>=>({title:'Plano sintético',notes:null,meals:[{id:'m1',label:'Almoço',time:null,primary:dish(item(100)),alternatives:[{id:'a1',label:'Outra opção',dish:dish(item(200,100,null,20,0))}]},{id:'m2',label:'Jantar',time:null,primary:{source:'recipe',recipeId:'r1',revision:2,snapshot:{title:'Receita',notes:null,items:[item(150)]}},alternatives:[]}]});
test('one selected dish per meal, frozen recipe and no double counting of alternatives',()=>{
 const p=plan(),before=structuredClone(p);
 assert.deepEqual(plannedEstimate(p).nutrients,{calories:250,protein:25,carbs:50,fat:0});
 assert.deepEqual(plannedEstimate(p,{m1:'a1'}).nutrients,{calories:350,protein:null,carbs:70,fat:0});
 assert.equal(plannedEstimate(p).ingredientMassG,250);assert.deepEqual(p,before);
 const invalidChoices:Record<string,string>[]=[{m1:'other'},{m2:'a1'},{foreign:'a1'},{m1:''}];
 for(const choices of invalidChoices)assert.throws(()=>plannedEstimate(p,choices),/não pertence/);
});
test('comparison preserves zero unknown and direction of differences without a score',()=>{
 const comparison=compareMealOptions(plan().meals[0]);
 assert.deepEqual(comparison.alternatives[0].difference,{calories:100,protein:null,carbs:20,fat:0});
 assert.equal(comparison.alternatives[0].estimate.nutrients.protein,null);
 assert.ok(!('score' in comparison.alternatives[0]));
 const m=plan().meals[0];m.alternatives[0].dish=dish(item(50));assert.equal(compareMealOptions(m).alternatives[0].difference.calories,-50);
});
test('ingredient weights do not invent cooked yield or nutrient retention; historical invalidity flagged',()=>{
 const r=recipeEstimate({title:'Receita sintética',notes:null,items:[item(123.456),item(100,null,80,80,80)]});
 assert.equal(r.ingredientMassG,223.456);assert.equal(r.nutrients.calories,null);assert.equal(r.requiresReview,true);
 assert.ok(!('cookedWeight' in r)&&!('servings' in r));
 assert.equal(declaredIngredients([item(100)]).requiresReview,false);
});
test('plan totals sum unrounded ingredient quantities once, not rounded meal totals',()=>{
 const p=plan();p.meals[0].primary=dish(item(0.004));p.meals[1].primary=dish(item(0.004));
 assert.equal(compareMealOptions(p.meals[0]).primary.nutrients.calories,0);
 assert.equal(plannedEstimate(p).nutrients.calories,0.01);
});
