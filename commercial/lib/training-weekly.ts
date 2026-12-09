import {addDays} from './care';
import {validDate} from './validation';
import {trainingObservations} from './training-observations';
import type {TrainingReadV1} from './training-read';
import type {TrainingScope} from './training-contract';
/** Monday–Sunday civil weeks. Never infer unlogged workouts or calendar
 * adherence from the last 50 records. Do not mix publication recipients. */
export function trainingWeekStart(day:string){
 if(!validDate(day))throw new RangeError('Data de treino inválida.');
 return addDays(day,-((new Date(day+'T12:00:00Z').getUTCDay()+6)%7));
}
type Week={publicationRevision:number;planRevision:number;weekStart:string;weekEnd:string;recordedExecutions:number;completedExecutions:number;partialExecutions:number;reviewedExecutions:number;recordedDays:number;daysWithPerformedResults:number;executionsWithPerformedResults:number;performedSlots:number;skippedSlots:number;unrecordedSlots:number;hasMore:boolean};
export function trainingWeeklyHistory(model:TrainingReadV1,scope:TrainingScope,today:string){
 const groups=trainingObservations(model,scope,today);
 const weeks=new Map<string,Week&{dates:Set<string>;performedDates:Set<string>}>();
 for(const g of groups)for(const o of g.observations){
  const weekStart=trainingWeekStart(o.date),key=g.publicationRevision+':'+weekStart;
  let w=weeks.get(key);
  if(!w){w={publicationRevision:g.publicationRevision,planRevision:g.planRevision,weekStart,weekEnd:addDays(weekStart,6),recordedExecutions:0,completedExecutions:0,partialExecutions:0,reviewedExecutions:0,recordedDays:0,daysWithPerformedResults:0,executionsWithPerformedResults:0,performedSlots:0,skippedSlots:0,unrecordedSlots:0,hasMore:model.hasMore,dates:new Set(),performedDates:new Set()};weeks.set(key,w);}
  w.recordedExecutions++;w.completedExecutions+=Number(o.outcome==='completed');w.partialExecutions+=Number(o.outcome==='partial');w.reviewedExecutions+=Number(o.reviewed);w.dates.add(o.date);
  const performed=o.positions.reduce((sum,p)=>sum+p.performedSlots,0);
  w.performedSlots+=performed;w.skippedSlots+=o.positions.reduce((sum,p)=>sum+p.skippedSlots,0);w.unrecordedSlots+=o.positions.reduce((sum,p)=>sum+p.unrecordedSlots,0);
  if(performed>0){w.performedDates.add(o.date);w.executionsWithPerformedResults++;}
 }
 const overview=[...weeks.values()].map(({dates,performedDates,...w})=>({...w,recordedDays:dates.size,daysWithPerformedResults:performedDates.size})).sort((a,b)=>b.weekStart.localeCompare(a.weekStart)||b.publicationRevision-a.publicationRevision);
 // Each position is separate, even when the same exercise appears in two sessions.
 // Only observed amounts are summed. Missing sets do not turn into zero.
 const positions=groups.flatMap(g=>g.positions.map(p=>{
  const byWeek=new Map<string,typeof p.points>();
  for(const point of p.points){const key=trainingWeekStart(point.date);byWeek.set(key,[...(byWeek.get(key)??[]),point]);}
  return {publicationRevision:g.publicationRevision,planRevision:g.planRevision,sessionId:g.sessionId,sessionTitle:g.sessionTitle,itemId:p.itemId,exerciseName:p.exerciseName,mode:p.mode,side:p.side,weeks:[...byWeek.entries()].map(([weekStart,points])=>{
   const recordedSlots=points.reduce((s,p)=>s+p.performed,0),plannedSlots=points.reduce((s,p)=>s+p.planned,0);
   const amounts=points.filter(p=>p.amount!==null);
   return {weekStart,weekEnd:addDays(weekStart,6),recordedExecutions:points.length,performedSlots:recordedSlots,plannedSlots,skippedSlots:points.reduce((s,p)=>s+p.targetCounts.skipped,0),unrecordedSlots:points.reduce((s,p)=>s+p.targetCounts.unrecorded,0),
    // Complete per-session totals only; if ANY session-position incomplete, suppress the aggregate.
    totalAmount:amounts.length===points.length?amounts.reduce((sum,p)=>sum+p.amount!,0):null};
  }).sort((a,b)=>b.weekStart.localeCompare(a.weekStart))};
 }));
 return {coverage:'loaded-records-only' as const,hasMore:model.hasMore,overview,positions};
}
/** Minimal aggregate for a FUTURE independently authorized Assessment/Recovery
 * host. Only the exact active publication, never historic recipients or notes.
 * No shared authorization, new API, score, readiness or causal inference. */
export function trainingContextForDay(model:TrainingReadV1,scope:TrainingScope,today:string,day:string){
 if(!validDate(day)||!validDate(today)||day>today)throw new RangeError('Dia inválido.');
 if(!model.active)return null;
 const active=model.active;if(active.plan.scope.organizationId!==scope.organizationId||active.plan.scope.clientId!==scope.clientId)throw new RangeError('Âmbito de treino inválido.');
 const matching=model.executions.filter(h=>h.publicationRevision===active.publicationRevision&&h.execution.performedOn===day);
 if(day<active.plan.from||day>active.plan.to||matching.length===0)return null;
 const groups=trainingObservations({...model,executions:matching},scope,today);
 const observations=groups.flatMap(g=>g.observations);
 return {scope:{...scope},day,publicationRevision:active.publicationRevision,planRevision:active.plan.revision,coverage:'loaded-records-only' as const,hasMore:model.hasMore,recordedExecutions:observations.length,executionsWithPerformedResults:observations.filter(o=>o.positions.some(p=>p.performedSlots>0)).length,completedExecutions:observations.filter(o=>o.outcome==='completed').length,performedSlots:observations.reduce((s,o)=>s+o.positions.reduce((n,p)=>n+p.performedSlots,0),0),unrecordedSlots:observations.reduce((s,o)=>s+o.positions.reduce((n,p)=>n+p.unrecordedSlots,0),0)};
}
