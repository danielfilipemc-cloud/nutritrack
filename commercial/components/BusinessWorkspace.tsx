'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {createBusinessPort,businessPeriods,priceCents,euros,commercialStatus,serviceEnd,type Service,type Period,type BusinessPage,type BusinessCommand,type Agreement} from '../lib/business-management';
import {businessToday,addDays} from '../lib/care';
import {useDraftNavigation} from '../lib/use-draft-navigation';
const statuses={active:'Ativa',scheduled:'Agendada',expired:'Terminada',cancelled:'Cancelada'} as const;
type Draft={id:string|null;revision:number;name:string;price:string;months:Period;active:boolean};
const empty=():Draft=>({id:null,revision:0,name:'',price:'',months:1,active:true});
export default function BusinessWorkspace({org,userId,onBusy}:{org:string;userId:string;onBusy:(v:boolean)=>void}){
 const port=useMemo(()=>db?createBusinessPort(db,org,userId):null,[org,userId]);
 const [data,setData]=useState<BusinessPage|null>(null),[status,setStatus]=useState<'loading'|'ready'|'denied'>('loading'),[refreshId,setRefreshId]=useState(0),[search,setSearch]=useState(''),[query,setQuery]=useState(''),[selected,setSelected]=useState<string|null>(null),[cursors,setCursors]=useState<(string|null)[]>([null]);
 const [service,setService]=useState<Draft>(empty),[serviceDirty,setServiceDirty]=useState(false),[chosen,setChosen]=useState(''),[start,setStart]=useState(businessToday),[agreementDirty,setAgreementDirty]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[notice,setNotice]=useState('');
 const pending=useRef<BusinessCommand|null>(null),writing=useRef(false),read=useRef<AbortController|null>(null),write=useRef<AbortController|null>(null),epoch=useRef(0),notify=useRef(onBusy);notify.current=onBusy;
 const guard=useRef({dirty:false,pending:false});guard.current={dirty:serviceDirty||agreementDirty,pending:busy||uncertain};
 useDraftNavigation(()=>guard.current,()=>setNotice('Confirma primeiro o pedido pendente.'));
 useEffect(()=>{notify.current(busy||uncertain||serviceDirty||agreementDirty);},[busy,uncertain,serviceDirty,agreementDirty]);
 useEffect(()=>()=>{read.current?.abort();write.current?.abort();epoch.current++;notify.current(false);},[]);
 const clearDraft=useCallback(()=>{setService(empty());setServiceDirty(false);setChosen('');setStart(businessToday());setAgreementDirty(false);},[]);
 const refresh=useCallback(()=>{read.current?.abort();setData(null);setStatus('loading');setRefreshId(n=>n+1);},[]);
 useEffect(()=>{
  if(!db)return;
  const sub=db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||session?.user.id&&session.user.id!==userId){epoch.current++;write.current?.abort();pending.current=null;writing.current=false;setBusy(false);setUncertain(false);clearDraft();setSelected(null);setCursors([null]);}refresh();});
  const focus=()=>refresh(),visible=()=>{if(document.visibilityState==='visible')refresh();},restore=(e:PageTransitionEvent)=>{if(e.persisted)refresh();};
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',restore);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',restore);};
 },[refresh,clearDraft,userId]);
 const after=cursors.at(-1)??null;
 useEffect(()=>{
  const controller=new AbortController();read.current=controller;const {signal}=controller;setData(null);setStatus('loading');
  void(async()=>{try{const client=db;if(!client||!port)throw Error();const a=await nutritionRequest(signal,()=>client.auth.getUser());if(a.error||a.data.user?.id!==userId)throw Error();
   const v=await port.read(query,selected,after,signal);const b=await nutritionRequest(signal,()=>client.auth.getUser());if(b.error||b.data.user?.id!==userId)throw Error();
   if(!signal.aborted){setData(v);setStatus('ready');}
  }catch{if(!signal.aborted)setStatus('denied');}})();
  return()=>controller.abort();
 },[port,userId,query,selected,after,refreshId]);
 function permit(){if(writing.current||pending.current){setNotice('Confirma primeiro o pedido pendente.');return false;}return !guard.current.dirty||window.confirm('Descartar alterações ainda não guardadas?');}
 function browse(id:string|null,next?:boolean){if(!permit())return;clearDraft();setSelected(id);if(next===true&&data?.nextClient)setCursors(old=>[...old,data.nextClient]);if(next===false)setCursors(old=>old.slice(0,-1));refresh();}
 async function transmit(command:BusinessCommand){
  if(!port||writing.current)return;writing.current=true;pending.current=command;guard.current.pending=true;notify.current(true);setBusy(true);setNotice('');
  const controller=new AbortController();write.current=controller;const generation=epoch.current;
  try{const client=db;if(!client)throw Error();const a=await nutritionRequest(controller.signal,()=>client.auth.getUser());if(a.error||a.data.user?.id!==userId)throw Error();
   await port.action(command,controller.signal);if(controller.signal.aborted||generation!==epoch.current)return;
   pending.current=null;setUncertain(false);clearDraft();setNotice('Operação confirmada.');refresh();
  }catch{if(generation===epoch.current){setUncertain(true);setNotice('Resultado por confirmar. Consulta os registos e repete apenas o mesmo pedido.');refresh();}}
  finally{if(generation===epoch.current){writing.current=false;setBusy(false);}}
 }
 const blocked=busy||uncertain||status!=='ready'||!data?.canManage;
 function edit(s:Service){if(blocked||!permit())return;clearDraft();setService({id:s.id,revision:s.revision,name:s.name,price:(s.priceCents/100).toFixed(2).replace('.',','),months:s.months,active:s.active});}
 function patch(v:Partial<Draft>){setService(old=>({...old,...v}));setServiceDirty(true);}
 function save(e:FormEvent){e.preventDefault();if(blocked)return;let cents:number;try{cents=priceCents(service.price);}catch{setNotice('Introduz um preço válido em euros.');return;}
  if(service.name.trim().length<2)return;void transmit({id:service.id??crypto.randomUUID(),requestId:crypto.randomUUID(),expected:service.revision,op:'service',body:{name:service.name.trim(),priceCents:cents,months:service.months,active:service.active}});
 }
 const client=data?.clients.find(c=>c.id===selected),offer=data?.services.find(s=>s.id===chosen&&s.active);
 function create(e:FormEvent){e.preventDefault();if(blocked||!selected||!client||client.archived||!offer||!start||!data||start<data.day||start>addDays(data.day,366))return;
  if(window.confirm('Registar esta adesão comercial? Não será efetuado qualquer pagamento.'))void transmit({id:crypto.randomUUID(),requestId:crypto.randomUUID(),expected:0,op:'agreement',body:{clientId:selected,serviceId:offer.id,serviceRevision:offer.revision,startsOn:start}});
 }
 function renew(a:Agreement){if(blocked||!client||client.archived||!data||!permit())return;const s=data.services.find(s=>s.id===a.serviceId&&s.active);if(!s)return;clearDraft();setChosen(s.id);setStart(a.endsBefore<data.day?data.day:a.endsBefore);setAgreementDirty(true);setNotice('Confirma as condições atuais do serviço e regista a nova adesão.');}
 let end='';if(offer&&start){try{end=serviceEnd(start,offer.months);}catch{/* invalid date */}}
 return <div className="aura-business">
 <section className="panel"><span className="eyebrow">AURA BUSINESS MANAGEMENT</span><h1>Gestão comercial</h1><p>Serviços e adesões do estabelecimento, separados dos dados de acompanhamento. Sem cobrança, faturação ou renovação automática.</p><button className="outline" type="button" disabled={busy} onClick={refresh}>Atualizar gestão comercial</button>{process.env.NEXT_PUBLIC_AURA_EXPERIENCE!=='1'&&<>{process.env.NEXT_PUBLIC_AURA_FINANCE==='1'&&<a className="outline link" href={'/negocio/financas?org='+encodeURIComponent(org)}>Abrir finanças</a>}{process.env.NEXT_PUBLIC_AURA_CRM==='1'&&<a className="outline link" href={'/negocio/crm?org='+encodeURIComponent(org)}>Abrir CRM</a>}{process.env.NEXT_PUBLIC_AURA_ANALYTICS==='1'&&process.env.NEXT_PUBLIC_AURA_CRM==='1'&&process.env.NEXT_PUBLIC_AURA_FINANCE==='1'&&<a className="outline link" href={'/negocio/analytics?org='+encodeURIComponent(org)}>Abrir indicadores</a>}</>}<p role="status">{notice}</p>
 {uncertain&&<div role="alert"><p>Pedido por confirmar. Não inicies uma operação diferente.</p><button disabled={busy} onClick={()=>{if(pending.current&&window.confirm('Repetir exclusivamente o mesmo pedido?'))void transmit(pending.current);}}>Repetir pedido exato</button>{status==='ready'&&<button type="button" className="outline" disabled={busy} onClick={()=>{if(window.confirm('Abandonar o pedido sem assumir que falhou?')){pending.current=null;setUncertain(false);clearDraft();}}}>Abandonar após consulta</button>}</div>}
 </section>
 {status==='loading'?<p role="status">A verificar sessão e estabelecimento…</p>:status==='denied'?<p role="alert">Gestão comercial indisponível. Confirma o acesso e MFA recente.</p>:data&&<>
 {!data.canManage&&<p>Consulta administrativa. Apenas o proprietário pode alterar estes registos.</p>}
 <section className="panel" aria-label="Indicadores comerciais"><h2>Indicadores do estabelecimento</h2><p>Data de referência: {data.day}. Adesões, não clientes únicos.</p><div className="aura-business-grid">{([[data.summary.active,'Adesões ativas'],[data.summary.scheduled,'Adesões agendadas'],[data.summary.renewals,'A terminar em 30 dias sem renovação consecutiva'],[data.summary.expired,'Adesões terminadas'],[data.summary.cancelled,'Adesões canceladas'],[euros(data.summary.contractedCents),'Valor total dos períodos ativos']] as const).map(([v,label])=><div key={label} className="aura-business-stat"><strong>{v}</strong><span>{label}</span></div>)}</div><p>O valor contratado soma períodos de diferentes durações; não representa receita mensal, recebimentos nem dívida.</p></section>
 <section className="panel" aria-label="Serviços comerciais"><h2>Serviços e preços</h2>{data.services.length===0?<p>Sem serviços registados.</p>:data.services.map(s=><article className="aura-business-row" key={s.id}><div><strong>{s.name}</strong><p>{euros(s.priceCents)} · {businessPeriods[s.months]} · {s.active?'Disponível':'Inativo'}</p></div>{data.canManage&&<button className="outline" type="button" disabled={blocked} onClick={()=>edit(s)}>Editar {s.name}</button>}</article>)}
 {data.canManage&&<form onSubmit={save}><h3>{service.id?'Editar serviço':'Novo serviço'}</h3><label>Nome do serviço<input required minLength={2} maxLength={100} value={service.name} disabled={blocked} onChange={e=>patch({name:e.target.value})}/></label><label>Preço por período (€)<input required inputMode="decimal" maxLength={8} value={service.price} disabled={blocked} onChange={e=>patch({price:e.target.value})}/></label><label>Periodicidade<select aria-label="Periodicidade" value={service.months} disabled={blocked} onChange={e=>patch({months:Number(e.target.value) as Period})}>{Object.entries(businessPeriods).map(([n,t])=><option key={n} value={n}>{t}</option>)}</select></label><label><input type="checkbox" checked={service.active} disabled={blocked} onChange={e=>patch({active:e.target.checked})}/> Disponível para novas adesões</label><button disabled={blocked||!service.name.trim()||!service.price}>Guardar serviço</button><button type="button" className="outline" disabled={busy||uncertain} onClick={()=>{if(permit())clearDraft();}}>Limpar formulário</button></form>}
 </section>
 <section className="panel" aria-label="Adesões comerciais"><h2>Adesões e renovações</h2><form onSubmit={e=>{e.preventDefault();if(permit()){clearDraft();setQuery(search.trim());setSelected(null);setCursors([null]);refresh();}}}><label>Pesquisar cliente<input maxLength={160} value={search} disabled={busy||uncertain} onChange={e=>setSearch(e.target.value)}/></label><button className="outline" disabled={busy||uncertain}>Pesquisar</button></form>
 <label>Cliente<select aria-label="Cliente" value={selected??''} disabled={busy||uncertain} onChange={e=>browse(e.target.value||null)}><option value="">Escolher cliente</option>{data.clients.map(c=><option key={c.id} value={c.id}>{c.name}{c.archived?' · Arquivado':''}</option>)}</select></label>
 <div className="aura-quick-actions"><button type="button" className="outline" disabled={busy||uncertain||cursors.length===1} onClick={()=>browse(null,false)}>Anterior</button><button type="button" className="outline" disabled={busy||uncertain||!data.nextClient} onClick={()=>browse(null,true)}>Seguinte</button></div>
 {client&&<><h3>{client.name}</h3>{!data.agreements.length?<p>Sem adesões registadas.</p>:data.agreements.map(a=><article className="aura-business-row" key={a.id}><div><strong>{a.serviceName}</strong><p>{statuses[commercialStatus(a,data.day)]} · {euros(a.priceCents)} por período · {businessPeriods[a.months]}</p><p>{a.startsOn} até {a.endsBefore} (data final não incluída)</p></div>{data.canManage&&!a.cancelled&&<div className="aura-quick-actions">{!client.archived&&data.services.some(s=>s.id===a.serviceId&&s.active)&&<button type="button" className="outline" disabled={blocked} onClick={()=>renew(a)}>Preparar renovação</button>}{a.endsBefore>data.day&&<button type="button" className="outline" disabled={blocked} onClick={()=>{if(permit()&&window.confirm('Cancelar este registo de adesão? Não gera reembolso nem altera o acesso clínico.'))void transmit({id:a.id,requestId:crypto.randomUUID(),expected:a.revision,op:'cancel',body:{}});}}>Cancelar adesão</button>}</div>}</article>)}
 {data.canManage&&!client.archived&&<form onSubmit={create}><h3>Registar adesão</h3><label>Serviço<select aria-label="Serviço" value={chosen} disabled={blocked} onChange={e=>{setChosen(e.target.value);setAgreementDirty(true);}}><option value="">Escolher serviço</option>{data.services.filter(s=>s.active).map(s=><option key={s.id} value={s.id}>{s.name} · {euros(s.priceCents)} · {businessPeriods[s.months]}</option>)}</select></label><label>Início<input type="date" required min={data.day} max={addDays(data.day,366)} value={start} disabled={blocked} onChange={e=>{setStart(e.target.value);setAgreementDirty(true);}}/></label>{offer&&end&&<p>{euros(offer.priceCents)} · termo exclusivo: {end}. As condições ficam preservadas nesta adesão.</p>}<button disabled={blocked||!offer||!end||start<data.day||start>addDays(data.day,366)}>Registar adesão</button></form>}</>}
 </section>
 </>}
 </div>;
}
