import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfessionalTrainingPort,parseProfessionalTrainingContext} from '../lib/professional-training-port';
import type {StudentModuleRpcClient} from '../lib/student-module-transports';
import {id} from './foundation-fixture';
const scope={organizationId:id(10),clientId:id(100)},user=id(2),plan=id(500),signal=()=>new AbortController().signal;
test('professional transport binds identity and plan, refuses student recording and retains uncertain writes',async()=>{
 const calls:{name:string;args:Record<string,unknown>}[]=[];let code:string|undefined,lose=false;
 const client:StudentModuleRpcClient={rpc(name,args){calls.push({name,args});return {async abortSignal(){if(lose)throw Error('lost');return {data:name.endsWith('context_v1')?{planIds:[plan],hasMore:false,canWrite:true,recipientUserId:id(4)}:{},error:code?{code}:null};}};}};
 const p=createProfessionalTrainingPort(client,scope,user);
 assert.equal((await p.context(signal())).recipientUserId,id(4));
 await p.training(plan).read(signal());const command={operation:'withdraw' as const,planId:plan,requestId:id(600),expected:2,body:null};
 await p.training(plan).write(command,signal());
 assert.equal(calls[2].args.p_op,'withdraw');assert.equal(calls[2].args.p_body,null);
 assert.ok(calls.every(c=>c.args.p_org===scope.organizationId&&c.args.p_client===scope.clientId&&c.args.p_expected_user===user&&!Object.hasOwn(c.args,'p_actor')));
 assert.throws(()=>p.training(plan).write({...command,planId:id(501)},signal()),{kind:'rejected'});
 code='PT403';await assert.rejects(p.training(plan).write(command,signal()),{kind:'denied'});
 code='PT409';await assert.rejects(p.training(plan).write(command,signal()),{kind:'conflict'});
 lose=true;await assert.rejects(p.training(plan).write(command,signal()),{kind:'uncertain'});
});
test('professional context rejects ambiguous plan list and recipient on read-only projection',()=>{
 assert.throws(()=>parseProfessionalTrainingContext({planIds:[plan,plan],hasMore:false,canWrite:true,recipientUserId:id(4)}));
 assert.throws(()=>parseProfessionalTrainingContext({planIds:[],hasMore:false,canWrite:false,recipientUserId:id(4)}));
 assert.deepEqual(parseProfessionalTrainingContext({planIds:[plan],hasMore:false,canWrite:false,recipientUserId:null}),{planIds:[plan],hasMore:false,canWrite:false,recipientUserId:null});
});
