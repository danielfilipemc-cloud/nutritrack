'use client';
import {useEffect,useRef,useState} from 'react';
import {createRecoverySession,type RecoveryTransport} from '../lib/recovery-session';
import type {RecoveryCommand} from '../lib/recovery-contract';
import type {TrainingScope} from '../lib/training-contract';
import RecoveryDailyEditor,{recoveryDraft} from './RecoveryDailyEditor';
import {useDraftNavigation} from '../lib/use-draft-navigation';
type Props={identityKey:string;scope:TrainingScope;studentUserId:string;day:string;today:string;transport:RecoveryTransport;recipient?:{id:string;label:string};onGuardChange?:(state:{dirty:boolean;pending:boolean})=>void};
export default function RecoveryWorkspace(p:Props){
 return <ScopedRecoveryWorkspace key={JSON.stringify([p.identityKey,p.scope.organizationId,p.scope.clientId,p.studentUserId,p.day,p.today,p.recipient?.id])} {...p}/>;
}
function ScopedRecoveryWorkspace(p:Props){
 const session=useRef<ReturnType<typeof createRecoverySession>|null>(null),[draft,setDraft]=useState<ReturnType<typeof recoveryDraft>|null>(null),[revision,setRevision]=useState(0),[requestId,setRequestId]=useState('');
 const [busy,setBusy]=useState(true),[uncertain,setUncertain]=useState(false),[dirty,setDirty]=useState(false),[message,setMessage]=useState(''),[stale,setStale]=useState(false);
 const running=useRef(false),guard=useRef({dirty:false,pending:true}),notify=useRef(p.onGuardChange);notify.current=p.onGuardChange;
 const updateGuard=(v:{dirty:boolean;pending:boolean})=>{guard.current=v;notify.current?.(v);};
 useDraftNavigation(()=>guard.current,()=>setMessage('Confirma primeiro a gravação pendente.'));
 useEffect(()=>{
  let live=true;running.current=true;const s=createRecoverySession(p.transport,{scope:p.scope,studentUserId:p.studentUserId,day:p.day,today:()=>p.today});session.current=s;setBusy(true);setDraft(null);setUncertain(false);setDirty(false);setStale(false);updateGuard({dirty:false,pending:true});
  void s.read().then(e=>{if(live){setDraft(recoveryDraft(e,p.recipient?.id));setRevision(e?.revision??0);setRequestId(crypto.randomUUID());}}).catch(()=>{if(live)setMessage('Não foi possível consultar a recuperação.');}).finally(()=>{if(live){running.current=false;setBusy(false);updateGuard({dirty:false,pending:false});}});
  return()=>{live=false;s.dispose();if(session.current===s)session.current=null;notify.current?.({dirty:false,pending:false});};
 // Host must preserve this instance while writes are unresolved and supply a stable transport.
 },[p.transport,p.scope.organizationId,p.scope.clientId,p.studentUserId,p.day,p.today,p.recipient?.id]);
 async function run(command?:RecoveryCommand,retry=false){
  const s=session.current;if(!s||running.current)return;running.current=true;
  updateGuard({dirty:guard.current.dirty,pending:true});setBusy(true);setMessage('');
  let confirmed=false;
  try{
   if(command||retry){if(retry)await s.retryExact();else await s.submit(command);confirmed=true;if(session.current!==s)return;setDirty(false);setDraft(null);updateGuard({dirty:false,pending:true});setMessage('Registo confirmado.');}
   const e=await s.read();if(session.current!==s)return;
   if(guard.current.dirty&&!confirmed){setStale((e?.revision??0)!==revision);if((e?.revision??0)!==revision)setMessage('O registo mudou; descarta o rascunho apenas se quiseres carregar a nova versão.');}
   else{setDraft(recoveryDraft(e,p.recipient?.id));setRevision(e?.revision??0);setRequestId(crypto.randomUUID());setStale(false);}
  }catch(e){if(session.current!==s)return;setMessage(confirmed?'Registo confirmado; atualiza para consultar.':e instanceof Error?e.message:'Registo indisponível.');}
  finally{if(session.current===s){running.current=false;setBusy(false);setUncertain(s.state.uncertain);updateGuard({dirty:guard.current.dirty,pending:s.state.uncertain});}}
 }
 function discard(){const s=session.current;if(!s?.state.ready||busy||uncertain||!window.confirm('Descartar alterações não guardadas?'))return;const e=s.entry;setDraft(recoveryDraft(e,p.recipient?.id));setRevision(e?.revision??0);setRequestId(crypto.randomUUID());setDirty(false);setStale(false);updateGuard({dirty:false,pending:false});}
 return <section className="panel aura-training-workspace" aria-label="Recuperação"><h2>Recuperação</h2><p role="status">{busy?'A confirmar informação…':message}</p>
 <button type="button" className="outline" disabled={busy} onClick={()=>void run()}>Atualizar recuperação</button>
 {uncertain&&<div role="alert"><p>Resultado por confirmar. O pedido original mantém-se.</p><button disabled={busy} onClick={()=>{if(window.confirm('Repetir exclusivamente o mesmo pedido?'))void run(undefined,true);}}>Repetir pedido de recuperação</button></div>}
 {draft&&session.current?.state.ready&&<RecoveryDailyEditor scope={p.scope} studentUserId={p.studentUserId} day={p.day} today={p.today} revision={revision} requestId={requestId} value={draft} recipient={p.recipient} disabled={busy||uncertain||stale||!session.current?.state.ready} onChange={v=>{setDraft(v);setDirty(true);updateGuard({dirty:true,pending:false});}} onPrepare={c=>{if(window.confirm('Guardar estas respostas e a escolha de partilha?'))void run(c);}}/>}
 {dirty&&!session.current?.state.ready&&<p>O rascunho não foi enviado. Atualiza o contexto antes de o consultar novamente.</p>}
 {dirty&&<button type="button" className="outline" disabled={busy||uncertain||!session.current?.state.ready} onClick={discard}>Descartar alterações de recuperação</button>}
 </section>;
}
