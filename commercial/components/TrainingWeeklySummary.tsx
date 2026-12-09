'use client';
import {trainingWeeklyHistory} from '../lib/training-weekly';
import type {TrainingReadV1} from '../lib/training-read';
import type {TrainingScope} from '../lib/training-contract';
export default function TrainingWeeklySummary({model,scope,today}:{model:TrainingReadV1;scope:TrainingScope;today:string}){
 const w=trainingWeeklyHistory(model,scope,today);
 return <details><summary>Frequência e volume semanal registados</summary>
 <p>Segunda a domingo. Resumo dos registos carregados, separado por publicação. Uma data sem registos não significa descanso ou treino em falta.</p>
 {w.hasMore&&<p role="status">Histórico limitado a 50 registos: as semanas podem estar incompletas.</p>}
 {w.overview.length===0?<p>Sem registos para resumir.</p>:w.overview.map(v=><section key={v.publicationRevision+':'+v.weekStart}><h4>{v.weekStart} a {v.weekEnd} · publicação {v.publicationRevision}</h4>
 <p>{v.recordedExecutions} {v.recordedExecutions===1?'sessão registada':'sessões registadas'} em {v.recordedDays} {v.recordedDays===1?'dia':'dias'}; {v.daysWithPerformedResults} {v.daysWithPerformedResults===1?'dia':'dias'} com séries registadas como realizadas.</p>
 <p>{v.completedExecutions} concluídas · {v.partialExecutions} parciais · {v.reviewedExecutions} revistas.</p>
 <p>{v.performedSlots} séries/lados realizados · {v.skippedSlots} não realizados · {v.unrecordedSlots} por registar.</p>
 <details><summary>Volume por posição e lado</summary><p>Não é volume por músculo. Os totais só aparecem quando todas as séries dessa posição estão registadas como realizadas.</p>
 <ul>{w.positions.filter(p=>p.publicationRevision===v.publicationRevision).flatMap(p=>p.weeks.filter(q=>q.weekStart===v.weekStart).map(q=><li key={p.sessionId+':'+p.itemId+':'+p.side}>{p.sessionTitle} · {p.exerciseName}{p.side==='total'?'':' · '+(p.side==='left'?'esquerdo':'direito')}: {q.performedSlots}/{q.plannedSlots} séries; {q.totalAmount===null?'total incompleto':q.totalAmount+(p.mode==='reps'?' reps':' s')}.</li>))}</ul></details>
 </section>)}
 </details>;
}
