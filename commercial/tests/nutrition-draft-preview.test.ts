import test from 'node:test';
import assert from 'node:assert/strict';
import {recipeDraftEstimate,equalDeclaredShare,resolveDraftDish,draftPlanEstimate} from '../lib/nutrition-draft-preview';
import type {FoodDraft} from '../lib/nutrition-editor';
import type {DishDraft,MealDraft} from '../lib/nutrition-plan-editor';
import type {DocumentVersion} from '../lib/nutrition-document-persistence';
import {foodItems} from '../lib/nutrition-editor';
const f=(grams='100',protein='10',calories='100'):FoodDraft=>({key:'f',label:'Ingrediente fictício',grams,calories,protein,carbs:'20',fat:'0'});
const manual=(...foods:FoodDraft[]):DishDraft=>({source:'manual',foods,recipeId:'',revision:''});
const r:DocumentVersion={documentId:'00000000-0000-0000-0000-000000000001',kind:'recipe',revision:2,status:'published',body:{title:'Receita fictícia',notes:null,items:foodItems([f('150')])},reason:'Publicação',recordedBy:'00000000-0000-0000-0000-000000000002'};
const ref: DishDraft={source:'recipe',foods:[],recipeId:r.documentId,revision:'2'};
const meal=(id='m1',primary=manual(f()),alternatives=[{id:'a1',label:'Outra',dish:manual(f('200',''))}]):MealDraft=>({id,label:id,time:'',primary,alternatives});
test('recipe draft validates quantity and preserves unknown and explicit zero',()=>{
 const a=recipeDraftEstimate([f('200','')]);assert.equal(a.status,'ready');if(a.status!=='ready')throw Error('expected ready');
 assert.deepEqual(a.estimate.nutrients,{calories:200,protein:null,carbs:40,fat:0});
 assert.deepEqual(equalDeclaredShare(a,4),{calories:50,protein:null,carbs:10,fat:0});
 assert.equal(recipeDraftEstimate([f('0')]).status,'incomplete');assert.equal(recipeDraftEstimate([{...f(),label:''}]).status,'incomplete');assert.equal(recipeDraftEstimate([{...f(),protein:'80',carbs:'80'}]).status,'incomplete');assert.throws(()=>equalDeclaredShare(a,0));
});
test('equal share rounds once from original amounts, not displayed total',()=>{
 const a=recipeDraftEstimate([f('0.009','0','100')]);if(a.status!=='ready')throw Error('expected ready');assert.equal(a.estimate.nutrients.calories,.01);assert.equal(equalDeclaredShare(a,2).calories,0);
});
test('only exact loaded published recipe version is used; no fallback or ambiguous version',()=>{
 assert.equal(resolveDraftDish(ref,[r]).status,'ready');
 for(const recipes of [[],[{...r,revision:3}],[{...r,status:'withdrawn' as const}],[r,r]])assert.equal(resolveDraftDish(ref,recipes).status,'incomplete');
 assert.equal(resolveDraftDish({...ref,revision:'1e0'},[r]).status,'incomplete');
});
test('one option per meal, compare alternatives, unknowns propagate, no draft mutation',()=>{
 const meals=[meal(),meal('m2',ref,[])],before=structuredClone(meals);
 const p=draftPlanEstimate(meals,[r],{m1:'a1'});
 if(p.primary.status!=='ready'||p.selected.status!=='ready')throw Error('expected ready');
 assert.equal(p.primary.estimate.nutrients.calories,250);assert.equal(p.selected.estimate.nutrients.calories,350);assert.equal(p.selected.estimate.nutrients.protein,null);assert.equal(p.meals[0].alternatives[0].difference?.calories,100);assert.deepEqual(meals,before);
});
test('unloaded or incomplete selected dish suppresses whole total; incomplete unused option does not',()=>{
 const m=meal('m1',manual(f()),[{id:'a1',label:'Incompleta',dish:ref}]);
 assert.equal(draftPlanEstimate([m],[]).primary.status,'ready');
 assert.equal(draftPlanEstimate([m],[],{m1:'a1'}).selected.status,'incomplete');
 assert.equal(draftPlanEstimate([m],[],{m1:'removed'}).selected.status,'incomplete');
 assert.equal(draftPlanEstimate([m],[],{removed:'a1'}).selected.status,'incomplete');
 assert.throws(()=>draftPlanEstimate([m,m],[]));
});
