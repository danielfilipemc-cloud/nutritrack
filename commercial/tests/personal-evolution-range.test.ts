import test from 'node:test';
import assert from 'node:assert/strict';
import {readFixtureNutritionRange} from '../labs/training/nutrition-range';
import {evolutionNutrition} from '../lib/personal-evolution';
import {personalFixture,personalCommand,personalRpc} from './nutrition-personal-fixture';
import {createStudentNutritionPersistence} from '../lib/nutrition-student-persistence';
import {businessToday,addDays} from '../lib/care';
import {id} from './foundation-fixture';

test('range rehearsal exercises the same parameterized own-account SQL on all three periods',async()=>{
 const f=await personalFixture(),today=businessToday(),scope={organizationId:id(10),clientId:id(100)};
 const repo=createStudentNutritionPersistence(personalRpc(f),scope,businessToday);
 try{
  await repo.save(personalCommand(9840));
  const historical=personalCommand(9841);historical.consumedOn=addDays(today,-29);await repo.save(historical);
  const read=async(day:string)=>(await f.db.query<{value:unknown}>('select aura_student_nutrition_diary($1,$2,$3,null) value',[scope.organizationId,scope.clientId,day])).rows[0].value;
  for(const period of [7,30,90] as const){
   const rows=await readFixtureNutritionRange(today,period,read);
   assert.equal(rows.length,period);assert.equal(rows.at(-1)?.day,today);
   const v=evolutionNutrition(rows,today,period);
   assert.equal(v.recordedDays,period===7?1:2);assert.equal(v.averageEnergy,101);
  }
  await f.asStudent(8);await assert.rejects(readFixtureNutritionRange(today,7,read));
 }finally{repo.dispose();await f.db.close();}
});
test('range failure never returns an incomplete successful result',async()=>{
 let reads=0;
 await assert.rejects(readFixtureNutritionRange('2026-12-09',7,async()=>{if(++reads===3)throw Error('denied');return {meals:[],nextCursor:null};}));
 assert.equal(reads,3);
});
