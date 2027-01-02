import test from 'node:test';
import assert from 'node:assert/strict';
import {projectPublishedPlanForReview,projectFrozenPlanForReview} from '../lib/nutrition-plan-handoff';
import {planBody,recipeBody} from './native-document-fixture';
import {id} from './foundation-fixture';

import {mealDraft,personalPlanBody} from '../lib/nutrition-plan-editor';
import {parsePersonalPlanState,parsePersonalPlanExport} from '../lib/nutrition-personal-plan';
import {parsePlanChange} from '../lib/nutrition-personal-plan-changes';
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

test('RN-04: frozen recipes survive preview, personal reader, editing and export without mutating source',()=>{
 const source=published(),result=projectFrozenPlanForReview(source,expected);
 assert.deepEqual(result.body,source.body);
 const scope={organizationId:id(10),clientId:id(100),userId:id(4)},recordedAt='2026-01-01T00:00:00Z',sourceLabel='Synthetic source';
 const state=parsePersonalPlanState({scope,revision:1,status:'available',recordedAt,sourceLabel,body:result.body},scope);
 const drafts=state.body!.meals.map(mealDraft);
 const revised=personalPlanBody('Adjusted title',state.body!.notes||'',drafts);
 assert.deepEqual(revised.meals,result.body.meals);
 const command=parsePlanChange({contractVersion:1,requestId:id(14008),expectedRevision:1,operation:'revise',body:revised,comment:'Synthetic adjustment'});
 assert.deepEqual(command.body,revised);
 const exported=parsePersonalPlanExport({format:'aura.private-plan.v1',complete:true,scope,count:1,versions:[{revision:1,status:'available',recordedAt,sourceLabel,body:result.body,reason:'Synthetic acceptance'}],sha256:'a'.repeat(64)},scope);
 assert.deepEqual(exported.versions[0].body,result.body);
 const bad=structuredClone(result.body);const dish=bad.meals[0].primary;
 if(dish.source!=='recipe')throw Error('Missing fixture');
 dish.snapshot.notes='x'.repeat(2001);
 assert.throws(()=>parsePersonalPlanState({scope,revision:1,status:'available',recordedAt,sourceLabel,body:bad},scope));
 drafts[0].primary.snapshot=undefined;
 assert.throws(()=>personalPlanBody('Adjusted title','',drafts));
 assert.deepEqual(result.body,source.body);
});
