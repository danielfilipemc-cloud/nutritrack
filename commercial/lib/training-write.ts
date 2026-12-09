import {parseTrainingExecution,parseTrainingPlan,type TrainingExecutionV1,type TrainingPlanV1,type TrainingScope} from './training-contract';
export type TrainingWriteV1={requestId:string;planId:string;operation:'save-draft';expected:number;body:TrainingPlanV1}
 |{requestId:string;planId:string;operation:'publish';expected:number;body:{recipientUserId:string}}
 |{requestId:string;planId:string;operation:'withdraw';expected:number;body:null}
 |{requestId:string;planId:string;operation:'record';expected:number;body:TrainingExecutionV1}
 |{requestId:string;planId:string;operation:'review';expected:null;body:{executionId:string;feedback:string|null}};
const fail=():never=>{throw new RangeError('Comando de treino inválido.');};
const obj=(x:unknown,keys:string[])=>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))return fail();return x as Record<string,unknown>;};
const uuid=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000'?x:fail();
const revision=(x:unknown,min:number)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=1000000?x:fail();
const same=(a:TrainingScope,b:TrainingScope)=>a.organizationId===b.organizationId&&a.clientId===b.clientId;
/** Normalization only. A trusted service must obtain scope, actor and exact
 * publication independently; expected is the state revision for edits and
 * publication event revision for recording, not the draft revision. */
export function prepareTrainingWrite(raw:unknown,scope:TrainingScope,today:string,publication?:{eventRevision:number;plan:unknown}):TrainingWriteV1{
 const v=obj(raw,['requestId','planId','operation','expected','body']),requestId=uuid(v.requestId),planId=uuid(v.planId);
 switch(v.operation){
 case 'save-draft':{const body=parseTrainingPlan(v.body);if(!same(body.scope,scope)||body.planId!==planId)return fail();return {requestId,planId,operation:v.operation,expected:revision(v.expected,0),body};}
 case 'publish':{const b=obj(v.body,['recipientUserId']);return {requestId,planId,operation:v.operation,expected:revision(v.expected,1),body:{recipientUserId:uuid(b.recipientUserId)}};}
 case 'withdraw':if(v.body!==null)return fail();return {requestId,planId,operation:v.operation,expected:revision(v.expected,1),body:null};
 case 'record':{const expected=revision(v.expected,1);if(!publication||publication.eventRevision!==expected)return fail();const body=parseTrainingExecution(v.body,publication.plan,scope,today);if(body.planId!==planId||body.requestId!==requestId)return fail();return {requestId,planId,operation:v.operation,expected,body};}
 case 'review':{const b=obj(v.body,['executionId','feedback']);if(v.expected!==null||b.feedback!==null&&(typeof b.feedback!=='string'||b.feedback.trim().length<1||b.feedback.trim().length>500))return fail();return {requestId,planId,operation:v.operation,expected:null,body:{executionId:uuid(b.executionId),feedback:b.feedback===null?null:(b.feedback as string).trim()}};}
 default:return fail();
 }
}
