import test from 'node:test';
import assert from 'node:assert/strict';
import {planChoiceDraft} from '../lib/nutrition-plan-draft';
import {foodItems} from '../lib/nutrition-editor';
import {id} from './foundation-fixture';
import {recipeBody,planBody} from './native-document-fixture';
const scope={organizationId:id(10),clientId:id(100),userId:id(4)};
const mealId=id(8000),alternativeId=id(8600);
function state(){const body=planBody();body.meals[0].alternatives=[{id:alternativeId,label:'Alternativa fictícia',dish:{source:'manual',items:recipeBody().items.map(i=>({...i,quantity:{amount:50,unit:'g'}}))}}];return {scope,revision:1,status:'available',recordedAt:'2026-12-08T12:00:00Z',sourceLabel:'Fonte fictícia',body};}
test('only one exact selected option copied; edits do not mutate plan or turn missing into zero',()=>{
 const s=state(),before=structuredClone(s),choice={revision:1,mealId,alternativeId};
 const d=planChoiceDraft(s,scope,choice);assert.equal(d.length,1);assert.equal(d[0].grams,'50');assert.equal(d[0].carbs,'');assert.equal(d[0].fat,'0');
 d[0].grams='40';assert.equal(foodItems(d)[0].quantity.amount,40);assert.deepEqual(s,before);
 assert.equal(planChoiceDraft(s,scope,{...choice,alternativeId:null})[0].grams,'150');
});
test('a frozen recipe is copied by its ingredients, as a main dish and as an alternative',()=>{
 const s=state() as any,snapshot=recipeBody(),dish={source:'recipe',recipeId:id(8700),revision:2,snapshot};s.body.meals[0].primary=dish;s.body.meals[0].alternatives[0].dish=dish;const before=structuredClone(s);
 for(const option of [null,alternativeId]){const d=planChoiceDraft(s,scope,{revision:1,mealId,alternativeId:option});assert.deepEqual(d.map(x=>[x.label,Number(x.grams)]),snapshot.items.map(i=>[i.label,i.quantity.amount]));}
 assert.deepEqual(s,before);
});
test('wrong revision, scope, removed option, unavailable and implausible plan fail closed',()=>{
 const s=state(),c={revision:1,mealId,alternativeId};
 for(const [raw,choice] of [[{...s,revision:2},c],[{...s,scope:{...scope,userId:id(8)}},c],[s,{...c,mealId:id(999)}],[s,{...c,alternativeId:id(999)}],[{...s,status:'withdrawn',body:null},c]] as const)assert.throws(()=>planChoiceDraft(raw,scope,choice));
 const bad=state();const d=bad.body.meals[0].alternatives[0].dish;if(d.source!=='manual')throw Error('fixture');d.items[0].composition.nutrients={calories:null,protein:80,carbs:80,fat:80};
 assert.throws(()=>planChoiceDraft(bad,scope,c));
});
