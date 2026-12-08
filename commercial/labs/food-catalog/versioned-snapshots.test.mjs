import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {freezeFoodRecord,freezeRecipe,readEnvelope,verifyRecipe,importVersionedFoods,ENGINE} from './versioned-snapshots.mjs';
import {syntheticFood,syntheticInput,id} from './versioned-snapshots.fixture.mjs';
const rehash=p=>{const canonicalJson=JSON.stringify(p);return {canonicalJson,sha256:createHash('sha256').update(canonicalJson).digest('hex')};};
test('food and recipe content-addressed snapshots reproduce exact portion, missing and zero',()=>{
 const f=syntheticFood(),input=syntheticInput(f),r=freezeRecipe(input,[f]),p=verifyRecipe(r,[f]);
 assert.equal(p.engine,ENGINE);assert.equal(p.estimate.inputMassG,75);assert.equal(p.estimate.finishedG,null);assert.equal(p.estimate.nutrients[1003].value,7.5);assert.equal(p.estimate.nutrients[1004].value,0);assert.equal(p.estimate.nutrients[1178].value,null);assert.equal(p.estimate.portion.nutrients[1003].value,2.5);
 assert.equal(p.estimate.portion.edibleG,null);assert.deepEqual(p.foodSnapshotShas,[f.sha256]);assert.deepEqual(freezeRecipe(input,[f]),r);
});
test('new catalog composition makes new snapshot; historical recipe stays reproducible',()=>{
 const a=syntheticFood(10),b=syntheticFood(12);assert.notEqual(a.sha256,b.sha256);
 const r1=freezeRecipe(syntheticInput(a),[a]);
 const r2=freezeRecipe(syntheticInput(b,{revision:2,parentSha:r1.sha256}),[b],r1);
 assert.equal(verifyRecipe(r2,[b],r1).estimate.nutrients[1003].value,9);
 assert.equal(verifyRecipe(r1,[a,b]).estimate.nutrients[1003].value,7.5);
 assert.throws(()=>verifyRecipe(r1,[b]));
 assert.throws(()=>freezeRecipe(syntheticInput(b,{revision:2,parentSha:r1.sha256,clientId:id(101)}),[b],r1));
 assert.throws(()=>freezeRecipe(syntheticInput(b,{revision:3,parentSha:r1.sha256}),[b],r1));
});
test('digest mismatch and changed derived result are rejected, even if rehashed',()=>{
 const f=syntheticFood(),r=freezeRecipe(syntheticInput(f),[f]);
 assert.throws(()=>readEnvelope({...r,canonicalJson:r.canonicalJson+' '}));
 const p=readEnvelope(r);p.estimate.nutrients[1003].value=999;
 assert.throws(()=>verifyRecipe(rehash(p),[f]));
 p.engine='other';assert.throws(()=>verifyRecipe(rehash(p),[f]));
 assert.throws(()=>importVersionedFoods(Buffer.from('{}')));
});
test('unknown or incompatible portions and mixed versions fail closed',()=>{
 const a=syntheticFood(),b=syntheticFood(12),i=syntheticInput(a);
 for(const q of [{kind:'source-portion',portionId:999,count:1},{kind:'volume',ml:100},{kind:'edible-grams',grams:0}]){
  assert.throws(()=>freezeRecipe({...i,ingredients:[{...i.ingredients[0],quantity:q}]},[a]));
 }
 assert.throws(()=>freezeRecipe({...i,ingredients:[...i.ingredients,{...i.ingredients[0],id:'two',foodSnapshotSha:b.sha256}]},[a,b]));
});
test('unmapped cooking retains unknown rather than inventing nutrition or yield',()=>{
 const a=syntheticFood(),i=syntheticInput(a);
 i.ingredients[0]={...i.ingredients[0],treatment:'processed',method:'air-fryer'};
 const r=verifyRecipe(freezeRecipe(i,[a]),[a]);
 assert.equal(r.estimate.nutrients[1003].value,null);assert.equal(r.estimate.finishedG,null);
 assert.throws(()=>freezeRecipe({...i,serving:{kind:'weighed',grams:20}},[a]));
 assert.throws(()=>freezeRecipe({...i,distribution:'not-established'},[a]));
});
