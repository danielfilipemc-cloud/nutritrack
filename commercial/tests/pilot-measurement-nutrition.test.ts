import test from 'node:test';
import assert from 'node:assert/strict';
import {measurement} from '../lib/validation';
import {foodDecimal,foodItems,validateManualComposition,type FoodDraft} from '../lib/nutrition-editor';
import {parseCompositionV1,nutritionTotals,type CompositionV1} from '../lib/nutrition-contract';
import {productSnapshot} from '../lib/nutrition-planning';

const draft:FoodDraft={key:'fixture',label:'Alimento sintético',grams:'100',calories:'',protein:' ',carbs:'2,125',fat:'0'};
const composition=(protein:number|null,carbs:number|null,fat:number|null):CompositionV1=>({contractVersion:1,basis:{amount:100,unit:'g'},nutrients:{calories:null,protein,carbs,fat}});
test('anthropometry decimal input is explicit and preserves absent measurements',()=>{
 assert.equal(measurement('  ',500,2),null);assert.equal(measurement('78,25',500,2),78.25);assert.equal(measurement('.1',300,1),.1);
 for(const invalid of ['0','-1','1e2','0x50','1,2.3','1 00','78,251','501'])assert.throws(()=>measurement(invalid,500,2));
});
test('manual food numbers distinguish blank from explicit zero and accept decimal comma',()=>{
 const x=foodItems([draft])[0];
 assert.deepEqual(x.composition.nutrients,{calories:null,protein:null,carbs:2.125,fat:0});
 assert.equal(foodDecimal('0,0'),0);assert.equal(foodDecimal(' '),null);
 for(const input of ['1e2','0x10','1,2.3','1 00','NaN','Infinity','-1'])assert.throws(()=>foodDecimal(input));
 assert.throws(()=>foodItems([{...draft,grams:' '}]));
});
test('new manual compositions reject impossible known subtotals; history is not changed',()=>{
 const impossible=composition(80,80,80);
 assert.throws(()=>validateManualComposition(impossible),/Revê o rótulo/);
 assert.throws(()=>validateManualComposition(composition(60,null,60)));
 assert.throws(()=>foodItems([{...draft,protein:'80',carbs:'80',fat:'80'}]));
 assert.throws(()=>productSnapshot({name:'Exemplo',brand:'',preparation:'raw',composition:impossible},100));
 assert.deepEqual(parseCompositionV1(impossible),impossible);
 assert.equal(nutritionTotals([{composition:impossible,quantity:{amount:100,unit:'g'}}]).nutrients.protein,80);
});
test('mass plausibility check tolerates rounding but never invents missing nutrients or calories',()=>{
 assert.deepEqual(validateManualComposition(composition(33.5,34,34)),composition(33.5,34,34));
 assert.throws(()=>validateManualComposition(composition(33.501,34,34)));
 assert.deepEqual(validateManualComposition(composition(70,null,20)),composition(70,null,20));
 assert.deepEqual(validateManualComposition(composition(null,null,null)),composition(null,null,null));
 assert.deepEqual(validateManualComposition(composition(0,0,100)),composition(0,0,100));
});
