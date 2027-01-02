/** Offer rehearsal: the 24-source order and Git blob identities of tests/b2b-installation.test.ts, then the three lock order corrections and the withdrawn source warning. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {sha256Lf} from './personal-recipes-sources';
export const offerSqlSources=[
 ['prepared/20261028140720_nutrition_water_native.sql','5cf43c81b1ef37f4c2d9dd314399ab20004a547e'],
 ['prepared/20261028160819_nutrition_documents_native.sql','8cb9a2eede38f1d741fcff327ceb1ea0c28de8d1'],
 ['prepared/20261113225824_nutrition_personal_access.sql','b94c7bcc78a4a55fe349e55cd0b662ff4471bdcc'],
 ['prepared/20261113225825_nutrition_personal_targets.sql','df7cd2db6f7984325d41033855d87d50cb6b3a60'],
 ['prepared/20261114003207_nutrition_personal_export.sql','e077f788572ca3227c31067d040570a0a22fe68b'],
 ['prepared/20261114234627_nutrition_personal_plan_reference.sql','fbce3cb127e401e7c2c1401e45d2ad3869f687fc'],
 ['prepared/20261115004835_nutrition_personal_plan_changes.sql','cc95c27a7abc24168875d79e4bd2660bf62dcf61'],
 ['prepared/20261115235255_private_participant_daily_session.sql','cee2fdc7e605a84ca57e202627167d8227b2a896'],
 ['prepared/20261116154212_participant_thirty_day_sessions.sql','6df3ff040347872b6741d44ba2dc4c3391c6127d'],
 ['review/training-native-v1.sql','091b3f0998684ac1867501e22c14ce3b2d9a0b7d'],
 ['review/recovery-personal-v1.sql','53e5746467b9b1084ff45706225b41d69c1b307a'],
 ['review/student-training-recovery-rpc-v1.sql','cc3eb36b78afab87d98f175bb4fda2eb5dc8c090'],
 ['review/student-connected-reads-v1.sql','6ac17e247c53b6f9b9e9e9f0790c4d1e462e9a4f'],
 ['review/professional-training-rpc-v1.sql','b05755552b52e128d98fb605ce63cd4c6d5c1997'],
 ['review/training-access-management-v1.sql','d4df5a8c8a726851d6697ce0c2e36e012d7a28e8'],
 ['review/assessment-context-v1.sql','c62914d6ecea51f7d1a839734c327690828d44a2'],
 ['review/professional-assessment-rpc-v1.sql','824712899c8c9af77c94712245fe294980787056'],
 ['review/student-goals-composition-sharing-v1.sql','646ee81e6d65cf1d97cc3af4005875ac68fb715b'],
 ['review/nutrition-new-meal-mass.sql','6145534693dba8b6cb3973cbbc3104129d852b21'],
 ['review/nutrition-new-document-mass.sql','fb7f11cae8057761154e3ce1f8bdb440b9d85fab'],
 ['review/nutrition-plan-offer-v1.sql','efb1197c145f849eb2cf7cb4b89d9b5f2706ae13'],
 ['review/nutrition-plan-offer-discovery-v1.sql','a4d385a5ee9b2d0731c22060666b04a8fa5d410e'],
 ['review/nutrition-plan-offer-lifecycle-v2.sql','b5562d63908d9003239314493b314b59b22e25aa'],
 ['review/nutrition-personal-frozen-recipes-v2.sql','2857f350ae22226fea91d7610135b5f5247b6cc4'],
 ['review/nutrition-personal-plan-lock-order-v3.sql','bbb0b976a7ecd2ecb20628333db30673b10b51cb'],
 ['review/nutrition-daily-meal-lock-order-v1.sql','34a7258d14afce5d6bdb174f7e706a881bced26d'],
 ['review/nutrition-daily-targets-lock-order-v1.sql','bd3d67b07861ff60d94ef7d882f34b4ccc49e395'],
 ['review/nutrition-plan-source-alert-v1.sql','1c331f4127b3361db2b503f3fba1dbcc0a0e2540'],
] as const;
export async function offerSqlBundle(){
 return Promise.all(offerSqlSources.map(async([name,blob])=>{
  const sql=(await readFile(new URL('../supabase/'+name,import.meta.url),'utf8')).replace(/\r\n/g,'\n'),bytes=Buffer.from(sql,'utf8');
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),blob,name+' blob identity');
  return {name,sql,sha256:sha256Lf(sql)};
 }));
}
