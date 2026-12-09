import test from 'node:test';
import assert from 'node:assert/strict';
import {connectedNavigation,verifyConnectedStudent} from '../lib/connected-student-context';
import type {StudentOverviewPort} from '../lib/authenticated-student-overview';
import {id} from './foundation-fixture';

const user=id(4),scope={organizationId:id(10),clientId:id(100)},signal=()=>new AbortController().signal;
const good={mode:'recent',satisfied:true,sessionExpiresAt:null,reason:'none',maximumDays:null};
const link={organization_id:scope.organizationId,client_id:scope.clientId,user_id:user,revoked_at:null};
const port=(override:Partial<StudentOverviewPort>={}):StudentOverviewPort=>({
 identity:async()=>user,links:async()=>[link],requirement:async()=>good,nutrition:async()=>null,assessment:async()=>null,...override
});
test('connected navigation blocks pending commands and requires confirmation for dirty drafts',()=>{
 assert.equal(connectedNavigation({dirty:false,pending:false}),'allow');
 assert.equal(connectedNavigation({dirty:true,pending:false}),'confirm');
 assert.equal(connectedNavigation({dirty:false,pending:true}),'blocked');
 assert.equal(connectedNavigation({dirty:true,pending:true}),'blocked');
});
test('connected scope verification rejects account or link changes during session check',async()=>{
 await verifyConnectedStudent(port(),user,scope,signal());
 let linked=true;
 await assert.rejects(verifyConnectedStudent(port({links:async()=>linked?[link]:[],requirement:async()=>{linked=false;return good;}}),user,scope,signal()));
 let identity=user;
 await assert.rejects(verifyConnectedStudent(port({identity:async()=>identity,requirement:async()=>{identity=id(8);return good;}}),user,scope,signal()));
 await assert.rejects(verifyConnectedStudent(port({requirement:async()=>({...good,satisfied:false})}),user,scope,signal()));
 const controller=new AbortController();
 await assert.rejects(verifyConnectedStudent(port({requirement:async()=>{controller.abort();return good;}}),user,scope,controller.signal));
});
