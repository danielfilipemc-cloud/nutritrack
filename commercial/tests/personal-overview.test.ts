import test from 'node:test';
import assert from 'node:assert/strict';
import {personalTrainingOverview,personalRecoveryOverview} from '../lib/personal-overview';
import {recoveryScaleVersion} from '../lib/recovery-contract';
import {id} from './foundation-fixture';

const scope={organizationId:id(10),clientId:id(100)},today='2026-12-09',planId=id(700);
const raw=(day=today)=>({contractVersion:1,scaleVersion:recoveryScaleVersion,scope,day,sleepMinutes:0,napMinutes:null,sleepQuality:null,fatigue:2,soreness:null,recovery:null});
test('personal overview preserves absence rather than inferring rest or zero sleep',()=>{
 assert.deepEqual(personalTrainingOverview({active:null,executions:[],hasMore:false},scope,planId,today),{activePlan:false,recordedToday:null,performedToday:null,limitedHistory:false});
 assert.deepEqual(personalRecoveryOverview([],scope,today),{reportedToday:false,sleepMinutesToday:null,reportedDays:0});
 assert.deepEqual(personalRecoveryOverview([{revision:1,body:raw('2026-12-08')}],scope,today),{reportedToday:false,sleepMinutesToday:null,reportedDays:1});
 assert.deepEqual(personalRecoveryOverview([{revision:1,body:raw()}],scope,today),{reportedToday:true,sleepMinutesToday:0,reportedDays:1});
 assert.deepEqual(personalRecoveryOverview([{revision:1,body:{...raw(),sleepMinutes:null}}],scope,today),{reportedToday:true,sleepMinutesToday:null,reportedDays:1});
});
test('personal overview rejects malformed, wrong audience, foreign and duplicate projections',()=>{
 assert.throws(()=>personalTrainingOverview({active:null,executions:[],hasMore:false,stateRevision:0,draft:null,recipientUserId:null,canWrite:true},scope,planId,today));
 assert.throws(()=>personalTrainingOverview({active:null,executions:[],hasMore:true},scope,planId,today));
 assert.throws(()=>personalRecoveryOverview([{revision:1,body:{...raw(),scope:{...scope,clientId:id(101)}}}],scope,today));
 assert.throws(()=>personalRecoveryOverview([{revision:1,body:raw()},{revision:2,body:raw()}],scope,today));
 assert.throws(()=>personalRecoveryOverview([{revision:1,body:raw('2026-12-10')}],scope,today));
});
