import test from 'node:test';
import assert from 'node:assert/strict';
import {evolutionRange,recoverySegments,evolutionTraining,evolutionRecovery,evolutionNutrition,evolutionAssessment} from '../lib/personal-evolution';
import {recoveryScaleVersion} from '../lib/recovery-contract';
import {addDays} from '../lib/care';
import {id} from './foundation-fixture';
import {personalCommand} from './nutrition-personal-fixture';

const today='2026-12-09',scope={organizationId:id(10),clientId:id(100)};
const row=(n:number,date:string)=>({id:id(n),assessed_on:date,weight_kg:80,height_cm:175,waist_cm:null});
const recovery=(day:string,sleepMinutes:number|null)=>({revision:1,body:{contractVersion:1,scaleVersion:recoveryScaleVersion,scope,day,sleepMinutes,napMinutes:null,sleepQuality:null,fatigue:2,soreness:null,recovery:3}});
const item=personalCommand().items[0];
const meal=(n:number,date:string,status:'recorded'|'voided'='recorded')=>({mealId:id(n),revision:1,consumedOn:date,mealKind:'lunch',status,items:[item]});
test('periods use inclusive civil days and disjoint bounded recovery segments',()=>{
 assert.deepEqual(evolutionRange(today,7),{start:'2026-12-03',end:today,days:7});
 assert.deepEqual(evolutionRange(today,30),{start:'2026-11-10',end:today,days:30});
 assert.equal(evolutionRange(today,90).start,'2026-09-11');
 assert.deepEqual(recoverySegments(today,30),[{end:today,days:28},{end:'2026-11-11',days:7}]);
 assert.equal(recoverySegments(today,90).length,4);
 assert.throws(()=>evolutionRange(today,8 as 7));
 const noPlan=evolutionTraining({active:null,executions:[],hasMore:false},scope,id(700),today,7);
 assert.deepEqual(noPlan,{activePublication:null,limited:false,recordedDays:0,sessions:0,performedSlots:0,frequency:[],volume:[]});
});
test('recovery excludes overfetch and unknown duration, preserves zero and ordinal counts',()=>{
 const raw=[[recovery(today,0),recovery('2026-12-08',null)],[recovery('2026-11-10',480),recovery('2026-11-09',999)]];
 const result=evolutionRecovery(raw,scope,today,30);
 assert.equal(result.recordedDays,3);assert.equal(result.averageSleepMinutes,240);
 assert.deepEqual(result.sleep,[{date:'2026-11-10',value:480},{date:today,value:0}]);
 assert.deepEqual(result.fatigue,[0,3,0,0,0]);assert.deepEqual(result.recovery,[0,0,3,0,0]);
 assert.throws(()=>evolutionRecovery([raw[0]],scope,today,30));
 assert.throws(()=>evolutionRecovery([raw[0],[recovery(today,420)]],scope,today,30));
});
test('nutrition series preserve independent nutrient coverage and exclude partial, voided and empty days',()=>{
 const {start}=evolutionRange(today,7);
 const raw=Array.from({length:7},(_,i)=>({day:addDays(start,i),page:{meals:[] as ReturnType<typeof meal>[],nextCursor:null as string|null}}));
 raw[0].page.meals=[meal(1,raw[0].day),meal(2,raw[0].day,'voided')];
 raw[1].page.meals=Array.from({length:20},(_,i)=>meal(i+1,raw[1].day));raw[1].page.nextCursor=id(20);
 raw[2].page.meals=[{...meal(1,raw[2].day),items:[{...item,composition:{...item.composition,nutrients:{calories:null,protein:0,carbs:null,fat:0}}}]}];
 const r=evolutionNutrition(raw,today,7);
 assert.equal(r.recordedDays,2);assert.equal(r.partialDays,1);assert.equal(r.averageEnergy,101);assert.equal(r.averageProtein,.5);
 assert.deepEqual(r.energy,[{date:raw[0].day,value:101}]);assert.deepEqual(r.protein,[{date:raw[0].day,value:1},{date:raw[2].day,value:0}]);
 assert.throws(()=>evolutionNutrition(raw.slice(1),today,7));
 assert.throws(()=>evolutionNutrition([...raw].reverse(),today,7));
});
test('assessment series retain only distinct unambiguous days and suppress truncated boundary',()=>{
 const rows=[row(4,today),row(3,today),row(2,'2026-12-01'),row(1,'2026-11-09')];
 assert.equal(evolutionAssessment(rows,today,7).omittedDays,1);
 assert.deepEqual(evolutionAssessment(rows,today,7).weight,[]);
 assert.deepEqual(evolutionAssessment(rows,today,30).weight,[{date:'2026-12-01',value:80}]);
 const full=Array.from({length:25},(_,i)=>row(25-i,addDays(today,-i)));
 const result=evolutionAssessment(full,today,90);
 assert.equal(result.limited,true);assert.equal(result.omittedDays,1);assert.equal(result.weight.length,24);
 assert.throws(()=>evolutionAssessment([row(1,today),{...row(2,today),note:'private'}],today,7));
});
