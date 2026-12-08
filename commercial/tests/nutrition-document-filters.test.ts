import test from 'node:test';
import assert from 'node:assert/strict';
import {filterLoadedDocuments,filterRecipeChoices,recipeVersionKey} from '../lib/nutrition-document-filters';
import type {DocumentVersion} from '../lib/nutrition-document-persistence';
import {recipeBody} from './native-document-fixture';
import {id} from './foundation-fixture';
const v=(n:number,title:string,status:DocumentVersion['status'],revision:number):DocumentVersion=>({documentId:id(n),kind:'recipe',revision,status,body:{...recipeBody(),title},reason:revision===1?null:'Revisão fictícia',recordedBy:id(1)});
test('document search is accent-insensitive and includes previous published title without changing current revision',()=>{
 const published=v(101,'Puré de batata','published',2),current=v(101,'Novo rascunho','draft',3),withdrawn=v(102,'Sopa','withdrawn',3);
 const rows=[{current,published},{current:withdrawn,published:null}];
 assert.deepEqual(filterLoadedDocuments(rows,'pure BATATA','available'),[rows[0]]);
 assert.deepEqual(filterLoadedDocuments(rows,'rascunho','draft'),[rows[0]]);
 assert.deepEqual(filterLoadedDocuments(rows,'','withdrawn'),[rows[1]]);
 assert.deepEqual(filterLoadedDocuments(rows,'não existe','all'),[]);
 assert.equal(rows[0].current.revision,3);assert.equal(rows[0].published?.revision,2);
});
test('recipe search preserves exact selected version even if query does not match; missing version never replaced',()=>{
 const old=v(101,'Arroz integral','published',2),newer=v(101,'Arroz integral','published',4),other=v(102,'Puré de batata','published',2);
 const choices=filterRecipeChoices([old,other],'pure',recipeVersionKey(old));
 assert.deepEqual(choices.visible,[old,other]);assert.equal(choices.matching,1);assert.equal(choices.selectedAvailable,true);
 const stale=filterRecipeChoices([newer,other],'pure',recipeVersionKey(old));
 assert.deepEqual(stale.visible,[other]);assert.equal(stale.selectedAvailable,false);
 assert.equal(filterRecipeChoices([v(103,'Puré','draft',1)],'pure','').matching,0);
});
