import test from 'node:test';
import assert from 'node:assert/strict';
import {createStudentModuleTransports,parseStudentTrainingPlans,type StudentModuleRpcClient} from '../lib/student-module-transports';
import {id} from './foundation-fixture';
const scope={organizationId:id(10),clientId:id(100)},user=id(4),plan=id(700),signal=()=>new AbortController().signal;
test('student module transport binds all requests to exact scope and expected account, not actor or staff operation',async()=>{
 const calls:{name:string;args:Record<string,unknown>}[]=[];
 const client:StudentModuleRpcClient={rpc(name,args){calls.push({name,args});return {async abortSignal(){return {data:name.endsWith('plans_v1')?{planIds:[plan],hasMore:false}:{},error:null};}};}};
 const ports=createStudentModuleTransports(client,scope,user);
 assert.deepEqual(await ports.plans(signal()),{planIds:[plan],hasMore:false});
 await ports.training(plan).read(signal());await ports.recovery.readDay('2026-12-09',signal());await ports.recovery.readWindow('2026-12-09',28,signal());
 await ports.recovery.write({day:'2026-12-09',requestId:id(701),expectedRevision:1,body:null},signal());
 assert.throws(()=>ports.training(plan).write({operation:'withdraw',planId:plan,requestId:id(702),expected:1,body:null},signal()),{kind:'rejected'});
 assert.equal(calls.length,5);
 assert.ok(calls.every(c=>c.args.p_org===scope.organizationId&&c.args.p_client===scope.clientId&&c.args.p_expected_user===user&&!Object.hasOwn(c.args,'p_actor')));
 assert.equal(calls.at(-1)?.name,'aura_student_recovery_write_v1');
 assert.equal(calls.at(-1)?.args.p_body,null);
 for(const raw of [{planIds:[plan,plan],hasMore:false},{planIds:[],hasMore:true},{planIds:[plan],hasMore:false,actor:user}])assert.throws(()=>parseStudentTrainingPlans(raw));
});
test('student module transport distinguishes transactional rejection from an unknown write outcome',async()=>{
 let code:string|undefined='PT409',lost=false;
 const client:StudentModuleRpcClient={rpc(){return {async abortSignal(){if(lost)throw Error('network');return {data:null,error:{code}};}};}};
 const ports=createStudentModuleTransports(client,scope,user),cmd={day:'2026-12-09',requestId:id(701),expectedRevision:1,body:null};
 await assert.rejects(ports.recovery.write(cmd,signal()),{kind:'conflict'});code='42501';
 await assert.rejects(ports.training(plan).read(signal()),{kind:'denied'});code='XX000';
 await assert.rejects(ports.recovery.write(cmd,signal()),{kind:'uncertain'});lost=true;
 await assert.rejects(ports.recovery.write(cmd,signal()),{kind:'uncertain'});
 const a=new AbortController();a.abort();await assert.rejects(ports.recovery.readDay(cmd.day,a.signal),{kind:'stale'});
});
