import type {TrainingHistoryV1,TrainingReadV1} from './training-read';
import {summarizeTraining,type TrainingScope} from './training-contract';
import {trainingExercise} from './training-catalog';
type Side='total'|'left'|'right';
/** Compare observations only inside one exact publication and session.
 * Actual equipment setup, range of motion and rest are not measured; no claim
 * of adaptation, strength gain, readiness, or causal effect. */
export function trainingObservations(model:TrainingReadV1,scope:TrainingScope,today:string){
 const groups=new Map<string,TrainingHistoryV1[]>();
 for(const h of model.executions){
  const key=h.publicationRevision+':'+h.execution.sessionId;
  groups.set(key,[...(groups.get(key)??[]),h]);
 }
 return [...groups.values()].map(entries=>{
  const first=entries[0],session=first.plan.sessions.find(s=>s.id===first.execution.sessionId)!;
  // Within-day records are not ordered as physiological progression.
  const ordered=[...entries].sort((a,b)=>a.execution.performedOn.localeCompare(b.execution.performedOn)||a.execution.requestId.localeCompare(b.execution.requestId));
  const observations=ordered.map(h=>({requestId:h.execution.requestId,date:h.execution.performedOn,outcome:h.execution.outcome,reviewed:h.review!==null,positions:summarizeTraining(h.execution,h.plan,scope,today)}));
  return {publicationRevision:first.publicationRevision,planRevision:first.plan.revision,sessionId:session.id,sessionTitle:session.title,hasMore:model.hasMore,observations,
   positions:session.blocks.flatMap(b=>b.items.flatMap(i=>{
    const sides:Side[]=i.counting==='per-side'?['left','right']:['total'];
    return sides.map(side=>{
     const points=ordered.map(h=>{
      const rows=h.execution.results.filter(r=>r.itemId===i.id&&r.side===side),done=rows.filter(r=>r.status==='performed');
      const complete=rows.length===b.rounds&&done.length===rows.length;
      const allLoad=complete&&done.every(r=>r.loadKg!==null),allRir=complete&&done.every(r=>r.rir!==null);
      return {requestId:h.execution.requestId,date:h.execution.performedOn,performed:done.length,planned:rows.length,
       amount:complete?done.reduce((sum,r)=>sum+r.amount!,0):null,
       targetCounts:{below:done.filter(r=>r.amount!<i.target.min).length,within:done.filter(r=>r.amount!>=i.target.min&&r.amount!<=i.target.max).length,above:done.filter(r=>r.amount!>i.target.max).length,skipped:rows.filter(r=>r.status==='skipped').length,unrecorded:rows.filter(r=>r.status==='not-recorded').length},
       // Only identical external load across every performed set can be displayed as a single value.
       uniformLoadKg:allLoad&&done.every(r=>r.loadKg===done[0].loadKg)?done[0].loadKg:null,
       rirRange:allRir?{min:Math.min(...done.map(r=>r.rir!)),max:Math.max(...done.map(r=>r.rir!))}:null};
     });
     return {itemId:i.id,exerciseName:trainingExercise(i.exerciseId).name,mode:i.mode,side,target:{...i.target},points};
    });
   }))};
 });
}
