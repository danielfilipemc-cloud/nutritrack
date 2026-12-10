'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ErasurePreviewPanel} from './DataLifecyclePanels';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {useDraftNavigation} from '../lib/use-draft-navigation';
import {createPrivacyCasesPort,openCase,kinds,statuses,reasons,outcomes,operations,validReference,type PrivacyCases,type CaseCommand,type Kind,type Reason,type Outcome} from '../lib/privacy-cases';
export default function PrivacyCasesWorkspace({userId,org,onBusy}:{userId:string;org:string|null;onBusy?:(b:boolean)=>void}){
 const port=useMemo(()=>db?createPrivacyCasesPort(db,userId,org):null,[userId,org]);
 const [data,setData]=useState<PrivacyCases|null>(null),[status,setStatus]=useState<'loading'|'ready'|'denied'>('loading'),[attempt,setAttempt]=useState(0),[selected,setSelected]=useState<string|null>(null),[cursors,setCursors]=useState<(string|null)[]>([null]);
 const [target,setTarget]=useState(''),[kind,setKind]=useState<Kind>('export'),[reason,setReason]=useState<Reason>('identity'),[outcome,setOutcome]=useState<Outcome>('provided'),[reference,setReference]=useState(''),[draftRevision,setDraftRevision]=useState<number|null>(null),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[notice,setNotice]=useState('');
 const pending=useRef<CaseCommand|null>(null),writing=useRef(false),read=useRef<AbortController|null>(null),write=useRef<AbortController|null>(null),epoch=useRef(0),notify=useRef(onBusy);notify.current=onBusy;
 const guard=useRef({dirty:false,pending:false});guard.current={dirty,pending:busy||uncertain};
 useDraftNavigation(()=>guard.current,()=>setNotice('Resolve primeiro o pedido pendente.'));
 useEffect(()=>{notify.current?.(dirty||busy||uncertain);},[dirty,busy,uncertain]);
 useEffect(()=>()=>{read.current?.abort();write.current?.abort();epoch.current++;notify.current?.(false);},[]);
 const clearDraft=useCallback(()=>{setReference('');setReason('identity');setOutcome('provided');setDraftRevision(null);setDirty(false);},[]);
 const refresh=useCallback(()=>{read.current?.abort();setData(null);setStatus('loading');setAttempt(x=>x+1);},[]);
 useEffect(()=>{
  if(!db)return;const sub=db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||session?.user.id&&session.user.id!==userId){epoch.current++;write.current?.abort();pending.current=null;writing.current=false;setBusy(false);setUncertain(false);clearDraft();setTarget('');setSelected(null);setCursors([null]);}refresh();});
  const focus=()=>refresh(),visible=()=>{if(document.visibilityState==='visible')refresh();},restore=(e:PageTransitionEvent)=>{if(e.persisted)refresh();};
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',restore);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',restore);};
 },[refresh,clearDraft,userId]);
 const after=cursors.at(-1)??null;
 useEffect(()=>{
  const ctl=new AbortController();read.current=ctl;const signal=ctl.signal;setData(null);setStatus('loading');
  void(async()=>{try{const sdk=db;if(!sdk||!port)throw Error();const a=await nutritionRequest(signal,()=>sdk.auth.getUser());if(a.error||a.data.user?.id!==userId)throw Error();
   const v=await port.read(after,selected,signal),b=await nutritionRequest(signal,()=>sdk.auth.getUser());if(b.error||b.data.user?.id!==userId)throw Error();
   if(!signal.aborted){setData(v);setStatus('ready');}
  }catch{if(!signal.aborted)setStatus('denied');}})();
  return()=>ctl.abort();
 },[port,userId,after,selected,attempt]);
 function permit(){if(writing.current||pending.current){setNotice('Resolve primeiro o pedido pendente.');return false;}return !guard.current.dirty||window.confirm('Descartar alterações não guardadas?');}
 async function transmit(c:CaseCommand){
  if(!port||writing.current)return;writing.current=true;pending.current=c;guard.current.pending=true;setBusy(true);notify.current?.(true);setNotice('');
  const ctl=new AbortController();write.current=ctl;const generation=epoch.current;
  try{const sdk=db;if(!sdk)throw Error();const a=await nutritionRequest(ctl.signal,()=>sdk.auth.getUser());if(a.error||a.data.user?.id!==userId)throw Error();
   await port.action(c,ctl.signal);if(ctl.signal.aborted||generation!==epoch.current)return;
   pending.current=null;setUncertain(false);clearDraft();setSelected(c.id);setNotice('Operação confirmada.');refresh();
  }catch{if(generation===epoch.current){setUncertain(true);setNotice('Resultado por confirmar. Consulta os registos antes de repetir o mesmo pedido.');refresh();}}
  finally{if(generation===epoch.current){writing.current=false;setBusy(false);}}
 }
 const item=data?.selected,blocked=busy||uncertain||status!=='ready';
 function act(op:CaseCommand['op'],body:unknown,message:string){if(blocked||!item||!openCase(item))return;if(draftRevision!==null&&draftRevision!==item.revision){setNotice('O pedido foi alterado. Limpa o formulário e confirma o estado atual antes de responder.');return;}if(!window.confirm(message))return;void transmit({organizationId:item.organizationId,id:item.id,requestId:crypto.randomUUID(),expected:item.revision,op,body});}
 function browse(id:string|null){if(permit()){clearDraft();setSelected(id);refresh();}}
 return <section className="panel aura-business" aria-label="Pedidos assistidos de privacidade"><h2>Pedidos assistidos de privacidade</h2><p>{org?'Acesso exclusivo ao proprietário. Regista o tratamento efetuado pelo responsável, sem executar eliminação ou enviar dados.':'Solicita acesso ou eliminação de dados ao estabelecimento, incluindo acompanhamentos anteriores identificáveis. Não é uma eliminação automática da conta.'}</p>
 <button className="outline" type="button" disabled={busy} onClick={refresh}>Atualizar pedidos</button><p role="status">{notice}</p>
 {uncertain&&<div role="alert"><p>Pedido por confirmar. Não inicies uma operação diferente.</p><button disabled={busy} onClick={()=>{if(pending.current&&window.confirm('Repetir exclusivamente o mesmo pedido?'))void transmit(pending.current);}}>Repetir pedido exato</button>{status==='ready'&&<button type="button" className="outline" disabled={busy} onClick={()=>{if(window.confirm('Abandonar sem assumir que falhou?')){pending.current=null;setUncertain(false);clearDraft();}}}>Abandonar após consulta</button>}</div>}
 {status==='loading'?<p role="status">A verificar pedidos…</p>:status==='denied'?<p role="alert">Pedidos indisponíveis. Confirma a autenticação multifator recente e as permissões. Para exercer os teus direitos, utiliza também o contacto do responsável pelo tratamento.</p>:data&&<>
 {!org&&<form onSubmit={e=>{e.preventDefault();if(!blocked&&data.organizations.some(x=>x.id===target)&&window.confirm('Registar este pedido para análise pelo estabelecimento selecionado? Não elimina nem transfere dados automaticamente.'))void transmit({organizationId:target,id:crypto.randomUUID(),requestId:crypto.randomUUID(),expected:0,op:'create',body:{kind}});}}><label>Estabelecimento do pedido<select aria-label="Estabelecimento do pedido" value={target} disabled={blocked} onChange={e=>setTarget(e.target.value)}><option value="">Escolher</option>{data.organizations.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label><label>Tipo de pedido<select aria-label="Tipo de pedido" value={kind} disabled={blocked} onChange={e=>setKind(e.target.value as Kind)}>{Object.entries(kinds).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><button disabled={blocked||!target}>Registar pedido</button><p>Se o estabelecimento não estiver disponível ou já existir um pedido aberto, contacta o responsável diretamente.</p></form>}
 <h3>Pedidos registados</h3>{!data.items.length?<p>Sem pedidos nesta página.</p>:data.items.map(p=><article className="aura-business-row" key={p.id}><div><strong>{kinds[p.kind]} · {statuses[p.status]}</strong><p>{p.createdAt.slice(0,10)}{!org?' · '+data.organizations.find(o=>o.id===p.organizationId)?.name:''}</p><small>Referência do pedido: {p.id}</small></div><button className="outline" type="button" disabled={blocked} onClick={()=>browse(p.id)}>Consultar pedido {p.id.slice(-6)}</button></article>)}
 <div className="aura-quick-actions"><button type="button" className="outline" disabled={blocked||cursors.length===1} onClick={()=>{if(permit()){clearDraft();setSelected(null);setCursors(x=>x.slice(0,-1));refresh();}}}>Anterior</button><button type="button" className="outline" disabled={blocked||!data.nextCursor} onClick={()=>{if(permit()&&data.nextCursor){clearDraft();setSelected(null);setCursors(x=>[...x,data.nextCursor]);refresh();}}}>Seguinte</button></div>
 {item&&<article className="aura-business-row"><div><h3>{kinds[item.kind]} — {statuses[item.status]}</h3><p>Pedido: {item.id}</p>{org&&<p>Identificador da conta: {item.subjectId}</p>}{item.blockReason&&<p>Impedimento: {reasons[item.blockReason]}</p>}{item.outcome&&<p>Resultado declarado: {outcomes[item.outcome]}</p>}{item.reference&&<p>Referência interna: {item.reference}</p>}
 {process.env.NEXT_PUBLIC_AURA_DATA_LIFECYCLE==='1'&&org&&item.kind==='erasure'&&item.status==='in_review'&&<ErasurePreviewPanel key={userId+':'+org+':'+item.id+':'+item.revision} user={userId} org={org} caseId={item.id} revision={item.revision}/>}
 {item.status==='responded'&&<p>A resposta foi registada manualmente. Este estado não comprova entrega de ficheiros nem eliminação efetiva de dados.</p>}
 {!org&&openCase(item)&&<button type="button" className="outline" disabled={blocked} onClick={()=>act('withdraw',{},'Retirar este pedido? Isto não altera dados nem ações que já tenham sido efetuadas.')}>Retirar pedido</button>}
 {org&&openCase(item)&&<>{(item.status==='requested'||item.status==='blocked')&&<button disabled={blocked} onClick={()=>act('review',{},'Iniciar análise deste pedido?')}>Iniciar análise</button>}{item.status==='in_review'&&<>
 <form onSubmit={e=>{e.preventDefault();act('block',{reason},'Registar impedimento? O pedido permanece em aberto.');}}><label>Motivo do impedimento<select value={reason} disabled={blocked} onChange={e=>{setReason(e.target.value as Reason);setDraftRevision(v=>v??item.revision);setDirty(true);}}>{Object.entries(reasons).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><button disabled={blocked||item.revision>=199}>Registar impedimento</button></form>
 <form onSubmit={e=>{e.preventDefault();act('respond',{outcome,reference},'Confirmas que o responsável já respondeu ao titular e que existe evidência externa verificável? O AURA apenas regista esta declaração, não executa a resposta.');}}><label>Resultado declarado<select value={outcome} disabled={blocked} onChange={e=>{setOutcome(e.target.value as Outcome);setDraftRevision(v=>v??item.revision);setDirty(true);}}>{Object.entries(outcomes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>Referência externa (sem dados pessoais)<input required minLength={5} maxLength={80} value={reference} disabled={blocked} onChange={e=>{setReference(e.target.value);setDraftRevision(v=>v??item.revision);setDirty(true);}}/></label><p>Usa um identificador opaco de evidência, não um nome, email, documento ou texto clínico. A evidência fica fora deste painel.</p><button disabled={blocked||!validReference(reference)}>Registar resposta</button><button type="button" className="outline" disabled={busy||uncertain} onClick={clearDraft}>Limpar formulário</button></form></>}</>}
 <h4>Histórico de operações</h4>{data.events.map(e=><p key={e.revision}>{e.recordedAt.slice(0,10)} · {operations[e.operation]}</p>)}</div></article>}
 </>}
 </section>;
}
