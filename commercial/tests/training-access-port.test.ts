import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrainingAccessPort,parseTrainingAccess} from '../lib/training-access-port';
import type {StudentModuleRpcClient} from '../lib/student-module-transports';
import {id} from './foundation-fixture';
const org=id(10),actor=id(1),staff=id(2),signal=()=>new AbortController().signal;
const initial={organizationId:org,staffId:staff,mode:'none' as const,canManage:true};
test('training access adapter scopes reads and compare-and-set writes',async()=>{
 const calls:{name:string;args:Record<string,unknown>}[]=[];
 let reply:unknown=initial;
 const client:StudentModuleRpcClient={rpc(name,args){calls.push({name,args});return {async abortSignal(){return {data:reply,error:null};}};}};
 const p=createTrainingAccessPort(client,org,actor,staff);
 assert.deepEqual(await p.read(signal()),initial);
 reply={...initial,mode:'write'};
 assert.equal((await p.save(initial,'write',signal())).mode,'write');
 assert.deepEqual(calls[1].args,{p_org:org,p_expected_user:actor,p_staff:staff,p_expected:'none',p_mode:'write'});
 await assert.rejects(p.save({...initial,canManage:false},'write',signal()),{kind:'rejected'});
 await assert.rejects(p.save(initial,'read',signal()),{kind:'uncertain'});
 assert.throws(()=>parseTrainingAccess({...initial,staffId:id(3)},org,staff));
 assert.throws(()=>parseTrainingAccess({...initial,mode:'admin'},org,staff));
});
test('training access adapter treats conflicts and lost acknowledgments distinctly',async()=>{
 let lost=false;
 const client:StudentModuleRpcClient={rpc(){return {async abortSignal(){if(lost)throw Error('network');return {data:null,error:{code:'PT409'}};}};}};
 const p=createTrainingAccessPort(client,org,actor,staff);
 await assert.rejects(p.save(initial,'write',signal()),{kind:'conflict'});
 lost=true;await assert.rejects(p.save(initial,'write',signal()),{kind:'uncertain'});
});
