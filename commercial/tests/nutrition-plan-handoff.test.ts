import test from 'node:test';
import assert from 'node:assert/strict';
import {projectPublishedPlanForReview} from '../lib/nutrition-plan-handoff';
import {planBody,recipeBody} from './native-document-fixture';
import {id} from './foundation-fixture';

const expected={documentId:id(14000),revision:2};
function published(){
 const body=planBody();
 const manual=body.meals[0].primary;
 return {...expected,kind:'plan',status:'published',body:{...body,meals:[{
  ...body.meals[0],primary:{source:'recipe',recipeId:id(14001),revision:3,snapshot:{...recipeBody(),notes:'Synthetic recipe instructions'}},
  alternatives:[{id:id(14002),label:'Manual alternative',dish:manual},{id:id(14003),label:'Frozen alternative',dish:{source:'recipe',recipeId:id(14004),revision:5,snapshot:recipeBody()}}]
 }]}};
}
test('reviewed handoff preserves exact published portions and alternative identities without mutating source',()=>{
 const source=published(),before=structuredClone(source),result=projectPublishedPlanForReview(source,expected);
 assert.deepEqual(result.source,expected);
 assert.equal(result.body.title,source.body.title);
 assert.equal(result.body.notes,source.body.notes);
 assert.deepEqual(result.body.meals[0].primary,{source:'manual',items:recipeBody().items});
 assert.deepEqual(result.body.meals[0].alternatives.map(a=>a.id),[id(14002),id(14003)]);
 assert.deepEqual(result.body.meals[0].alternatives[0].dish,source.body.meals[0].alternatives[0].dish);
 assert.deepEqual(result.body.meals[0].alternatives[1].dish,{source:'manual',items:recipeBody().items});
 assert.deepEqual(result.recipeReferences,[
  {mealId:source.body.meals[0].id,alternativeId:null,recipeId:id(14001),revision:3,title:recipeBody().title,notes:'Synthetic recipe instructions'},
  {mealId:source.body.meals[0].id,alternativeId:id(14003),recipeId:id(14004),revision:5,title:recipeBody().title,notes:recipeBody().notes}
 ]);
 result.body.meals[0].primary.items[0].label='Edited review';
 assert.deepEqual(source,before);
});
test('reviewed handoff rejects draft, withdrawn, wrong revision, wrong document and missing frozen snapshot',()=>{
 const source=published();
 for(const bad of [{...source,status:'draft'},{...source,status:'withdrawn'},{...source,kind:'recipe'},{...source,revision:1},{...source,documentId:id(14009)},{...source,unexpected:'private data'}]){
  assert.throws(()=>projectPublishedPlanForReview(bad,expected));
 }
 const body={...source.body,meals:[{...source.body.meals[0],primary:{source:'recipe',recipeId:id(14001),revision:3}}]};
 assert.throws(()=>projectPublishedPlanForReview({...source,body},expected));
 assert.throws(()=>projectPublishedPlanForReview(source,{...expected,revision:3}));
});
