'use client';
import {useState,type FormEvent} from 'react';
import {trainingExercise} from '../lib/training-catalog';
import TrainingExerciseGuide from './TrainingExerciseGuide';
import {changeResultStatus,executionDraftProgress,executionTrainingCommand,type ExecutionEditorDraft,type ExecutionResultDraft} from '../lib/training-editor';
import type {TrainingActiveV1} from '../lib/training-read';
import type {TrainingScope} from '../lib/training-contract';
import type {TrainingWriteV1} from '../lib/training-write';
type Props={active:TrainingActiveV1;scope:TrainingScope;today:string;requestId:string;value:ExecutionEditorDraft;disabled?:boolean;onChange:(v:ExecutionEditorDraft)=>void;onPrepare:(v:Extract<TrainingWriteV1,{operation:'record'}>)=>void};
const sides={total:'',left:' · esquerdo',right:' · direito'};
/** Controlled explicit result entry; the host handles saving and receipts.
 * It never fills performed results from the prescription. */
export default function TrainingExecutionEditor({active,scope,today,requestId,value,disabled=false,onChange,onPrepare}:Props){
 const [error,setError]=useState('');
 const session=active.plan.sessions.find(s=>s.id===value.sessionId);
 const stale=value.publicationRevision!==active.publicationRevision||value.planRevision!==active.plan.revision||!session;
 if(stale||!session)return <p role="alert">O plano mudou ou a sessão deixou de estar disponível. O rascunho não foi substituído; revê a versão atual antes de registar.</p>;
 const patch=(p:Partial<ExecutionEditorDraft>)=>{setError('');onChange({...value,...p});};
 const update=(index:number,row:ExecutionResultDraft)=>patch({results:value.results.map((r,i)=>i===index?row:r)});
 const progress=executionDraftProgress(value);
 function submit(e:FormEvent){e.preventDefault();if(disabled||stale)return;try{const cmd=executionTrainingCommand(value,active,scope,requestId,today);setError('');onPrepare(cmd);}catch(e){setError(e instanceof Error?e.message:'Revê os resultados.');}}
 return <form aria-label="Editor de execução do treino" onSubmit={submit}><fieldset disabled={disabled}><legend>{session.title} · versão {active.plan.revision}</legend>
 <label>Dia do treino<input type="date" required max={today<active.plan.to?today:active.plan.to} min={active.plan.from} value={value.performedOn} onChange={e=>patch({performedOn:e.target.value})}/></label>
 <p role="status">{progress.performed} realizadas · {progress.skipped} não realizadas · {progress.unrecorded} por registar.</p>
 {session.blocks.map(b=><section key={b.id}><h3>{b.title}</h3><p>Descanso planeado após {b.kind==='single'?'série':'ronda'}: {b.restSeconds} s.</p>
 {b.items.map(i=><details key={i.id}><summary>Consultar {trainingExercise(i.exerciseId).name}</summary><TrainingExerciseGuide exerciseId={i.exerciseId}/></details>)}
 {value.results.map((row,index)=>{const i=b.items.find(x=>x.id===row.itemId);if(!i)return null;const e=trainingExercise(i.exerciseId),unit=i.mode==='reps'?'repetições':'segundos';return <fieldset key={row.itemId+':'+row.round+':'+row.side}><legend>{e.name} · {b.kind==='single'?'Série':'Ronda'} {row.round}{sides[row.side]}</legend>
 <p>Planeado: {i.target.min===i.target.max?i.target.min:i.target.min+'–'+i.target.max} {unit}{i.loadKg===null?'':' · carga externa '+i.loadKg+' kg'}{i.rir===null?'':' · RIR '+i.rir}.</p>
 <label>Estado<select value={row.status} onChange={ev=>{const status=ev.target.value as ExecutionResultDraft['status'];if(status!=='performed'&&[row.amount,row.loadKg,row.rir].some(Boolean)&&!window.confirm('Limpar os valores desta série?'))return;update(index,changeResultStatus(row,status));}}><option value="not-recorded">Por registar</option><option value="performed">Realizada</option><option value="skipped">Não realizada</option></select></label>
 {row.status==='performed'&&<><label>Realizado ({unit})<input required inputMode="numeric" value={row.amount} onChange={ev=>update(index,{...row,amount:ev.target.value})}/></label>{e.load==='external-total-kg'&&<label>Carga externa total (kg), opcional<input inputMode="decimal" value={row.loadKg} onChange={ev=>update(index,{...row,loadKg:ev.target.value})}/></label>}{i.mode==='reps'&&<label>RIR estimado, opcional<input inputMode="numeric" value={row.rir} onChange={ev=>update(index,{...row,rir:ev.target.value})}/></label>}</>}
 </fieldset>;})}</section>)}
 <label>Resultado da sessão<select value={value.outcome} onChange={e=>patch({outcome:e.target.value as ExecutionEditorDraft['outcome']})}><option value="partial">Parcial</option><option value="completed">Concluída</option></select></label>
 <label>Nota para o profissional (opcional)<textarea maxLength={500} value={value.note} onChange={e=>patch({note:e.target.value})}/></label>
 <p>Concluída significa todas as séries registadas como realizadas, não que os objetivos foram atingidos. Vazio significa desconhecido; zero kg indica ausência de carga externa.</p>
 {error&&<p role="alert">{error}</p>}<button>Validar registo</button><p>Nenhuma série é guardada automaticamente.</p></fieldset></form>;
}
