'use client';
import {useEffect,useRef,useState} from 'react';
import {createAssessmentContextSession,type AssessmentContextTransport} from '../lib/assessment-context-session';
import type {AssessmentContextCommand,parseAssessmentContextRead} from '../lib/assessment-context';
import type {TrainingScope} from '../lib/training-contract';
import AssessmentMethodEditor,{assessmentMethodDraft} from './AssessmentMethodEditor';
import {useDraftNavigation} from '../lib/use-draft-navigation';
type Props={identityKey:string;scope:TrainingScope;assessmentId:string;today:string;transport:AssessmentContextTransport;readOnly?:boolean;onGuardChange?:(s:{dirty:boolean;pending:boolean})=>void;onSaved?:()=>void};
export default function AssessmentContextWorkspace(p:Props){
 return <ScopedWorkspace key={JSON.stringify([p.identityKey,p.scope.organizationId,p.scope.clientId,p.assessmentId,p.today])} {...p}/>;
}
function ScopedWorkspace(p:Props){
 const session=useRef<ReturnType<typeof createAssessmentContextSession>|null>(null),running=useRef(false),guard=useRef({dirty:false,pending:true}),notify=useRef(p.onGuardChange);notify.current=p.onGuardChange;
 const [projection,setProjection]=useState<ReturnType<typeof parseAssessmentContextRead>|null>(null),[draft,setDraft]=useState<ReturnType<typeof assessmentMethodDraft>|null>(null),[requestId,setRequestId]=useState('');
 const [busy,setBusy]=useState(true),[dirty,setDirty]=useState(false),[uncertain,setUncertain]=useState(false),[stale,setStale]=useState(false),[message,setMessage]=useState('');
 const baseline=useRef<{parent:number;context:number}|null>(null);
 function updateGuard(v:{dirty:boolean;pending:boolean}){guard.current=v;notify.current?.(v);}
 useDraftNavigation(()=>guard.current,()=>setMessage('Confirma primeiro a gravação pendente.'));
 function load(m:ReturnType<typeof parseAssessmentContextRead>){setProjection(m);setDraft(assessmentMethodDraft(m.context));setRequestId(crypto.randomUUID());baseline.current={parent:m.parent.revision,context:m.context?.revision??0};setDirty(false);setStale(false);}
 useEffect(()=>{
  let live=true;running.current=true;const s=createAssessmentContextSession(p.transport,{scope:p.scope,assessmentId:p.assessmentId,today:()=>p.today});session.current=s;setBusy(true);setProjection(null);setDraft(null);setUncertain(false);updateGuard({dirty:false,pending:true});
  void s.read().then(m=>{if(live)load(m);}).catch(()=>{if(live)setMessage('Não foi possível consultar a avaliação.');}).finally(()=>{if(live){running.current=false;setBusy(false);updateGuard({dirty:false,pending:false});}});
  return()=>{live=false;s.dispose();if(session.current===s)session.current=null;notify.current?.({dirty:false,pending:false});};
 // Host must preserve the instance until pending receipt reconciliation.
 },[p.transport,p.scope.organizationId,p.scope.clientId,p.assessmentId,p.today]);
 async function run(command?:AssessmentContextCommand,retry=false){
  if(p.readOnly&&(command||retry))return;
  const s=session.current;if(!s||running.current)return;running.current=true;setBusy(true);updateGuard({dirty:guard.current.dirty,pending:true});setMessage('');let confirmed=false;
  try{
   if(command||retry){if(retry)await s.retryExact();else await s.submit(command);confirmed=true;if(session.current!==s)return;setDraft(null);setDirty(false);updateGuard({dirty:false,pending:true});setMessage('Contexto confirmado.');p.onSaved?.();}
   const m=await s.read();if(session.current!==s)return;setProjection(m);
   if(!guard.current.dirty)load(m);else{const changed=baseline.current?.parent!==m.parent.revision||baseline.current?.context!==(m.context?.revision??0);setStale(changed);if(changed)setMessage('A avaliação ou o contexto mudou. Revê o rascunho antes de carregar a versão atual.');}
  }catch(e){if(session.current!==s)return;setProjection(s.projection);setMessage(confirmed?'Contexto confirmado; atualiza para consultar.':e instanceof Error?e.message:'Avaliação indisponível.');}
  finally{if(session.current===s){running.current=false;setBusy(false);setUncertain(s.state.uncertain);updateGuard({dirty:guard.current.dirty,pending:s.state.uncertain});}}
 }
 function discard(){const m=session.current?.projection;if(!m||busy||uncertain||!window.confirm('Descartar alterações não guardadas?'))return;load(m);updateGuard({dirty:false,pending:false});}
 return <section className="panel aura-training-workspace" aria-label="Método de avaliação"><h2>Contexto da avaliação</h2><p role="status">{busy?'A confirmar informação…':message}</p>
 <button type="button" className="outline" disabled={busy} onClick={()=>void run()}>Atualizar método</button>
 {uncertain&&<div role="alert"><p>Resultado por confirmar. O pedido original mantém-se.</p><button disabled={busy||p.readOnly} onClick={()=>{if(window.confirm('Repetir exclusivamente o mesmo pedido?'))void run(undefined,true);}}>Repetir pedido de avaliação</button></div>}
 {p.readOnly&&<p>Consulta autorizada; edição não permitida.</p>}{projection&&draft&&<><p>Versão do contexto: {projection.context?.revision??0}. Informação interna, não partilhada automaticamente com o aluno.</p><AssessmentMethodEditor parent={projection.parent} scope={p.scope} today={p.today} expectedRevision={projection.context?.revision??0} requestId={requestId} value={draft} disabled={busy||uncertain||stale||p.readOnly} onChange={v=>{setDraft(v);setDirty(true);updateGuard({dirty:true,pending:false});}} onPrepare={c=>{if(window.confirm('Guardar o contexto interno desta avaliação?'))void run(c);}}/></>}
 {dirty&&!projection&&<p>O rascunho não foi enviado. Atualiza antes de o consultar novamente.</p>}
 {dirty&&<button type="button" className="outline" disabled={busy||uncertain||!projection} onClick={discard}>Descartar alterações do método</button>}
 </section>;
}
