'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {createAnalyticsPort,ratio,type Analytics,type AnalyticsDays,type Bucket} from '../lib/business-analytics';
import {euros} from '../lib/business-management';
import {sources,losses,stages} from '../lib/crm-opportunities';
const pct=(x:number|null)=>x===null?'Sem base de cálculo':new Intl.NumberFormat('pt-PT',{style:'percent',maximumFractionDigits:1}).format(x);
const number=(n:number)=>new Intl.NumberFormat('pt-PT').format(n);
function Trend({rows,title,field,format}:{rows:Bucket[];title:string;field:'leads'|'starts'|'cancellations'|'activeClients'|'receivedCents';format:(n:number)=>string}){
 const max=Math.max(1,...rows.map(b=>b[field]));
 return <section className="aura-analytics-chart" aria-label={title}><h3>{title}</h3><div className="aura-analytics-bars">{rows.map(b=><div key={b.from} className="aura-analytics-bar"><span>{b.from.slice(8)}/{b.from.slice(5,7)}–{b.to.slice(8)}/{b.to.slice(5,7)}</span><div aria-hidden="true" className="aura-analytics-track"><div style={{width:100*b[field]/max+'%'}}/></div><strong>{format(b[field])}</strong></div>)}</div></section>;
}
export default function AnalyticsWorkspace({org,userId}:{org:string;userId:string}){
 const port=useMemo(()=>db?createAnalyticsPort(db,org,userId):null,[org,userId]);
 const [days,setDays]=useState<AnalyticsDays>(30),[data,setData]=useState<Analytics|null>(null),[status,setStatus]=useState<'loading'|'ready'|'denied'>('loading'),[attempt,setAttempt]=useState(0);
 const read=useRef<AbortController|null>(null);
 const refresh=useCallback(()=>{read.current?.abort();setData(null);setStatus('loading');setAttempt(x=>x+1);},[]);
 useEffect(()=>{
  if(!db)return;const sub=db.auth.onAuthStateChange(()=>refresh());
  const focus=()=>refresh(),visible=()=>{if(document.visibilityState==='visible')refresh();},restore=(e:PageTransitionEvent)=>{if(e.persisted)refresh();};
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',restore);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',restore);};
 },[refresh]);
 useEffect(()=>{
  const ctl=new AbortController();read.current=ctl;const signal=ctl.signal;setData(null);setStatus('loading');
  void(async()=>{try{const sdk=db;if(!sdk||!port)throw Error();const a=await nutritionRequest(signal,()=>sdk.auth.getUser());if(a.error||a.data.user?.id!==userId)throw Error();
   const v=await port.read(days,signal),b=await nutritionRequest(signal,()=>sdk.auth.getUser());if(b.error||b.data.user?.id!==userId)throw Error();
   if(!signal.aborted){setData(v);setStatus('ready');}
  }catch{if(!signal.aborted)setStatus('denied');}})();
  return()=>ctl.abort();
 },[port,userId,days,attempt]);
 const current=status==='ready'&&data?.days===days?data:null;
 return <div className="aura-business aura-analytics">
 <section className="panel"><span className="eyebrow">AURA ANALYTICS</span><h1>Indicadores do negócio</h1><p>Dados comerciais agregados do estabelecimento. Não inclui nomes, contactos, mensagens, fotografias ou informação clínica.</p><label>Período<select aria-label="Período de análise" value={days} onChange={e=>{refresh();setDays(Number(e.target.value) as AnalyticsDays);}}><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option></select></label><button type="button" className="outline" onClick={refresh}>Atualizar indicadores</button></section>
 {status==='loading'?<p role="status">A verificar sessão e indicadores…</p>:status==='denied'?<p role="alert">Indicadores comerciais indisponíveis. Confirma permissões e MFA recente.</p>:current&&<>
 <p>Período inclusivo: {current.from} a {current.day}. Último dia em curso. Intervalos de sete dias a partir do início do período; o último pode ser mais curto.</p>
 <section className="panel" aria-label="Aquisição e conversão"><h2>Aquisição e conversão</h2><p>Oportunidades criadas no período, ainda conservadas no CRM, classificadas pelo estado atual. Uma oportunidade não equivale necessariamente a uma pessoa única.</p><div className="aura-business-grid">
 <div className="aura-business-stat"><strong>{number(current.cohort.total)}</strong><span>Oportunidades registadas</span></div><div className="aura-business-stat"><strong>{number(current.cohort.won)}</strong><span>Ganhos da coorte</span></div><div className="aura-business-stat"><strong>{pct(ratio(current.cohort.won,current.cohort.total))}</strong><span>Ganhos / total da coorte</span></div><div className="aura-business-stat"><strong>{number(current.cohort.lost)}</strong><span>Perdidos da coorte</span></div></div>
 <p>A proporção de ganhos inclui oportunidades ainda abertas no denominador; não é uma taxa de sucesso apenas das oportunidades encerradas. Eliminações e alterações de origem/estado podem rever os valores históricos.</p>
 <div className="aura-analytics-breakdowns"><div><h3>Estado atual</h3><dl>{Object.entries(stages).map(([k,label])=><div key={k}><dt>{label}</dt><dd>{number(current.cohort[k as keyof typeof stages])}</dd></div>)}</dl></div><div><h3>Origem atual</h3><dl>{Object.entries(sources).map(([k,label])=><div key={k}><dt>{label}</dt><dd>{number(current.cohort.sources[k as keyof typeof sources])}</dd></div>)}</dl></div><div><h3>Motivos de perda</h3><dl>{Object.entries(losses).map(([k,label])=><div key={k}><dt>{label}</dt><dd>{number(current.cohort.losses[k as keyof typeof losses])}</dd></div>)}</dl></div></div>
 <Trend rows={current.buckets} title="Novas oportunidades por intervalo" field="leads" format={number}/>
 <a className="outline link" href={'/negocio/crm?org='+encodeURIComponent(org)}>Abrir CRM</a></section>
 <section className="panel" aria-label="Adesões e continuidade"><h2>Adesões e continuidade</h2><div className="aura-business-grid">
 <div className="aura-business-stat"><strong>{number(current.membership.activeClients)}</strong><span>Clientes únicos com adesão ativa hoje</span></div><div className="aura-business-stat"><strong>{number(current.membership.activeAgreements)}</strong><span>Adesões ativas hoje</span></div>
 <div className="aura-business-stat"><strong>{number(current.membership.starts)}</strong><span>Inícios de adesões no período</span></div><div className="aura-business-stat"><strong>{number(current.membership.cancellations)}</strong><span>Cancelamentos registados no período</span></div>
 <div className="aura-business-stat"><strong>{pct(ratio(current.membership.renewed,current.membership.eligibleRenewals))}</strong><span>Termos terminados com sucessor consecutivo</span></div><div className="aura-business-stat"><strong>{current.membership.renewed} / {current.membership.eligibleRenewals}</strong><span>Termos renovados / elegíveis</span></div></div>
 <p>Contagem contratual, não utilização efetiva nem clientes únicos nos cancelamentos. Renovação: termo não cancelado que terminou no período, com uma adesão não cancelada do mesmo cliente e serviço a começar na sua data final exclusiva. Não mede retenção global, nem inclui trocas de serviço ou renovações tardias.</p><p>Inícios excluem adesões canceladas antes ou no dia inicial; cancelamentos incluem os de adesões futuras. Clientes ativos reconstruídos no final de cada intervalo a partir dos registos e datas de cancelamento disponíveis; não são snapshots históricos imutáveis.</p>
 <Trend rows={current.buckets} title="Clientes únicos com adesão ativa no fim do intervalo" field="activeClients" format={number}/><Trend rows={current.buckets} title="Inícios de adesões por intervalo" field="starts" format={number}/><Trend rows={current.buckets} title="Cancelamentos registados por intervalo" field="cancellations" format={number}/>
 <a className="outline link" href={'/negocio?org='+encodeURIComponent(org)}>Abrir gestão comercial</a></section>
 <section className="panel" aria-label="Indicadores de recebimentos"><h2>Recebimentos e posição financeira</h2><div className="aura-business-grid">
 <div className="aura-business-stat"><strong>{euros(current.finance.periodReceivedCents)}</strong><span>Recebimentos válidos no período</span></div>
 <div className="aura-business-stat"><strong>{euros(current.finance.assessedCents)}</strong><span>Valores a receber registados — acumulado</span></div><div className="aura-business-stat"><strong>{euros(current.finance.receivedCents)}</strong><span>Recebimentos líquidos — acumulado</span></div><div className="aura-business-stat"><strong>{euros(current.finance.outstandingCents)}</strong><span>Saldo atual por receber</span></div><div className="aura-business-stat"><strong>{euros(current.finance.overdueCents)}</strong><span>Saldo atual em atraso</span></div></div>
 <p>O gráfico usa as datas de recebimento declaradas. Registos corrigidos são removidos do intervalo original, mesmo quando corrigidos mais tarde. A posição acumulada não é limitada ao período; não é faturação, extrato bancário, lucro ou receita contabilística.</p>
 <Trend rows={current.buckets} title="Recebimentos válidos por intervalo" field="receivedCents" format={euros}/><a className="outline link" href={'/negocio/financas?org='+encodeURIComponent(org)}>Abrir finanças</a></section>
 </>}
 </div>;
}
