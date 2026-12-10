import {parseTrainingRead} from './training-read';
import {personalNutritionOverview,personalRecoveryOverview} from './personal-overview';
import {parsePersonalPlanState} from './nutrition-personal-plan';
import {verifyConnectedStudent} from './connected-student-context';
import type {StudentOverviewPort,StudentScope} from './authenticated-student-overview';
import type {TrainingScope} from './training-contract';
import {validDate} from './validation';

export function todayTraining(raw:unknown,scope:TrainingScope,planId:string,day:string){
 if(!validDate(day))throw Error('Dia inválido.');
 const model=parseTrainingRead(raw,'student',scope,planId,day),active=model.active;
 const available=active!==null&&active.plan.from<=day&&day<=active.plan.to;
 const executions=available?model.executions.filter(e=>e.publicationRevision===active!.publicationRevision&&e.execution.performedOn===day):[];
 return {state:active===null?'none' as const:available?'available' as const:'outside-period' as const,
  title:active?.plan.title??null,sessions:available?active!.plan.sessions.map(s=>({id:s.id,title:s.title,recorded:executions.filter(e=>e.execution.sessionId===s.id).length})):[],
  limitedHistory:model.hasMore};
}
export function todayMealPlan(raw:unknown,scope:StudentScope,userId:string){
 const v=parsePersonalPlanState(raw,{...scope,userId});
 return {status:v.status,title:v.body?.title??null,meals:v.body?.meals.map(m=>({id:m.id,label:m.label,time:m.time,alternatives:m.alternatives.length}))??[]};
}
export type TodaySource<T>={status:'ready';value:T}|{status:'unavailable'}|{status:'not-selected'}|{status:'disabled'};
export type TodaySources={
 training:(signal:AbortSignal)=>Promise<unknown>;recovery:(signal:AbortSignal)=>Promise<unknown>;
 nutrition:(signal:AbortSignal)=>Promise<unknown>;mealPlan?: (signal:AbortSignal)=>Promise<unknown>;
};
async function read<T>(run:()=>Promise<T>):Promise<TodaySource<T>>{try{return {status:'ready',value:await run()};}catch{return {status:'unavailable'};}}
export async function loadToday(gate:StudentOverviewPort,scope:StudentScope,userId:string,day:string,planId:string|null,sources:TodaySources,signal:AbortSignal){
 if(!validDate(day)||signal.aborted)throw Error('Contexto indisponível.');
 await verifyConnectedStudent(gate,userId,scope,signal);
 const [training,recovery,nutrition,mealPlan]=await Promise.all([
  planId?read(async()=>todayTraining(await sources.training(signal),scope,planId,day)):Promise.resolve({status:'not-selected'} as const),
  read(async()=>personalRecoveryOverview(await sources.recovery(signal),scope,day)),
  read(async()=>personalNutritionOverview(await sources.nutrition(signal),day)),
  sources.mealPlan?read(async()=>todayMealPlan(await sources.mealPlan!(signal),scope,userId)):Promise.resolve({status:'disabled'} as const)
 ]);
 await verifyConnectedStudent(gate,userId,scope,signal);
 if(signal.aborted)throw Error('Contexto indisponível.');
 return {training,recovery,nutrition,mealPlan};
}
