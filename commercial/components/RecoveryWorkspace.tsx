'use client';
import {useEffect,useRef,useState} from 'react';
import {createRecoverySession,type RecoveryTransport} from '../lib/recovery-session';
import {emptyRecoveryDraft,editRecoveryDay,type RecoveryDraft} from '../lib/recovery-editor';
import {recoveryTrainingContext,type RecoveryDay} from '../lib/recovery-contract';
import {parseTrainingRead} from '../lib/training-read';
import type {TrainingScope} from '../lib/training-contract';
import RecoveryCheckIn from './RecoveryCheckIn';
import RecoveryHistory,{type RecoveryHistoryProjection} from './RecoveryHistory';
import {useDraftNavigation} from '../lib/use-draft-navigation';
type Guard={dirty:boolean;pending:boolean};
type Props={identityKey:string;scope:TrainingScope;today:string;transport:RecoveryTransport;training?:{planId:string;read:(signal:AbortSignal)=>Promise<unknown>};onGuardChange?:(state:Guard)=>void};
/** Candidate personal host. Trusted host independently authorizes Recovery and Training
 * for the same subject, keeps transport stable and respects pending-write guards. */
export default function RecoveryWorkspace(p:Props){
 return <ScopedRecovery key={JSON.stringify([p.identityKey,p.scope.organizationId,p.scope.clientId,p.today])} {...p}/>;
}
function ScopedRecovery(p:Props){
 const ref=useRef<ReturnType<typeof createRecoverySession>|null>(null),contextAbort=useRef<AbortController|null>(null);
 const [day,setDay]=useState(p.today),[chosen,setChosen]=useState(p.today),[days,setDays]=useState<7|28>(7);
 const [draft,setDraft]=useState<RecoveryDraft>(emptyRecoveryDraft(p.today)),[saved,setSaved]=useState<RecoveryDay|null>(null),[revision,setRevision]=useState<number|null>(null);
 const [history,setHistory]=useState<RecoveryHistoryProjection|null>(null),[context,setContext]=useState<ReturnType<typeof recoveryTrainingContext>['training']|undefined>(undefined);
 const [busy,setBusy]=useState(true),[dirty,setDirty]=useState(false),[uncertain,setUncertain]=useState(false),[message,setMessage]=useState('');
 const guard=useRef<Guard>({dirty:false,pending:true}),lock=useRef(true),notify=useRef(p.onGuardChange);notify.current=p.onGuardChange;
 function sync(next:Guard){guard.current=next;notify.current?.(next);setDirty(next.dirty);}
 useDraftNavigation(()=>guard.current,()=>setMessage('Resolve primeiro a gravação pendente.'));
 function replaceDay(r:{day:string;revision:number;body:RecoveryDay|null}){setDay(r.day);setChosen(r.day);setRevision(r.revision);setSaved(r.body);setDraft(r.body?editRecoveryDay(r.body):emptyRecoveryDraft(r.day));sync({dirty:false,pending:true});}
 useEffect(()=>{
  const s=createRecoverySession(p.transport,{scope:p.scope,today:()=>p.today});ref.current=s;let live=true;
  lock.current=true;setBusy(true);setRevision(null);setSaved(null);setHistory(null);setContext(undefined);setUncertain(false);setDraft(emptyRecoveryDraft(p.today));sync({dirty:false,pending:true});
  void (async()=>{try{const r=await s.readDay(p.today),h=await s.readWindow(p.today,7);if(live){replaceDay(r);setHistory(h);}}catch{if(live)setMessage('Não foi possível consultar os dados pessoais.');}})().finally(()=>{if(live){lock.current=false;setBusy(false);sync({dirty:false,pending:false});}});
  return()=>{live=false;contextAbort.current?.abort();s.dispose();if(ref.current===s)ref.current=null;notify.current?.({dirty:false,pending:false});};
 },[p.transport,p.scope.organizationId,p.scope.clientId,p.today]);
 function begin(){if(lock.current||!ref.current)return null;lock.current=true;setBusy(true);setMessage('');setContext(undefined);sync({...guard.current,pending:true});return ref.current;}
 function finish(s:NonNullable<typeof ref.current>){if(ref.current!==s)return;lock.current=false;setBusy(false);setUncertain(s.state.uncertain);sync({...guard.current,pending:s.state.uncertain});}
 async function refresh(next=day,period=days){
  if(uncertain||dirty&&!window.confirm('Descartar as alterações não guardadas?'))return;
  const s=begin();if(!s)return;setRevision(null);setSaved(null);setHistory(null);setDays(period);
  try{const r=await s.readDay(next),h=await s.readWindow(next,period);if(ref.current!==s)return;replaceDay(r);setHistory(h);}
  catch(e){if(ref.current===s){setMessage(e instanceof Error?e.message:'Registo indisponível.');setDraft(emptyRecoveryDraft(next));setDay(next);setChosen(next);sync({dirty:false,pending:true});}}
  finally{finish(s);}
 }
 async function mutate(body:RecoveryDay|null,retry=false){
  if(!retry&&(uncertain||revision===null||!window.confirm(body?'Guardar este registo pessoal?':'Remover os valores deste dia do histórico atual?')))return;
  const s=begin();if(!s)return;setHistory(null);let confirmed=false;
  try{
   const receipt=retry?await s.retryExact():body?await s.save(body,crypto.randomUUID()):await s.remove(crypto.randomUUID());
   if(ref.current!==s)return;confirmed=true;setSaved(null);setRevision(null);setDraft(emptyRecoveryDraft(receipt.day));sync({dirty:false,pending:true});setMessage(receipt.removed?'Remoção confirmada.':'Registo confirmado.');
   const r=await s.readDay(receipt.day),h=await s.readWindow(receipt.day,days);if(ref.current!==s)return;replaceDay(r);setHistory(h);
  }catch(e){if(ref.current===s){setRevision(null);setSaved(null);setMessage(confirmed?'Operação confirmada. Atualiza para consultar os dados.':e instanceof Error?e.message:'Não foi possível confirmar a operação.');}}
  finally{finish(s);}
 }
 async function consultTraining(){
  if(!p.training||!saved||dirty||uncertain||revision===null)return;
  const s=begin();if(!s)return;const controller=new AbortController();contextAbort.current=controller;
  try{const raw=await p.training.read(controller.signal);if(ref.current!==s||controller.signal.aborted)return;
   setContext(recoveryTrainingContext(saved,parseTrainingRead(raw,'student',p.scope,p.training.planId,p.today),p.scope,p.today).training);
  }catch{if(ref.current===s&&!controller.signal.aborted)setMessage('O contexto de treino não está disponível.');}
  finally{if(contextAbort.current===controller)contextAbort.current=null;finish(s);}
 }
 const disabled=busy||uncertain||revision===null;
 return <section className="panel aura-training-workspace" aria-label="Recuperação pessoal"><h2>Recuperação</h2>
 <p>O teu registo pessoal. Não é partilhado automaticamente com o profissional.</p><p role="status">{busy?'A consultar…':message}</p>
 <label>Consultar dia<input type="date" min="2000-01-01" max={p.today} value={chosen} disabled={busy||uncertain} onChange={e=>setChosen(e.target.value)}/></label>
 <button type="button" className="outline" disabled={busy||uncertain||!chosen||chosen>p.today||chosen<'2000-01-01'} onClick={()=>void refresh(chosen)}>Consultar registo</button>
 {uncertain&&<div role="alert"><p>Resultado por confirmar. Não inicies um novo registo. Uma recusa na repetição não prova que o pedido anterior falhou.</p><button disabled={busy} onClick={()=>{if(window.confirm('Repetir exclusivamente o mesmo pedido?'))void mutate(null,true);}}>Repetir pedido exato</button></div>}
 {revision!==null&&<><h3>{saved?'Editar registo':'Novo registo'} · {day}</h3>
 <RecoveryCheckIn key={day} value={draft} scope={p.scope} today={p.today} fixedDay disabled={disabled} onChange={v=>{setDraft(v);setContext(undefined);sync({dirty:true,pending:false});}} onPrepare={v=>void mutate(v)}/>
 {saved&&<button type="button" className="outline" disabled={disabled||dirty} onClick={()=>void mutate(null)}>Remover registo deste dia</button>}</>}
 {revision===null&&!busy&&!uncertain&&<p>Não há registo confirmado para editar. Consulta o dia novamente.</p>}
 {dirty&&<button type="button" className="outline" disabled={busy||uncertain} onClick={()=>void refresh(day)}>Descartar alterações e consultar</button>}
 {saved&&p.training&&!dirty&&revision!==null&&<section aria-label="Contexto pessoal de treino"><h3>Treino neste dia</h3><button type="button" className="outline" disabled={disabled} onClick={()=>void consultTraining()}>Consultar contexto do treino</button>
 {context===null&&<p>Sem registo carregado da publicação ativa neste dia. Isto não significa descanso.</p>}
 {context&&<><p>{context.recordedExecutions} {context.recordedExecutions===1?'sessão registada':'sessões registadas'} · {context.performedSlots} {context.performedSlots===1?'série/lado realizado':'séries/lados realizados'}.</p><p>{context.hasMore?'Histórico de treino limitado. ':''}São observações descritivas, não uma explicação do teu sono ou fadiga.</p></>}</section>}
 <div><button type="button" className="outline" disabled={busy||uncertain||days===7} onClick={()=>void refresh(day,7)}>7 dias</button><button type="button" className="outline" disabled={busy||uncertain||days===28} onClick={()=>void refresh(day,28)}>28 dias</button></div>
 {history&&<RecoveryHistory value={history}/>}
 </section>;
}
