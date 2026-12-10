import test from 'node:test';
import assert from 'node:assert/strict';
import {parseConnectList,parseConnectPage,createConnectPort,type ConnectCommand} from '../lib/connect-private';
import {id} from './foundation-fixture';
const scope={organizationId:id(10),clientId:id(100)},user=id(4),thread=id(700),signal=()=>new AbortController().signal;
const list={items:[{id:thread,label:'Synthetic coach',closed:false,started:true}],recipient:null};
const row={seq:2,sender:'staff',topic:'training',body:'Synthetic reply',sentAt:'2026-12-09T12:00:00Z'};
const page={threadId:thread,closed:false,started:true,items:[row],nextBefore:null};
test('Connect strict projection rejects foreign recipient, unordered messages, extra staff-only keys and invalid cursor',()=>{
 assert.deepEqual(parseConnectList(list,'student'),list);assert.deepEqual(parseConnectPage(page,thread,null),page);
 assert.throws(()=>parseConnectList({...list,recipient:{userId:id(8),linkedAt:row.sentAt}},'student'));
 assert.throws(()=>parseConnectList({...list,items:[list.items[0],list.items[0]]},'student'));
 for(const invalid of [{...page,threadId:id(701)},{...page,started:false},{...page,nextBefore:2},{...page,items:[row,row]},{...page,items:[{...row,senderId:id(2)}]},{...page,items:[{...row,body:' '.repeat(5)}]}])assert.throws(()=>parseConnectPage(invalid,thread,null));
 assert.throws(()=>parseConnectPage(page,thread,2));
});
test('Connect port binds actor, audience and thread, denies student opening and requires exact receipt',async()=>{
 const calls:unknown[]=[];let data:unknown=list;
 const p=createConnectPort({rpc(name,args){calls.push([name,args]);return {async abortSignal(){return {data,error:null};}};}},scope,user,'student');
 await p.list(signal());data=page;await p.read(thread,null,signal());
 const c:ConnectCommand={kind:'send',threadId:thread,requestId:id(702),topic:'training',body:'Synthetic question'};
 data={threadId:thread,requestId:id(702),seq:3,replayed:false};await p.mutate(c,signal());
 assert.deepEqual(calls[2],['aura_connect_send_v1',{o:scope.organizationId,c:scope.clientId,u:user,audience:'student',tid:thread,rid:id(702),category:'training',message:'Synthetic question'}]);
 await assert.rejects(p.mutate({kind:'open',threadId:thread,recipient:{userId:id(2),linkedAt:row.sentAt},label:'Synthetic coach'},signal()));
 data={threadId:thread,requestId:id(703),seq:3,replayed:false};await assert.rejects(p.mutate(c,signal()));
});
