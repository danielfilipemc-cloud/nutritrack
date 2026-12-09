import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverStudentOverviewScopes,loadStudentOverview,requireStudentOverviewSession,type StudentOverviewPort} from '../lib/authenticated-student-overview';
import {id} from './foundation-fixture';
const user=id(4),scope={organizationId:id(10),clientId:id(100)},day='2026-12-09',now=Date.parse(day+'T12:00:00Z');
const signal=()=>new AbortController().signal;
const link=(userId=user,org=scope.organizationId,client=scope.clientId)=>({organization_id:org,client_id:client,user_id:userId,revoked_at:null});
const good={mode:'recent',satisfied:true,sessionExpiresAt:null,reason:'none',maximumDays:null};
const make=(patch:Partial<StudentOverviewPort>={}):StudentOverviewPort=>({identity:async()=>user,links:async()=>[link()],requirement:async()=>good,nutrition:async()=>({meals:[],nextCursor:null}),assessment:async()=>[],...patch});
const run=(p:StudentOverviewPort,s=scope,a=signal())=>loadStudentOverview(p,user,s,day,a,()=>now);

test('auth overview requires exact verified identity and link, never guesses a role or scope',async()=>{
 assert.deepEqual(await discoverStudentOverviewScopes(make(),signal()),{userId:user,scopes:[scope]});
 let reads=0;
 const forbidden=make({links:async()=>[link(id(8))],nutrition:async()=>{reads++;return null;},assessment:async()=>{reads++;return null;}});
 await assert.rejects(run(forbidden));assert.equal(reads,0);
 await assert.rejects(run(make({links:async()=>[link(),link()]})));
 await assert.rejects(run(make(),{...scope,organizationId:id(20)}));
 await assert.rejects(run(make({identity:async()=>null})));
 const other={organizationId:id(20),clientId:scope.clientId};
 assert.deepEqual((await discoverStudentOverviewScopes(make({links:async()=>[link(),link(user,other.organizationId,other.clientId)]}),signal())).scopes,[scope,other]);
});
test('session gate rejects expired, malformed, blocked or unsupported policy before data reads',async()=>{
 const daily={mode:'daily',satisfied:true,sessionExpiresAt:'2026-12-10T00:00:00Z',reason:'none',maximumDays:7};
 assert.doesNotThrow(()=>requireStudentOverviewSession(daily,now));
 for(const bad of [{...daily,sessionExpiresAt:null},{...daily,sessionExpiresAt:'2026-12-09T12:00:00Z'},{...daily,maximumDays:90},{...good,satisfied:false},{...good,reason:'mfa-required'},{...good,extra:true},null]){
  let reads=0;await assert.rejects(run(make({requirement:async()=>bad,nutrition:async()=>{reads++;return {};}})));assert.equal(reads,0);
 }
});
test('successful gate preserves independent module denial but suppresses all on late revocation',async()=>{
 const result=await run(make({nutrition:async()=>{throw Error('denied');},assessment:async()=>[{id:id(700),assessed_on:day,weight_kg:80,height_cm:null,waist_cm:null}]}));
 assert.equal(result.nutrition.status,'unavailable');assert.equal(result.assessment.status,'ready');
 let checks=0;await assert.rejects(run(make({requirement:async()=>++checks===1?good:{...good,satisfied:false}})));assert.equal(checks,2);
 let linked=true;await assert.rejects(run(make({links:async()=>linked?[link()]:[],nutrition:async()=>{linked=false;return {meals:[],nextCursor:null};}})));
 let identity=user;await assert.rejects(run(make({identity:async()=>identity,assessment:async()=>{identity=id(8);return [];}})));
});
test('late response after scope disposal cannot publish or recheck as another account',async()=>{
 const controller=new AbortController();let release!:(v:unknown)=>void,started!:()=>void;
 const begin=new Promise<void>(r=>started=r);
 const pending=run(make({nutrition:async()=>{started();return new Promise(resolve=>release=resolve);}}),scope,controller.signal);
 await begin;controller.abort();release({meals:[],nextCursor:null});await assert.rejects(pending);
});
