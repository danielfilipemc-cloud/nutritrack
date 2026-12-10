'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {createFinancePort,balance,financeStatus,methods,type FinancePage,type FinanceCommand,type Method,type Entry} from '../lib/finance-ledger';
import {priceCents,euros} from '../lib/business-management';
import {businessToday,addDays} from '../lib/care';
import {useDraftNavigation} from '../lib/use-draft-navigation';
export default function FinanceWorkspace({org,userId,onBusy}:{org:string;userId:string;onBusy:(v:boolean)=>void}){
 const port=useMemo(()=>db?createFinancePort(db,org,userId):null,[org,userId]);
 const [data,setData]=useState<FinancePage|null>(null),[status,setStatus]=useState<'loading'|'ready'|'denied'>('loading'),[attempt,setAttempt]=useState(0),[search,setSearch]=useState(''),[query,setQuery]=useState(''),[client,setClient]=useState<string|null>(null),[agreement,setAgreement]=useState<string|null>(null),[cursors,setCursors]=useState<(string|null)[]>([null]);
 const [due,setDue]=useState(businessToday),[amount,setAmount]=useState(''),[received,setReceived]=useState(businessToday),[method,setMethod]=useState<Method>('transfer'),[correction,setCorrection]=useState<string|null>(null),[why,setWhy]=useState(''),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[notice,setNotice]=useState('');
 const pending=useRef<FinanceCommand|null>(null),writing=useRef(false),read=useRef<AbortController|null>(null),write=useRef<AbortController|null>(null),epoch=useRef(0),notify=useRef(onBusy);notify.current=onBusy;
 const guard=useRef({dirty:false,pending:false});guard.current={dirty,pending:busy||uncertain};
 useDraftNavigation(()=>guard.current,()=>setNotice('Confirma primeiro o pedido pendente.'));
 useEffect(()=>{notify.current(dirty||busy||uncertain);},[dirty,busy,uncertain]);
 useEffect(()=>()=>{read.current?.abort();write.current?.abort();epoch.current++;notify.current(false);},[]);
 const clearDraft=useCallback(()=>{setDue(businessToday());setAmount('');setReceived(businessToday());setMethod('transfer');setCorrection(null);setWhy('');setDirty(false);},[]);
 const refresh=useCallback(()=>{read.current?.abort();setData(null);setStatus('loading');setAttempt(n=>n+1);},[]);
 useEffect(()=>{
  if(!db)return;
  const sub=db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||session?.user.id&&session.user.id!==userId){epoch.current++;write.current?.abort();pending.current=null;writing.current=false;setBusy(false);setUncertain(false);clearDraft();setClient(null);setAgreement(null);setCursors([null]);}refresh();});
  const focus=()=>refresh(),visible=()=>{if(document.visibilityState==='visible')refresh();},restore=(e:PageTransitionEvent)=>{if(e.persisted)refresh();};
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',restore);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',restore);};
 },[refresh,clearDraft,userId]);
 const after=cursors.at(-1)??null;
 useEffect(()=>{
  const ctl=new AbortController();read.current=ctl;const signal=ctl.signal;setData(null);setStatus('loading');
  void(async()=>{try{const sdk=db;if(!sdk||!port)throw Error();const a=await nutritionRequest(signal,()=>sdk.auth.getUser());if(a.error||a.data.user?.id!==userId)throw Error();
   const v=await port.read(query,client,after,agreement,signal),b=await nutritionRequest(signal,()=>sdk.auth.getUser());if(b.error||b.data.user?.id!==userId)throw Error();
   if(!signal.aborted){setData(v);setStatus('ready');}
  }catch{if(!signal.aborted)setStatus('denied');}})();
  return()=>ctl.abort();
 },[port,userId,query,client,after,agreement,attempt]);
 function permit(){if(writing.current||pending.current){setNotice('Confirma primeiro o pedido pendente.');return false;}return !guard.current.dirty||window.confirm('Descartar alterações não guardadas?');}
 function select(c:string|null,a:string|null){if(!permit())return;clearDraft();setClient(c);setAgreement(a);refresh();}
 function browse(next:boolean){if(!permit())return;clearDraft();setClient(null);setAgreement(null);if(next&&data?.business.nextClient)setCursors(old=>[...old,data.business.nextClient]);if(!next)setCursors(old=>old.slice(0,-1));refresh();}
 async function transmit(command:FinanceCommand){
  if(!port||writing.current)return;writing.current=true;pending.current=command;guard.current.pending=true;notify.current(true);setBusy(true);setNotice('');
  const ctl=new AbortController();write.current=ctl;const generation=epoch.current;
  try{const sdk=db;if(!sdk)throw Error();const a=await nutritionRequest(ctl.signal,()=>sdk.auth.getUser());if(a.error||a.data.user?.id!==userId)throw Error();
   await port.action(command,ctl.signal);if(ctl.signal.aborted||generation!==epoch.current)return;
   pending.current=null;setUncertain(false);clearDraft();setNotice('Operação confirmada.');refresh();
  }catch{if(generation===epoch.current){setUncertain(true);setNotice('Resultado por confirmar. Consulta os registos e repete apenas o mesmo pedido.');refresh();}}
  finally{if(generation===epoch.current){writing.current=false;setBusy(false);}}
 }
 const selected=data?.business.agreements.find(a=>a.id===agreement),obligation=data?.obligations.find(o=>o.agreementId===agreement);
 const blocked=busy||uncertain||status!=='ready'||!data?.business.canManage;
 const reversed=new Set(data?.entries.filter(e=>e.kind==='reverse').map(e=>e.reverses));
 function act(op:FinanceCommand['op'],body:unknown,confirmText:string){if(blocked||!selected)return;if(window.confirm(confirmText))void transmit({agreementId:selected.id,requestId:crypto.randomUUID(),expected:obligation?.revision??0,op,body});}
 function submit(e:FormEvent){e.preventDefault();if(!obligation)return;let cents:number;try{cents=priceCents(amount);}catch{setNotice('Valor inválido.');return;}if(cents<=0||cents>balance(obligation)||!received||received>data!.business.day){setNotice('O valor deve ser positivo e não exceder o saldo. Confirma a data.');return;}act('receipt',{amountCents:cents,receivedOn:received,method},'Confirmas que recebeste este valor? Apenas será registado; não é uma cobrança.');}
 function chooseCorrection(e:Entry){if(blocked||!permit())return;clearDraft();setCorrection(e.id);setDirty(true);}
 return <div className="aura-business aura-finance">
 <section className="panel"><span className="eyebrow">AURA FINANCE</span><h1>Recebimentos e valores por receber</h1><p>Registo operacional manual em euros. Não é faturação, contabilidade, extrato bancário ou pagamento automático.</p><button className="outline" type="button" disabled={busy} onClick={refresh}>Atualizar finanças</button><p role="status">{notice}</p>
 {uncertain&&<div role="alert"><p>Pedido por confirmar. Não inicies uma operação diferente.</p><button disabled={busy} onClick={()=>{if(pending.current&&window.confirm('Repetir exclusivamente o mesmo pedido?'))void transmit(pending.current);}}>Repetir pedido exato</button>{status==='ready'&&<button type="button" className="outline" disabled={busy} onClick={()=>{if(window.confirm('Abandonar o pedido sem assumir que falhou?')){pending.current=null;setUncertain(false);clearDraft();}}}>Abandonar após consulta</button>}</div>}
 </section>
 {status==='loading'?<p role="status">A verificar sessão e registos…</p>:status==='denied'?<p role="alert">Finanças indisponíveis. Confirma as permissões e MFA recente.</p>:data&&<>
 {!data.business.canManage&&<p>Consulta administrativa. Só o proprietário pode registar operações.</p>}
 <section className="panel" aria-label="Indicadores financeiros"><h2>Posição dos registos</h2><p>Todos os valores registados no estabelecimento até ao momento. Dia de referência: {data.business.day}.</p><div className="aura-business-grid">{([[euros(data.summary.assessedCents),'Total de valores a receber constituídos'],[euros(data.summary.receivedCents),'Recebimentos líquidos de correções'],[euros(data.summary.outstandingCents),'Saldo por receber'],[euros(data.summary.overdueCents),'Saldo em atraso'],[data.summary.unassessed,'Adesões não canceladas sem valor a receber registado']] as const).map(([v,t])=><div key={t} className="aura-business-stat"><strong>{v}</strong><span>{t}</span></div>)}</div><p>Não é receita contabilística nem uma estimativa de dívida de todos os clientes. Adesões por constituir e valores anulados não integram o saldo. Cancelar uma adesão não anula automaticamente o valor a receber.</p></section>
 <section className="panel" aria-label="Registos por adesão"><h2>Registos por adesão</h2><form onSubmit={e=>{e.preventDefault();if(permit()){clearDraft();setQuery(search.trim());setClient(null);setAgreement(null);setCursors([null]);refresh();}}}><label>Pesquisar cliente<input maxLength={160} value={search} disabled={busy||uncertain} onChange={e=>setSearch(e.target.value)}/></label><button className="outline" disabled={busy||uncertain}>Pesquisar</button></form>
 <label>Cliente<select aria-label="Cliente" value={client??''} disabled={busy||uncertain} onChange={e=>select(e.target.value||null,null)}><option value="">Escolher cliente</option>{data.business.clients.map(c=><option key={c.id} value={c.id}>{c.name}{c.archived?' · Arquivado':''}</option>)}</select></label>
 <div className="aura-quick-actions"><button type="button" className="outline" disabled={busy||uncertain||cursors.length===1} onClick={()=>browse(false)}>Anterior</button><button type="button" className="outline" disabled={busy||uncertain||!data.business.nextClient} onClick={()=>browse(true)}>Seguinte</button></div>
 {client&&<label>Adesão<select aria-label="Adesão" value={agreement??''} disabled={busy||uncertain} onChange={e=>select(client,e.target.value||null)}><option value="">Escolher adesão</option>{data.business.agreements.map(a=><option key={a.id} value={a.id}>{a.serviceName} · {a.startsOn} · {euros(a.priceCents)}{a.cancelled?' · Cancelada':''}</option>)}</select></label>}
 {client&&!data.business.agreements.length&&<p>Sem adesões.</p>}
 {selected&&<article><h3>{selected.serviceName}</h3><p>Período: {selected.startsOn} a {selected.endsBefore} (exclusivo). Valor contratado: {euros(selected.priceCents)}{selected.cancelled?' · Adesão cancelada':''}.</p>
 {!obligation?<><p>Sem valor a receber registado. Uma adesão não é automaticamente uma dívida.</p>{data.business.canManage&&!selected.cancelled&&selected.priceCents>0&&<form onSubmit={e=>{e.preventDefault();act('open',{dueOn:due},'Constituir manualmente o valor a receber de '+euros(selected.priceCents)+'? Confirma o valor e a data de vencimento.');}}><label>Vencimento<input type="date" min="2000-01-01" max={addDays(data.business.day,366)} required value={due} disabled={blocked} onChange={e=>{setDue(e.target.value);setDirty(true);}}/></label><button disabled={blocked||!due||due>addDays(data.business.day,366)}>Registar valor a receber</button></form>}</>:<>
 <p><strong>{financeStatus(obligation,data.business.day)}</strong> · Vencimento: {obligation.dueOn}</p><p>Registado: {euros(obligation.amountCents)} · Recebido líquido: {euros(obligation.receivedCents)} · Por receber: {euros(balance(obligation))}</p>
 {data.business.canManage&&!obligation.voided&&balance(obligation)>0&&!correction&&<form onSubmit={submit}><h4>Registar recebimento</h4><label>Montante recebido (€)<input required inputMode="decimal" maxLength={8} value={amount} disabled={blocked} onChange={e=>{setAmount(e.target.value);setDirty(true);}}/></label><label>Data de recebimento<input type="date" required min="2000-01-01" max={data.business.day} value={received} disabled={blocked} onChange={e=>{setReceived(e.target.value);setDirty(true);}}/></label><label>Meio de pagamento<select aria-label="Meio de pagamento" value={method} disabled={blocked} onChange={e=>{setMethod(e.target.value as Method);setDirty(true);}}>{Object.entries(methods).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><button disabled={blocked||!amount||!received}>Registar recebimento</button></form>}
 <h4>Histórico de movimentos</h4>{data.entries.length===0?<p>Sem movimentos.</p>:data.entries.map(e=><article key={e.id} className="aura-business-row"><div><strong>{e.kind==='receipt'?'Recebimento':e.kind==='reverse'?'Correção de registo':'Anulação do valor a receber'} · {euros(e.amountCents)}</strong><p>{e.receivedOn??e.recordedAt.slice(0,10)}{e.method?' · '+methods[e.method]:''}{reversed.has(e.id)?' · Corrigido':''}</p>{e.reason&&<p>{e.reason}</p>}</div>{data.business.canManage&&!obligation.voided&&e.kind==='receipt'&&!reversed.has(e.id)&&<button type="button" className="outline" disabled={blocked} onClick={()=>chooseCorrection(e)}>Corrigir movimento {e.seq}</button>}</article>)}
 {data.business.canManage&&!obligation.voided&&correction&&<form onSubmit={e=>{e.preventDefault();act('reverse',{entryId:correction,reason:why.trim()},'Confirmas que este recebimento foi registado incorretamente? Não é um reembolso.');}}><h4>Corrigir recebimento</h4><label>Motivo da correção<input required minLength={2} maxLength={240} value={why} disabled={blocked} onChange={e=>{setWhy(e.target.value);setDirty(true);}}/></label><button disabled={blocked||why.trim().length<2}>Confirmar correção</button><button type="button" className="outline" disabled={busy||uncertain} onClick={clearDraft}>Cancelar edição</button></form>}
 {data.business.canManage&&!obligation.voided&&obligation.receivedCents===0&&!correction&&<details><summary>Anular valor a receber</summary><p>Apenas para um valor constituído incorretamente, sem recebimentos líquidos. Não cancela a adesão nem gera devoluções. Nesta versão não pode ser reaberto.</p><form onSubmit={e=>{e.preventDefault();act('void',{reason:why.trim()},'Anular definitivamente este valor a receber registado incorretamente?');}}><label>Motivo da anulação<input required minLength={2} maxLength={240} value={why} disabled={blocked} onChange={e=>{setWhy(e.target.value);setDirty(true);}}/></label><button disabled={blocked||why.trim().length<2}>Confirmar anulação</button></form></details>}
 </>}
 </article>}
 </section>
 </>}
 </div>;
}
