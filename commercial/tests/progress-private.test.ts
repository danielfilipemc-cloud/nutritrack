import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeProgressJpeg,parseProgressList,createProgressPort,photoLimit,type ProgressCommand} from '../lib/progress-private';
import {syntheticProgressJpeg as jpeg} from './progress-fixture';
import {id} from './foundation-fixture';
const scope={organizationId:id(10),clientId:id(100)},user=id(4),pid=id(700),day='2026-12-10',signal=()=>new AbortController().signal;
const meta={id:pid,day,pose:'front' as const,revision:1,bytes:decodeProgressJpeg(jpeg).length,shared:false,threadId:null};
const list={items:[meta],contacts:[],day};
test('Progress bounds JPEG bytes and only accepts canonical base64 with JPEG markers',()=>{
 assert.ok(decodeProgressJpeg(jpeg).length<photoLimit);
 for(const invalid of ['<svg/>','AAAA','data:image/jpeg;base64,'+jpeg,jpeg+'\n',jpeg.slice(0,-4), 'A'.repeat(204804)])assert.throws(()=>decodeProgressJpeg(invalid));
});
test('Progress metadata never includes image bytes or other recipient fields; staff requires current sharing',()=>{
 assert.deepEqual(parseProgressList(list,'student'),list);assert.deepEqual(parseProgressList(list,'privacy'),list);
 assert.throws(()=>parseProgressList(list,'staff'));
 assert.deepEqual(parseProgressList({...list,items:[{...meta,shared:true}]},'staff').items[0].threadId,null);
 for(const invalid of [{...list,items:[{...meta,jpeg}]},{...list,items:[meta,meta]},{...list,items:[{...meta,day:'2026-12-11'}]},{...list,items:[{...meta,shared:true}]},{...list,items:[{...meta,bytes:photoLimit+1}]}])assert.throws(()=>parseProgressList(invalid,'student'));
});
test('Progress scopes exact photo and revision and forbids staff mutation or detached owner creation',async()=>{
 const calls:unknown[]=[];let data:unknown=list;
 const client={rpc(name:string,args:Record<string,unknown>){calls.push([name,args]);return {async abortSignal(){return {data,error:null};}};}};
 const p=createProgressPort(client,scope,user,'student');await p.list(signal());data={id:pid,revision:1,jpeg};assert.equal((await p.read(meta,signal())).length,meta.bytes);
 data={id:pid,revision:2,jpeg};await assert.rejects(p.read(meta,signal()));
 const command:ProgressCommand={id:pid,requestId:id(701),expected:0,op:'create',body:{day,pose:'front',jpeg,adultConfirmed:true}};
 data={id:pid,requestId:id(701),revision:1,deleted:false,replayed:false};await p.action(command,signal());
 assert.deepEqual(calls.at(-1),['aura_progress_action_v1',{o:scope.organizationId,c:scope.clientId,u:user,audience:'student',pid,rid:id(701),op:'create',expected:0,b:command.body}]);
 await assert.rejects(createProgressPort(client,scope,id(2),'staff').action(command,signal()));
 const privacy=createProgressPort(client,null,user,'privacy');await assert.rejects(privacy.action(command,signal()));
 data={id:pid,requestId:id(702),revision:2,deleted:true,replayed:false};await privacy.action({id:pid,requestId:id(702),expected:1,op:'delete',body:{}},signal());
 assert.deepEqual(calls.at(-1),['aura_progress_action_v1',{o:null,c:null,u:user,audience:'privacy',pid,rid:id(702),op:'delete',expected:1,b:{}}]);
});
