'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {useDraftNavigation} from '../lib/use-draft-navigation';
import {createRetentionPort,categories,anchors,validProposalBody,type Category,type Anchor,type RetentionProposals,type RetentionCommand,type ProposalBody} from '../lib/privacy-retention-proposals';
export default function RetentionProposalWorkspace({org,userId,onBusy}:{org:string;userId:string;onBusy:(b:boolean)=>void}){
 const port=useMemo(()=>db?createRetentionPort(db,userId,org):null,[userId,org]);
 const [data,setData]=useState<RetentionProposals|null>(null),[status,setStatus]=useState<'loading'|'ready'|'denied'>('loading'),[attempt,setAttempt]=useState(0);
 const [category,setCategory]=useState<Category>('identity'),[mode,setMode]=useState<ProposalBody['mode']>('manual-review'),[days,setDays]=useState(''),[anchor,setAnchor]=useState<Anchor>('record-created'),[reference,setReference]=useState(''),[observed,setObserved]=useState<number|null>(null),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[notice,setNotice]=useState('');
 const pending=useRef<RetentionCommand|null>(null),writing=useRef(false),read=useRef<AbortController|null>(null),write=useRef<AbortController|null>(null),epoch=useRef(0),notify=useRef(onBusy);notify.current=onBusy;
 const guard=useRef({dirty:false,pending:false});guard.current={dirty,pending:busy||uncertain};useDraftNavigation(()=>guard.current,()=>setNotice('Resolve primeiro o pedido pendente.'));
 useEffect(()=>{notify.current(dirty||busy||uncertain);},[dirty,busy,uncertain]);
 useEffect(()=>()=>{read.current?.abort();write.current?.abort();epoch.current++;notify.current(false);},[]);
 const clearDraft=useCallback(()=>{setMode('manual-review');setDays('');setAnchor('record-created');setReference('');setObserved(null);setDirty(false);},[]);
 const refresh=useCallback(()=>{read.current?.abort();setData(null);setStatus('loading');setAttempt(x=>x+1);},[]);
 useEffect(()=>{
  if(!db)return;const sub=db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||session?.user.id&&session.user.id!==userId){epoch.current++;write.current?.abort();pending.current=null;writing.current=false;setBusy(false);setUncertain(false);clearDraft();}refresh();});
  const focus=()=>refresh(),visible=()=>{if(document.visibilityState==='visible')refresh();},restore=(e:PageTransitionEvent)=>{if(e.persisted)refresh();};
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',restore);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',restore);};
 },[refresh,clearDraft,userId]);
 useEffect(()=>{
  const ctl=new AbortController();read.current=ctl;const signal=ctl.signal;setData(null);setStatus('loading');
  void(async()=>{try{const sdk=db;if(!sdk||!port)throw Error();const a=await nutritionRequest(signal,()=>sdk.auth.getUser());if(a.error||a.data.user?.id!==userId)throw Error();
   const v=await port.read(signal),b=await nutritionRequest(signal,()=>sdk.auth.getUser());if(b.error||b.data.user?.id!==userId)throw Error();
   if(!signal.aborted){setData(v);setStatus('ready');}
  }catch{if(!signal.aborted)setStatus('denied');}})();
  return()=>ctl.abort();
 },[port,userId,attempt]);
 const current=data?.items.find(i=>i.category===category),blocked=busy||uncertain||status!=='ready';
 const body:ProposalBody=mode==='manual-review'?{mode,days:null,anchor:null,reference}:{mode,days:Number(days),anchor,reference};
 const stale=observed!==null&&observed!==(current?.revision??0);
 function edit(){setObserved(v=>v??current?.revision??0);setDirty(true);}
 function select(cat:Category){if(writing.current||pending.current)return;if(guard.current.dirty&&!window.confirm('Descartar alterações não guardadas?'))return;clearDraft();setCategory(cat);}
 async function transmit(c:RetentionCommand){
  if(!port||writing.current)return;writing.current=true;pending.current=c;guard.current.pending=true;setBusy(true);notify.current(true);setNotice('');
  const ctl=new AbortController();write.current=ctl;const generation=epoch.current;
  try{const sdk=db;if(!sdk)throw Error();const a=await nutritionRequest(ctl.signal,()=>sdk.auth.getUser());if(a.error||a.data.user?.id!==userId)throw Error();
   await port.save(c,ctl.signal);if(ctl.signal.aborted||generation!==epoch.current)return;
   pending.current=null;setUncertain(false);clearDraft();setNotice('Proposta registada. Nenhuma regra foi ativada.');refresh();
  }catch{if(generation===epoch.current){setUncertain(true);setNotice('Resultado por confirmar. Consulta a revisão antes de repetir o mesmo pedido.');refresh();}}
  finally{if(generation===epoch.current){writing.current=false;setBusy(false);}}
 }
 return <section className="panel aura-business" aria-label="Propostas de conservação"><h2>Propostas de conservação por categoria</h2><p>Registo de trabalho do responsável. Nenhuma proposta é uma política ativa, uma aprovação jurídica ou um prazo de eliminação automático. Não existem prazos pré-preenchidos.</p><button type="button" className="outline" disabled={busy} onClick={refresh}>Atualizar propostas</button><p role="status">{notice}</p>
 {uncertain&&<div role="alert"><p>Pedido por confirmar. Não inicies uma operação diferente.</p><button disabled={busy} onClick={()=>{if(pending.current&&window.confirm('Repetir exclusivamente o mesmo pedido?'))void transmit(pending.current);}}>Repetir pedido exato</button>{status==='ready'&&<button type="button" className="outline" disabled={busy} onClick={()=>{if(window.confirm('Abandonar sem assumir que falhou?')){pending.current=null;setUncertain(false);clearDraft();}}}>Abandonar após consulta</button>}</div>}
 {status==='loading'?<p role="status">A verificar propostas…</p>:status==='denied'?<p role="alert">Propostas indisponíveis. Confirma a autenticação multifator recente e as permissões.</p>:data&&<>
 <h3>Categorias a analisar</h3><dl className="aura-lifecycle-counts">{Object.entries(categories).map(([k,label])=>{const p=data.items.find(i=>i.category===k);return <div key={k}><dt>{label}{p&&<small> · Revisão {p.revision}</small>}</dt><dd>{p?p.mode==='time-limited'?p.days+' dias (proposta)':'Revisão manual':'Sem proposta'}</dd></div>;})}</dl>
 <form onSubmit={e=>{e.preventDefault();if(!blocked&&!stale&&validProposalBody(body)&&(current?.revision??0)<200&&window.confirm('Guardar uma nova revisão desta proposta, sem ativar retenção ou eliminação?'))void transmit({category,requestId:crypto.randomUUID(),expected:observed??current?.revision??0,body});}}>
 <label>Categoria<select aria-label="Categoria" value={category} disabled={blocked} onChange={e=>select(e.target.value as Category)}>{Object.entries(categories).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 {current&&<p>Última proposta: revisão {current.revision}, {current.mode==='time-limited'?current.days+' dias desde '+anchors[current.anchor]:'revisão manual'}, referência {current.reference}.</p>}
 <label>Tipo de proposta<select aria-label="Tipo de proposta" value={mode} disabled={blocked} onChange={e=>{edit();setMode(e.target.value as ProposalBody['mode']);}}><option value="manual-review">Revisão manual necessária</option><option value="time-limited">Duração proposta</option></select></label>
 {mode==='time-limited'&&<><label>Duração proposta (dias)<input type="number" min="1" max="36500" step="1" required value={days} disabled={blocked} onChange={e=>{edit();setDays(e.target.value);}}/></label><label>Evento inicial proposto<select aria-label="Evento inicial proposto" value={anchor} disabled={blocked} onChange={e=>{edit();setAnchor(e.target.value as Anchor);}}>{Object.entries(anchors).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label></>}
 <label>Referência de revisão (sem dados pessoais)<input required minLength={5} maxLength={80} value={reference} disabled={blocked} onChange={e=>{edit();setReference(e.target.value);}}/></label><p>Usa um identificador opaco do trabalho de revisão. Uma proposta sem duração requer análise posterior; não significa conservação indefinida autorizada.</p>
 {stale&&<p role="alert">A proposta foi alterada. Limpa o formulário e confirma a revisão atual.</p>}
 <button disabled={blocked||stale||!validProposalBody(body)||(current?.revision??0)>=200}>Guardar proposta</button><button type="button" className="outline" disabled={busy||uncertain} onClick={clearDraft}>Limpar formulário</button></form>
 </>}
 </section>;
}
