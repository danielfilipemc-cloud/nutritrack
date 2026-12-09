import test from 'node:test';
import assert from 'node:assert/strict';
import {personalAssessmentOverview} from '../lib/personal-assessment-overview';
import {foundationFixture,id} from './foundation-fixture';
import {businessToday,addDays} from '../lib/care';

const day='2026-12-09';
const row=(n:number,date=day)=>({id:id(n),assessed_on:date,weight_kg:80,height_cm:175,waist_cm:null});
test('published assessment overview distinguishes no data, same-day ambiguity and page limits',()=>{
 assert.deepEqual(personalAssessmentOverview([],day),{loadedCount:0,mayHaveMore:false,latestDay:null,multipleLatest:false,latestValues:null});
 assert.deepEqual(personalAssessmentOverview([row(2),row(1,'2026-12-08')],day).latestValues,{weight_kg:80,height_cm:175,waist_cm:null});
 const multiple=personalAssessmentOverview([row(2),row(1)],day);assert.equal(multiple.multipleLatest,true);assert.equal(multiple.latestValues,null);
 assert.equal(personalAssessmentOverview(Array.from({length:25},(_,i)=>row(25-i)),day).mayHaveMore,true);
 for(const malformed of [[row(1),row(1)],[row(1),row(2)],[row(1,'2026-12-10')],[{...row(1),note:'private'}],[{...row(1),weight_kg:0}],[{...row(1),weight_kg:null,height_cm:null}]]){
  assert.throws(()=>personalAssessmentOverview(malformed,day));
 }
});
test('student assessment overview follows actual publication, withdrawal and revoked linkage',async()=>{
 const f=await foundationFixture(),org=id(10),client=id(100),today=businessToday();
 const read=async()=>personalAssessmentOverview((await f.db.query('select id,assessed_on::text,weight_kg::float8,height_cm::float8,waist_cm::float8 from aura_student_assessments($1,$2,0)',[org,client])).rows,today);
 try{
  await f.grant(2,100,['profile','assessments']);
  await f.db.exec(`reset role;insert into client_users(organization_id,client_id,user_id) values('${org}','${client}','${id(4)}');`);
  await f.asUser(2);
  const a=(await f.db.query<{value:string}>('select aura_assessment_create($1,$2,$3,80,175,90) value',[org,client,addDays(today,-1)])).rows[0].value;
  await f.db.query('select aura_assessment_create($1,$2,$3,79,175,89)',[org,client,today]);
  await f.asUser(4);assert.equal((await read()).loadedCount,0);
  await f.asUser(2);await f.db.query('select aura_assessment_share($1,$2,true,1)',[org,a]);
  await f.asUser(4);assert.equal((await read()).latestValues?.weight_kg,80);
  await f.asUser(2);await f.db.query('select aura_assessment_share($1,$2,false,2)',[org,a]);
  await f.asUser(4);assert.equal((await read()).loadedCount,0);
  await f.asUser(8);await assert.rejects(read());
  await f.asUser(1);await f.db.query('select aura_student_revoke($1,$2)',[org,client]);
  await f.asUser(4);await assert.rejects(read());
 }finally{await f.db.close();}
});
