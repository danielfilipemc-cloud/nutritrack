import test from 'node:test';
import assert from 'node:assert/strict';
import {id} from './foundation-fixture';
import {blankRecoveryAnswers,parseRecoveryCommand,type RecoveryCommand} from '../lib/recovery-contract';
import {createRecoverySession,RecoverySessionError,type RecoveryTransport} from '../lib/recovery-session';
const scope={organizationId:id(10),clientId:id(100)},studentUserId=id(4),day='2026-12-09',today=()=>day;
const context={scope,studentUserId,day,today};
const cmd=(n=900)=>parseRecoveryCommand({requestId:id(n),expectedRevision:0,entry:{contractVersion:1,scope,studentUserId,day,revision:1,sharedWith:null,answers:{...blankRecoveryAnswers(),sleepMinutes:420}}},{scope,studentUserId,today:day});
test('recovery session exact retry retains original command, refuses new writes, rejects mismatched receipt',async()=>{
 const writes:RecoveryCommand[]=[];let attempt=0;
 const port:RecoveryTransport={read:async()=>null,write:async c=>{writes.push(structuredClone(c));attempt++;return attempt===1?{requestId:id(999),revision:1,replayed:false}:{requestId:c.requestId,revision:1,replayed:true};}};
 const s=createRecoverySession(port,context);await assert.rejects(s.submit(cmd()),/indisponível/);await s.read();const c=cmd();await assert.rejects(s.submit(c),/por confirmar/);c.entry.answers.sleepMinutes=0;assert.equal(s.state.uncertain,true);
 await s.read();await assert.rejects(s.submit(cmd(901)),/por confirmar/);assert.equal((await s.retryExact()).replayed,true);assert.deepEqual(writes[1],writes[0]);assert.equal(s.state.ready,false);
});
test('recovery session discards delayed response and distinguishes first rejection from retry denial',async()=>{
 let resolve:((v:unknown)=>void)|undefined;
 const s=createRecoverySession({read:async()=>new Promise(r=>{resolve=r;}),write:async()=>null},context);const p=s.read();s.dispose();resolve!(cmd().entry);await assert.rejects(p,/contexto/);assert.equal(s.entry,null);
 const rejected=createRecoverySession({read:async()=>null,write:async()=>{throw new RecoverySessionError('conflict');}},context);await rejected.read();await assert.rejects(rejected.submit(cmd()),/mudou/);assert.equal(rejected.state.uncertain,false);
 let attempts=0;const uncertain=createRecoverySession({read:async()=>null,write:async()=>{if(++attempts===1)throw Error('network');throw new RecoverySessionError('conflict');}},context);await uncertain.read();await assert.rejects(uncertain.submit(cmd()),/por confirmar/);await assert.rejects(uncertain.retryExact(),/por confirmar/);assert.equal(uncertain.state.uncertain,true);
});
