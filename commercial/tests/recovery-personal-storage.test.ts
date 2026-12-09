import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {foundationFixture,id} from './foundation-fixture';
import {businessToday} from '../lib/care';
import {parseRecoveryDay,recoveryWindow,recoveryScaleVersion} from '../lib/recovery-contract';
import {createRecoverySession} from '../lib/recovery-session';
test('personal Recovery storage: current body, exact latest replay, remove, stale refusal and relinking',async()=>{
 const f=await foundationFixture(),scope={organizationId:id(10),clientId:id(100)},today=businessToday();
 try{
 await f.db.exec(await readFile(new URL('../supabase/review/recovery-personal-v1.sql',import.meta.url),'utf8'));
 await f.db.exec(`insert into public.client_users(organization_id,client_id,user_id) values('${id(10)}','${id(100)}','${id(4)}');`);
 const body=parseRecoveryDay({contractVersion:1,scaleVersion:recoveryScaleVersion,scope,day:today,sleepMinutes:420,napMinutes:null,sleepQuality:3,fatigue:2,soreness:null,recovery:null},scope,today);
 async function write(actor:number,expected:number,request:number,b:unknown){return (await f.db.query<{value:Record<string,unknown>}>('select app_private.recovery_write_v1($1,$2,$3,$4,$5,$6,$7::jsonb) value',[scope.organizationId,scope.clientId,id(actor),today,expected,id(request),b===null?null:JSON.stringify(b)])).rows[0].value;}
 async function read(actor:number){return (await f.db.query<{value:unknown}>('select app_private.recovery_read_day_v1($1,$2,$3,$4) value',[scope.organizationId,scope.clientId,id(actor),today])).rows[0].value;}
 async function window(actor:number){return (await f.db.query<{value:unknown}>('select app_private.recovery_read_window_v1($1,$2,$3,$4,7) value',[scope.organizationId,scope.clientId,id(actor),today])).rows[0].value;}
 assert.deepEqual(await read(4),{revision:0,body:null});
 for(const actor of [1,2,5,8]){await assert.rejects(read(actor),/Recovery access denied/);await assert.rejects(write(actor,0,800,body),/Recovery access denied/);}
 await assert.rejects(write(4,0,800,{...body,fatigue:6}),/Invalid recovery command/);
 await assert.rejects(write(4,0,800,null),/Recovery revision conflict/);
 assert.equal((await write(4,0,800,body)).revision,1);assert.equal((await write(4,0,800,body)).replayed,true);
 await assert.rejects(write(4,0,800,{...body,fatigue:3}),/Recovery request conflict/);
 const revised={...body,sleepMinutes:0};assert.equal((await write(4,1,801,revised)).revision,2);
 await assert.rejects(write(4,0,800,body),/Recovery revision conflict/);
 assert.equal(recoveryWindow(await window(4),scope,today,today,7).sleep.averageMinutes,0);
 assert.equal((await write(4,2,802,null)).removed,true);assert.equal((await write(4,2,802,null)).replayed,true);
 assert.deepEqual(await read(4),{revision:3,body:null});assert.deepEqual(await window(4),[]);
 assert.deepEqual((await f.db.query<{n:number;stored:number}>('select count(*)::int n,count(body)::int as stored from app_private.recovery_days_v1')).rows[0],{n:1,stored:0});
 await assert.rejects(write(4,0,803,body),/Recovery revision conflict/);
 assert.equal((await write(4,3,804,body)).revision,4);
 // The same adapter used by a future UI is connected to the genuine local SQL.
 let lose=true;const session=createRecoverySession({readDay:async()=>read(4),readWindow:async()=>window(4),write:async c=>{
  const r=(await f.db.query<{value:unknown}>('select app_private.recovery_write_v1($1,$2,$3,$4,$5,$6,$7::jsonb) value',[scope.organizationId,scope.clientId,id(4),c.day,c.expectedRevision,c.requestId,c.body===null?null:JSON.stringify(c.body)])).rows[0].value;
  if(lose){lose=false;throw Error('simulated lost response after commit');}return r;
 }},{scope,today:()=>today});
 await session.readDay(today);await assert.rejects(session.save(revised,id(805)),/por confirmar/);assert.equal(session.state.uncertain,true);
 assert.equal((await session.retryExact()).replayed,true);assert.equal((await session.readDay(today)).revision,5);assert.equal((await session.readWindow(today,7)).sleep.averageMinutes,0);
 assert.equal((await session.remove(id(806))).removed,true);assert.deepEqual(await read(4),{revision:6,body:null});session.dispose();
 await f.db.exec(`update public.client_users set user_id='${id(8)}' where organization_id='${id(10)}' and client_id='${id(100)}'`);
 await assert.rejects(read(4),/Recovery access denied/);await assert.rejects(write(4,3,804,body),/Recovery access denied/);
 assert.deepEqual(await read(8),{revision:0,body:null});assert.deepEqual(await window(8),[]);
 await f.asUser(8);await assert.rejects(f.db.exec('select * from app_private.recovery_days_v1'));await assert.rejects(read(8));
 }finally{await f.db.close();}
});
