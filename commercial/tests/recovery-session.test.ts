import test from 'node:test';
import assert from 'node:assert/strict';
import {id} from './foundation-fixture';
import {parseRecoveryDay,recoveryScaleVersion} from '../lib/recovery-contract';
import {createRecoverySession,RecoverySessionError,type RecoveryCommand,type RecoveryTransport} from '../lib/recovery-session';
const scope={organizationId:id(10),clientId:id(100)},today='2026-12-09',context={scope,today:()=>today};
const body=parseRecoveryDay({contractVersion:1,scaleVersion:recoveryScaleVersion,scope,day:today,sleepMinutes:420,napMinutes:null,sleepQuality:3,fatigue:2,soreness:null,recovery:null},scope,today);
test('personal Recovery session validates receipt, retains exact pending command and blocks other days',async()=>{
 const writes:RecoveryCommand[]=[];let release:((x:unknown)=>void)|undefined;
 const port:RecoveryTransport={readDay:async()=>({revision:0,body:null}),readWindow:async()=>[],write:async c=>{writes.push(structuredClone(c));return new Promise(resolve=>{release=resolve;});}};
 const s=createRecoverySession(port,context);await assert.rejects(s.save(body,id(700)),/indisponível/);await s.readDay(today);
 const first=s.save(body,id(700));await assert.rejects(s.save(body,id(701)),/mudou/);
 release!({day:today,revision:2,requestId:id(700),removed:false,replayed:false});await assert.rejects(first,/por confirmar/);
 assert.equal(s.state.uncertain,true);await assert.rejects(s.readDay('2026-12-08'),/por confirmar/);await assert.rejects(s.save(body,id(701)),/por confirmar/);
 const retry=s.retryExact();assert.deepEqual(writes[1],writes[0]);release!({day:today,revision:1,requestId:id(700),removed:false,replayed:true});assert.equal((await retry).replayed,true);assert.equal(s.state.ready,false);
});
test('recovery session refuses foreign day, stale reads and removal of missing record',async()=>{
 const p:RecoveryTransport={readDay:async()=>({revision:0,body:null}),readWindow:async()=>[],write:async()=>{throw new RecoverySessionError('denied');}};
 const s=createRecoverySession(p,context);await s.readDay(today);await assert.rejects(s.remove(id(702)),/recusado/);await assert.rejects(s.save({...body,day:'2026-12-08'},id(703)),/recusado/);
 await assert.rejects(s.save(body,id(704)),/Sem acesso/);assert.equal(s.state.uncertain,false);
 const wrong=createRecoverySession({...p,readDay:async()=>({revision:1,body:{...body,day:'2026-12-08'}})},context);await assert.rejects(wrong.readDay(today),/indisponível/);assert.equal(wrong.projection,null);
 let release:((v:unknown)=>void)|undefined;
 const late=createRecoverySession({...p,readDay:async()=>new Promise(resolve=>{release=resolve;})},context);const reading=late.readDay(today);late.dispose();release!({revision:1,body});await assert.rejects(reading,/contexto/);assert.equal(late.projection,null);
});
test('recovery exact retry denial cannot resolve a lost first response',async()=>{
 let retry=false;const s=createRecoverySession({readDay:async()=>({revision:1,body}),readWindow:async()=>[{revision:1,body}],write:async()=>{if(retry)throw new RecoverySessionError('denied');throw Error('network');}},context);
 await s.readDay(today);await assert.rejects(s.remove(id(705)),/por confirmar/);retry=true;await assert.rejects(s.retryExact(),/por confirmar/);assert.equal(s.state.uncertain,true);
 assert.equal((await s.readWindow(today,7)).reportedDays,1);assert.equal(s.state.uncertain,true);
});
