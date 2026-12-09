import {parseTrainingExecution,parseTrainingPlan,type TrainingExecutionV1,type TrainingPlanV1,type TrainingScope} from './training-contract';
export type TrainingActiveV1={publicationRevision:number;plan:TrainingPlanV1};
export type TrainingHistoryV1=TrainingActiveV1&{execution:TrainingExecutionV1;review:{feedback:string|null;reviewedAt:string}|null};
type Shared={active:TrainingActiveV1|null;executions:TrainingHistoryV1[];hasMore:boolean};
export type TrainingReadV1=(Shared&{audience:'student'})|(Shared&{audience:'professional';stateRevision:number;draft:TrainingPlanV1|null;recipientUserId:string|null;canWrite:boolean});
const fail=():never=>{throw new RangeError('A resposta de treino é inválida ou não corresponde ao acompanhamento.');};
const object=(x:unknown,keys:string[])=>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))return fail();return x as Record<string,unknown>;};
const revision=(x:unknown,min:number)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=1000000?x:fail();
const uuid=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000'?x:fail();
/** Validate a server-authorized audience projection before rendering.
 * Scope checks are defense in depth, never proof of authentication/authorization.
 * Historical results are validated against their own frozen plan, not today's draft. */
export function parseTrainingRead(raw:unknown,audience:'student'|'professional',scope:TrainingScope,planId:string,today:string):TrainingReadV1{
 if(audience!=='student'&&audience!=='professional')return fail();
 const professional=audience==='professional',v=object(raw,['active','executions','hasMore',...(professional?['stateRevision','draft','recipientUserId','canWrite']:[])]);
 const plans=new Map<number,string>();
 function checkedPlan(x:unknown){
  const p=parseTrainingPlan(x);if(p.scope.organizationId!==scope.organizationId||p.scope.clientId!==scope.clientId||p.planId!==planId)return fail();
  const normalized=JSON.stringify(p),previous=plans.get(p.revision);if(previous!==undefined&&previous!==normalized)return fail();
  plans.set(p.revision,normalized);return p;
 }
 function publication(x:Record<string,unknown>):TrainingActiveV1{const plan=checkedPlan(x.plan),publicationRevision=revision(x.publicationRevision,2);if(publicationRevision<=plan.revision)return fail();return {publicationRevision,plan};}
 const active=v.active===null?null:publication(object(v.active,['publicationRevision','plan']));
 if(!Array.isArray(v.executions)||v.executions.length>50||typeof v.hasMore!=='boolean'||v.hasMore&&v.executions.length!==50)return fail();
 const ids=new Set<string>(),events=new Map<number,number>();
 if(active)events.set(active.publicationRevision,active.plan.revision);
 const executions=v.executions.map(x=>{
  const r=object(x,['publicationRevision','plan','execution','review']),p=publication(r),execution=parseTrainingExecution(r.execution,p.plan,scope,today);
  const known=events.get(p.publicationRevision);if(known!==undefined&&known!==p.plan.revision||active&&p.publicationRevision>active.publicationRevision||ids.has(execution.requestId))return fail();events.set(p.publicationRevision,p.plan.revision);ids.add(execution.requestId);
  let review:TrainingHistoryV1['review']=null;
  if(r.review!==null){const n=object(r.review,['feedback','reviewedAt']);if(n.feedback!==null&&(typeof n.feedback!=='string'||n.feedback.trim().length<1||n.feedback.trim().length>500)||typeof n.reviewedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(n.reviewedAt)||!Number.isFinite(Date.parse(n.reviewedAt)))return fail();review={feedback:n.feedback===null?null:(n.feedback as string).trim(),reviewedAt:n.reviewedAt};}
  return {...p,execution,review};
 });
 const shared={active,executions,hasMore:v.hasMore};
 if(!professional)return {...shared,audience:'student'};
 const stateRevision=revision(v.stateRevision,0),draft=v.draft===null?null:checkedPlan(v.draft),recipientUserId=v.recipientUserId===null?null:uuid(v.recipientUserId);
 if(typeof v.canWrite!=='boolean'||(stateRevision===0)!==(draft===null)||(active===null)!==(recipientUserId===null)||!draft&&(active!==null||executions.length>0)||draft&&(draft.revision>stateRevision||active!==null&&(active.plan.revision>draft.revision||active.publicationRevision>stateRevision)||executions.some(e=>e.plan.revision>draft.revision||e.publicationRevision>stateRevision)))return fail();
 return {...shared,audience:'professional',stateRevision,draft,recipientUserId,canWrite:v.canWrite};
}
