import test from 'node:test';
import assert from 'node:assert/strict';
import {personalNutritionOverview} from '../lib/personal-overview';
import {personalFixture,personalCommand,personalRpc} from './nutrition-personal-fixture';
import {createStudentNutritionPersistence} from '../lib/nutrition-student-persistence';
import {businessToday} from '../lib/care';
import {id} from './foundation-fixture';

const day='2026-12-09';
const item=personalCommand().items[0];
const meal=(n:number,status:'recorded'|'voided'='recorded')=>({mealId:id(n),revision:1,consumedOn:day,mealKind:'lunch',status,items:[item]});
test('nutrition overview suppresses empty and paginated totals, excludes voided meals and preserves unknown and zero',()=>{
 const empty=personalNutritionOverview({meals:[],nextCursor:null},day);
 assert.deepEqual(empty,{recordedMeals:0,complete:true,totals:{calories:null,protein:null,carbs:null,fat:null}});
 const one=personalNutritionOverview({meals:[meal(1),meal(2,'voided')],nextCursor:null},day);
 assert.deepEqual(one,{recordedMeals:1,complete:true,totals:{calories:101,protein:1,carbs:null,fat:0}});
 const meals=Array.from({length:20},(_,i)=>meal(i+1));
 assert.deepEqual(personalNutritionOverview({meals,nextCursor:id(20)},day),{recordedMeals:20,complete:false,totals:null});
 assert.throws(()=>personalNutritionOverview({meals:[meal(1),meal(1)],nextCursor:null},day));
 assert.throws(()=>personalNutritionOverview({meals:[{...meal(1),consumedOn:'2026-12-08'}],nextCursor:null},day));
 assert.throws(()=>personalNutritionOverview({meals:[meal(1)],nextCursor:id(1)},day));
});
test('nutrition overview follows actual private diary save, revision, void and revoked session',async()=>{
 const f=await personalFixture();
 const scope={organizationId:id(10),clientId:id(100)},today=businessToday();
 const repo=createStudentNutritionPersistence(personalRpc(f),scope,businessToday);
 const read=async()=>personalNutritionOverview(await repo.diary(today),today);
 try{
  assert.equal((await read()).recordedMeals,0);
  const c=personalCommand(9780),r=await repo.save(c);
  assert.equal((await read()).totals?.calories,101);
  const edited=structuredClone(c);edited.requestId=id(9781);edited.mealId=r.mealId;edited.expectedRevision=1;edited.items[0].quantity.amount=50;
  await repo.save(edited);assert.equal((await read()).totals?.calories,50.5);
  await repo.save({...edited,requestId:id(9782),expectedRevision:2,operation:'void',items:[]});
  assert.equal((await read()).recordedMeals,0);
  await f.asStudent(8);await assert.rejects(read(),{kind:'denied'});
  await f.db.exec('reset role;update client_users set revoked_at=now() where user_id=\''+id(4)+'\'');
  await f.asStudent();await assert.rejects(read(),{kind:'denied'});
 }finally{repo.dispose();await f.db.close();}
});
