'use client';
import {useEffect,useState,useSyncExternalStore} from 'react';
import {db} from '../lib/supabase';
import {diagnosticsEnabled,requestDiagnostics,diagnosticSignals,createRequestDiagnostics,latencyBounds} from '../lib/request-diagnostics';
const empty=createRequestDiagnostics().snapshot();
const serverSnapshot=()=>empty;
export default function LocalDiagnostics(){
 const [enabled,setEnabled]=useState(false),[online,setOnline]=useState(true);
 useEffect(()=>{
  if(!diagnosticsEnabled())return;
  setEnabled(true);const update=()=>setOnline(navigator.onLine);update();
  window.addEventListener('online',update);window.addEventListener('offline',update);
  // A diagnostic window belongs to the current tab and auth lifecycle, not an account history.
  const sub=db?.auth.onAuthStateChange(event=>{if(event!=='TOKEN_REFRESHED')requestDiagnostics.reset();});
  const restore=(event:PageTransitionEvent)=>{if(event.persisted){requestDiagnostics.reset();update();}};
  window.addEventListener('pageshow',restore);
  return()=>{sub?.data.subscription.unsubscribe();window.removeEventListener('online',update);window.removeEventListener('offline',update);window.removeEventListener('pageshow',restore);requestDiagnostics.reset();};
 },[]);
 const s=useSyncExternalStore(requestDiagnostics.subscribe,requestDiagnostics.snapshot,serverSnapshot),signals=diagnosticSignals(s);
 if(!enabled)return null;
 return <aside aria-label="Diagnóstico local" className="aura-local-diagnostics"><details><summary>Diagnóstico local · {s.total} operações</summary>
 <p>Agregados desta aba, sem envio ou armazenamento persistente. Abrange apenas operações que utilizam o controlador de pedidos com prazo.</p>
 <p role="status">{online?'O navegador indica ligação; não confirma acesso ao servidor.':'O navegador indica falta de ligação. Uma gravação interrompida pode ter sido concluída no servidor.'}</p>
 <dl><div><dt>Resolvidas sem erro do fornecedor</dt><dd>{s.outcomes.resolved}</dd></div><div><dt>Erros devolvidos pelo fornecedor</dt><dd>{s.outcomes['provider-error']}</dd></div><div><dt>Pedidos rejeitados</dt><dd>{s.outcomes.rejected}</dd></div><div><dt>Prazo excedido</dt><dd>{s.outcomes.deadline}</dd></div><div><dt>Cancelamentos locais</dt><dd>{s.outcomes.cancelled}</dd></div></dl>
 <h3>Distribuição de latência (ms)</h3><dl>{s.buckets.map((n,i)=><div key={i}><dt>{i===0?'Até '+latencyBounds[0]:i===latencyBounds.length?'Mais de '+latencyBounds.at(-1):latencyBounds[i-1]+'–'+latencyBounds[i]}</dt><dd>{n}</dd></div>)}</dl>
 {s.saturated&&<p role="status">Limite de contagem atingido. Reinicia a medição.</p>}
 {signals.review&&<p role="status">Sinal local para investigar falhas. Não representa disponibilidade do serviço.</p>}
 <p>Uma resposta resolvida não comprova gravação válida. Não repetir automaticamente operações de escrita; consulta o recibo ou estado original.</p>
 <button type="button" className="outline" onClick={()=>requestDiagnostics.reset()}>Reiniciar medição</button>
 </details></aside>;
}
