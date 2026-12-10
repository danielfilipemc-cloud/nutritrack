'use client';
import {useEffect,useRef,useState} from 'react';
import {createTrainingSession,type TrainingTransport,type TrainingAudience} from '../lib/training-session';
import {editTrainingPlan,newPlanDraft,newTrainingExecution,type PlanDraft,type ExecutionEditorDraft} from '../lib/training-editor';
import type {TrainingReadV1} from '../lib/training-read';
import type {TrainingScope} from '../lib/training-contract';
import type {TrainingWriteV1} from '../lib/training-write';
import {trainingObservations} from '../lib/training-observations';
import TrainingWeeklySummary from './TrainingWeeklySummary';
import {trainingExercise} from '../lib/training-catalog';
import ExerciseLibrary from './ExerciseLibrary';
import TrainingPlanEditor from './TrainingPlanEditor';
import TrainingExecutionEditor from './TrainingExecutionEditor';
import {useDraftNavigation} from '../lib/use-draft-navigation';
type Props={identityKey:string;scope:TrainingScope;planId:string;audience:TrainingAudience;today:string;transport:TrainingTransport;recipient?:{id:string;label:string};onGuardChange?:(state:{dirty:boolean;pending:boolean})=>void};
/** Candidate host, not mounted in a real user route. The enclosing authorized
 * host must key by identity and scope, and respect guard changes before switches.
 * Recipient is independently resolved by the host, never typed as a UUID. */
