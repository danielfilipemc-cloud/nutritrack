import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeFoundationFood} from './catalog.mjs';
import {REVIEWED_SOURCE_SHA,PT_CANDIDATES,localizeCandidates,searchCandidates} from './catalog-pt.mjs';
// Synthetic nutrient values; real descriptions only exercise exact identity binding.
const sample=()=>({status:'review-only',source:{dataset:'Foundation Foods',release:'2026-04',inputSha256:REVIEWED_SOURCE_SHA},foods:PT_CANDIDATES.map(([fdcId,description])=>normalizeFoundationFood({fdcId,description,dataType:'Foundation',foodNutrients:[]},REVIEWED_SOURCE_SHA))});
test('localizations bind exact source, ID, original description and preparation',()=>{
 const raw=sample(),local=localizeCandidates(raw);assert.equal(local.candidates.length,26);assert.equal(local.omitted.length,0);
 assert.equal(raw.foods[0].preparation,'unreviewed');assert.equal(local.candidates[0].localization.marketEquivalence,'not-established');
 assert.equal(local.candidates[0].nutrients[1003].value,null);
 raw.foods[0].description='Different ingredient';assert.equal(localizeCandidates(raw).omitted[0],748608);
 assert.throws(()=>localizeCandidates({...raw,source:{...raw.source,inputSha256:'b'.repeat(64)}}));
});
test('Portuguese query supports accents and does not substitute dry for canned',()=>{
 const local=localizeCandidates(sample());
 assert.equal(searchCandidates(local,'grao de bico').length,2);
 assert.equal(searchCandidates(local,'grão de bico',{preparation:'dry'})[0].fdcId,2644282);
 assert.equal(searchCandidates(local,'grão de bico',{preparation:'canned-drained-rinsed'})[0].fdcId,2644288);
 assert.equal(searchCandidates(local,'arroz',{preparation:'cooked'}).length,0);
 assert.equal(searchCandidates(local,'peito frango')[0].fdcId,2646170);
 assert.equal(searchCandidates(local,'').length,0);
});
