import {validDate} from './validation';
import {addDays} from './care';
import {nutritionRequest} from './nutrition-request';
import type {StudentModuleRpcClient} from './student-module-transports';
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const exact=(x:unknown,keys:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const day=(x:unknown):x is string=>typeof x==='string'&&validDate(x)&&x>='2000-01-01'&&x<='2100-12-31';
const count=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const fail=():never=>{throw Error('Projeção profissional inválida.');};
export type Professional360Row={id:string;name:string;assessment:{latestDay:string|null}|null;followup:{nextReview:string|null;activeGoals:number;overdueGoals:number}|null;training:{publishedPlans:number;unreviewedExecutions:number}|null;nutrition:boolean;schedule:boolean};
export type Professional360Page={organizationId:string;day:string;items:Professional360Row[];nextCursor:string|null};
export function parseProfessional360(raw:unknown,org:string,after:string|null):Professional360Page{
 if(!uuid(org)||after!==null&&!uuid(after)||!exact(raw,['organizationId','day','items','nextCursor'])||raw.organizationId!==org||!day(raw.day)||!Array.isArray(raw.items)||raw.items.length>25)return fail();
 const date=raw.day;let previous=after;
 const items=raw.items.map((x:unknown)=>{
  if(!exact(x,['id','name','assessment','followup','training','nutrition','schedule'])||!uuid(x.id)||previous!==null&&x.id<=previous||typeof x.name!=='string'||!x.name.trim()||x.name.length>160||typeof x.nutrition!=='boolean'||typeof x.schedule!=='boolean')return fail();
  previous=x.id;
  const a=x.assessment,f=x.followup,t=x.training;
  if(a!==null&&(!exact(a,['latestDay'])||a.latestDay!==null&&(!day(a.latestDay)||a.latestDay>date)))return fail();
  if(f!==null&&(!exact(f,['nextReview','activeGoals','overdueGoals'])||f.nextReview!==null&&!day(f.nextReview)||!count(f.activeGoals)||!count(f.overdueGoals)||f.overdueGoals>f.activeGoals))return fail();
  if(t!==null&&(!exact(t,['publishedPlans','unreviewedExecutions'])||!count(t.publishedPlans)||!count(t.unreviewedExecutions)))return fail();
  return x as unknown as Professional360Row;
 });
 if(raw.nextCursor!==null&&(!uuid(raw.nextCursor)||items.length!==25||raw.nextCursor!==items.at(-1)?.id))return fail();
 return {organizationId:org,day:date,items,nextCursor:raw.nextCursor};
}
export function professional360Signals(row:Professional360Row,today:string){
 const assessmentDue=row.assessment===null?null:row.assessment.latestDay===null||row.assessment.latestDay<addDays(today,-30);
 const reviewDue=row.followup===null?null:row.followup.nextReview!==null&&row.followup.nextReview<=today;
 const goalOverdue=row.followup===null?null:row.followup.overdueGoals>0;
 const trainingReview=row.training===null?null:row.training.unreviewedExecutions>0;
 return {assessmentDue,reviewDue,goalOverdue,trainingReview,hasPriority:[assessmentDue,reviewDue,goalOverdue,trainingReview].some(v=>v===true)};
}
export function professional360Summary(page:Professional360Page){
 const rows=page.items,s=rows.map(r=>professional360Signals(r,page.day));
 return {loaded:rows.length,priorities:s.filter(x=>x.hasPriority).length,assessments:{available:rows.filter(r=>r.assessment!==null).length,due:s.filter(x=>x.assessmentDue===true).length},followup:{available:rows.filter(r=>r.followup!==null).length,due:s.filter(x=>x.reviewDue===true||x.goalOverdue===true).length},training:{available:rows.filter(r=>r.training!==null).length,due:s.filter(x=>x.trainingReview===true).length}};
}
export function createProfessional360Port(client:StudentModuleRpcClient,org:string,userId:string){
 if(!uuid(org)||!uuid(userId))return fail();
 return async(search:string,after:string|null,signal:AbortSignal)=>{
  if(search.length>160||/[\u0000-\u001f]/.test(search)||after!==null&&!uuid(after))return fail();
  const r=await nutritionRequest(signal,s=>client.rpc('aura_professional_360_v1',{p_org:org,p_expected_user:userId,p_search:search,p_after:after}).abortSignal(s));
  if(signal.aborted||r.error)return fail();
  return parseProfessional360(r.data,org,after);
 };
}