export default function TrainingWorkspace(p:Props){
 return <ScopedTrainingWorkspace key={JSON.stringify([p.identityKey,p.scope.organizationId,p.scope.clientId,p.planId,p.audience,p.today])} {...p}/>;
}
function ScopedTrainingWorkspace(p:Props){
 const session=useRef<ReturnType<typeof createTrainingSession>|null>(null),[model,setModel]=useState<TrainingReadV1|null>(null),[plan,setPlan]=useState<PlanDraft|null>(null),[execution,setExecution]=useState<ExecutionEditorDraft|null>(null);
 const [base,setBase]=useState(0),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[message,setMessage]=useState(''),[feedback,setFeedback]=useState<Record<string,string>>({}),[requestId,setRequestId]=useState('');
 const current=useRef({dirty:false,pending:false}),notify=useRef(p.onGuardChange);notify.current=p.onGuardChange;
 const draftRef=useRef(false),pending=useRef(false);current.current={dirty,pending:busy||uncertain};
 function guard(next:{dirty:boolean;pending:boolean}){current.current=next;notify.current?.(next);}
 useDraftNavigation(()=>current.current,()=>setMessage('Resolve primeiro a gravação pendente.'));
 useEffect(()=>{
  const s=createTrainingSession(p.transport,{scope:p.scope,planId:p.planId,audience:p.audience,today:()=>p.today});session.current=s;
  let live=true;setModel(null);setBusy(true);pending.current=true;guard({dirty:draftRef.current,pending:true});
  void s.read().then(m=>{if(!live)return;setModel(m);if(m.audience==='professional'){setPlan(m.draft?editTrainingPlan(m.draft):newPlanDraft(p.today));setBase(m.stateRevision);}}).catch(()=>{if(live)setMessage('Treino indisponível neste contexto.');}).finally(()=>{if(live){pending.current=false;setBusy(false);guard({dirty:false,pending:false});}});
  return()=>{live=false;s.dispose();if(session.current===s)session.current=null;notify.current?.({dirty:false,pending:false});};
 // The host supplies a stable transport and remounts on identity changes.
 },[p.transport,p.scope.organizationId,p.scope.clientId,p.planId,p.audience,p.today]);
 function markDirty(){draftRef.current=true;setDirty(true);guard({dirty:true,pending:pending.current||uncertain});}
 function reset(m:TrainingReadV1){draftRef.current=false;setDirty(false);setExecution(null);setRequestId('');setFeedback({});if(m.audience==='professional'){setPlan(m.draft?editTrainingPlan(m.draft):newPlanDraft(p.today));setBase(m.stateRevision);}}
 async function run(command?:TrainingWriteV1,retry=false){
  const s=session.current;if(!s||pending.current)return;
  pending.current=true;setBusy(true);guard({dirty:draftRef.current,pending:true});setMessage('');
  let confirmed=false;
  try{
   if(command||retry){if(retry)await s.retryExact();else await s.submit(command);confirmed=true;if(session.current!==s)return;draftRef.current=false;setDirty(false);setExecution(null);setRequestId('');setFeedback({});setPlan(null);setMessage('Operação confirmada.');}
   const m=await s.read();if(session.current!==s)return;setModel(m);if(!draftRef.current)reset(m);
  }catch(e){if(session.current!==s)return;setModel(s.projection);if(confirmed)setMessage('Operação confirmada; atualiza para consultar os dados.');else setMessage(e instanceof Error?e.message:'Treino indisponível.');}
  finally{if(session.current===s){pending.current=false;setBusy(false);setUncertain(s.state.uncertain);guard({dirty:draftRef.current,pending:s.state.uncertain});}}
 }
 function send(command:TrainingWriteV1,label:string){if(!busy&&!uncertain&&window.confirm(label))void run(command);}
 function discard(){if(!model||busy||uncertain||dirty&&!window.confirm('Descartar alterações não guardadas?'))return;reset(model);guard({dirty:false,pending:false});}
 const feedbackDirty=Object.keys(feedback).length>0;
 const disabled=busy||uncertain,professional=model?.audience==='professional'?model:null,stale=!!professional&&base!==professional.stateRevision;
 const observations=model?trainingObservations(model,p.scope,p.today):[];
 return <section className="panel aura-training-workspace" aria-label="Treino nativo"><h2>Treino</h2><p role="status">{busy?'A confirmar informação…':message}</p>
 <button type="button" className="outline" disabled={busy} onClick={()=>void run()}>Atualizar treino</button>
 {uncertain&&<div role="alert"><p>Resultado por confirmar. Não inicies outra gravação.</p><button disabled={busy} onClick={()=>{if(window.confirm('Repetir exclusivamente o mesmo pedido?'))void run(undefined,true);}}>Repetir pedido exato</button></div>}
 {!model&&!busy&&<p>Não há dados autorizados disponíveis.</p>}
 {professional&&<><h3>Plano do profissional</h3><p>{professional.active?'Publicado · versão '+professional.active.plan.revision:'Sem publicação ativa'}</p>
 {professional.canWrite&&plan&&<>{stale&&<p role="alert">O plano mudou. Conserva as alterações até as reveres; descarta apenas para carregar a versão atual.</p>}
 <TrainingPlanEditor value={plan} scope={p.scope} planId={p.planId} revision={(professional.draft?.revision??0)+1} disabled={disabled||stale||feedbackDirty} onChange={v=>{setPlan(v);markDirty();}} onPrepare={body=>send({requestId:crypto.randomUUID(),planId:p.planId,operation:'save-draft',expected:base,body},'Guardar apenas o rascunho, sem publicar?')}/>
 {professional.draft&&p.recipient&&<button disabled={disabled||dirty||stale} onClick={()=>send({requestId:crypto.randomUUID(),planId:p.planId,operation:'publish',expected:professional.stateRevision,body:{recipientUserId:p.recipient!.id}},'Disponibilizar a versão guardada a '+p.recipient!.label+'?')}>Publicar para {p.recipient.label}</button>}
 {professional.active&&<button disabled={disabled||dirty||stale} onClick={()=>send({requestId:crypto.randomUUID(),planId:p.planId,operation:'withdraw',expected:professional.stateRevision,body:null},'Retirar a publicação sem apagar o histórico?')}>Retirar publicação</button>}</>}
 </>}
 {model?.audience==='student'&&<><h3>O meu treino</h3>{model.active?<><p>{model.active.plan.title} · versão {model.active.plan.revision}</p>{process.env.NEXT_PUBLIC_AURA_EXERCISE_LIBRARY==='1'&&!execution&&<details><summary>Biblioteca dos exercícios do plano</summary><ExerciseLibrary exerciseIds={[...new Set(model.active.plan.sessions.flatMap(s=>s.blocks.flatMap(b=>b.items.map(i=>i.exerciseId))))]}/></details>}{model.active.plan.sessions.map(s=><button type="button" key={s.id} disabled={disabled||!!execution} onClick={()=>{setExecution(newTrainingExecution(model.active!,s.id,p.today));setRequestId(crypto.randomUUID());markDirty();}}>Iniciar {s.title}</button>)}
 {execution&&<TrainingExecutionEditor active={model.active} scope={p.scope} today={p.today} requestId={requestId} value={execution} disabled={disabled} onChange={v=>{setExecution(v);markDirty();}} onPrepare={c=>send(c,'Guardar os resultados registados?')}/>}</>:<p>Sem plano disponibilizado.</p>}{execution&&!model.active&&<p role="alert">A publicação foi retirada. O rascunho não foi enviado.</p>}</>}
 {dirty&&model&&<button type="button" className="outline" disabled={disabled} onClick={discard}>Descartar alterações</button>}
 {model&&<><h3>Histórico de execuções</h3><p>{model.hasMore?'Apenas os 50 registos carregados.':'Registos carregados: '+model.executions.length}</p>
 {model.executions.map(h=><article key={h.execution.requestId}><h4>{h.execution.performedOn} · {h.plan.sessions.find(s=>s.id===h.execution.sessionId)?.title}</h4><p>Versão {h.plan.revision} · {h.execution.outcome==='partial'?'Parcial':'Concluída'}</p><p>{h.execution.note}</p><details><summary>Resultados registados</summary><ul>{h.execution.results.map(r=><li key={r.itemId+':'+r.round+':'+r.side}>{trainingExercise(h.plan.sessions.find(s=>s.id===h.execution.sessionId)!.blocks.flatMap(b=>b.items).find(i=>i.id===r.itemId)!.exerciseId).name} · {r.round}{r.side==='total'?'':' · '+(r.side==='left'?'esquerdo':'direito')} · {r.status==='performed'?String(r.amount):r.status==='skipped'?'Não realizada':'Por registar'}{r.loadKg===null?'':' · '+r.loadKg+' kg'}{r.rir===null?'':' · RIR '+r.rir}</li>)}</ul></details>
 {h.review?<p>Feedback: {h.review.feedback??'Revisto sem comentário'}</p>:professional?.canWrite?<><label>Feedback para o aluno<textarea maxLength={500} disabled={disabled||dirty&&!(h.execution.requestId in feedback)} value={feedback[h.execution.requestId]??''} onChange={e=>{setFeedback({[h.execution.requestId]:e.target.value});markDirty();}}/></label><button disabled={disabled||dirty&&!(h.execution.requestId in feedback)} onClick={()=>send({requestId:crypto.randomUUID(),planId:p.planId,operation:'review',expected:null,body:{executionId:h.execution.requestId,feedback:feedback[h.execution.requestId]?.trim()||null}},'Guardar revisão e disponibilizar feedback?')}>Confirmar revisão</button></>:<p>Por rever</p>}</article>)}
 <TrainingWeeklySummary model={model} scope={p.scope} today={p.today}/>
 <details><summary>Evolução dos registos carregados</summary><p>Observações por publicação e exercício. O intervalo é uma referência do plano, não uma nota de desempenho. Não representam ganhos de força nem medem a técnica. O profissional decide qualquer alteração após rever os registos.</p>{observations.map(g=><section key={g.publicationRevision+':'+g.sessionId}><h4>{g.sessionTitle} · publicação {g.publicationRevision}</h4>{g.positions.map(i=><details key={i.itemId+':'+i.side}><summary>{i.exerciseName}{i.side==='total'?'':' · '+(i.side==='left'?'esquerdo':'direito')}</summary><ul>{i.points.map(o=><li key={o.requestId}>{o.date}: {o.performed}/{o.planned} séries · {o.amount===null?'total incompleto':o.amount+(i.mode==='reps'?' reps':' s')} · {o.uniformLoadKg===null?'carga variável ou desconhecida':o.uniformLoadKg+' kg'}<br/>Intervalo planeado: {i.target.min}–{i.target.max} {i.mode==='reps'?'reps':'s'}. Registadas: {o.targetCounts.below} abaixo, {o.targetCounts.within} no intervalo, {o.targetCounts.above} acima; {o.targetCounts.skipped} não realizadas, {o.targetCounts.unrecorded} por registar.{o.rirRange&&<> RIR estimado: {o.rirRange.min}–{o.rirRange.max}.</>}</li>)}</ul></details>)}</section>)}</details></>}
 </section>;
}
