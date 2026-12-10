'use client';
import {useEffect,useState} from 'react';
import {loadToday,type TodaySources} from '../lib/student-today';
import {createAuthenticatedStudentOverviewPort} from '../lib/authenticated-student-overview-port';
import type {StudentScope} from '../lib/authenticated-student-overview';
import type {TrainingTransport} from '../lib/training-session';
import type {RecoveryTransport} from '../lib/recovery-session';
import {nutritionRequest} from '../lib/nutrition-request';
import {db} from '../lib/supabase';
type Result=Awaited<ReturnType<typeof loadToday>>;
type Props={scope:StudentScope;userId:string;day:string;planId:string|null;training:TrainingTransport|null;recovery:RecoveryTransport;planEnabled:boolean;onTraining:()=>void;onRecovery:()=>void;onNutrition:()=>void;onPlan:()=>void;onCheckin?:()=>void;onShopping?:()=>void};
const fmt=(n:number)=>new Intl.NumberFormat('pt-PT',{maximumFractionDigits:2}).format(n);
export default function StudentToday(p:Props){
 const [data,setData]=useState<Result|null>(null),[status,setStatus]=useState<'loading'|'ready'|'denied'>('loading'),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const controller=new AbortController(),signal=controller.signal;
  setData(null);setStatus('loading');
  void(async()=>{try{
   const client=db;if(!client)throw Error();
   const gate=createAuthenticatedStudentOverviewPort();
   const sources:TodaySources={training:s=>p.training?p.training.read(s):Promise.reject(Error()),recovery:s=>p.recovery.readWindow(p.day,7,s),nutrition:s=>gate.nutrition(p.scope,p.day,s)};
   if(p.planEnabled)sources.mealPlan=async s=>{const r=await nutritionRequest(s,x=>client.rpc('aura_student_nutrition_plan_read',{p_org:p.scope.organizationId,p_client:p.scope.clientId}).abortSignal(x));if(r.error)throw Error();return r.data;};
   const v=await loadToday(gate,p.scope,p.userId,p.day,p.planId,sources,signal);
   if(!signal.aborted){setData(v);setStatus('ready');}
  }catch{if(!signal.aborted)setStatus('denied');}})();
  return()=>controller.abort();
 },[p.scope.organizationId,p.scope.clientId,p.userId,p.day,p.planId,p.training,p.recovery,p.planEnabled,attempt]);
 return <section className="aura-today" aria-label="O meu dia" aria-busy={status==='loading'}>
  <header className="panel aura-today-hero"><span className="eyebrow">AURA TODAY</span><h2>O meu dia</h2><p><time dateTime={p.day}>{new Intl.DateTimeFormat('pt-PT',{dateStyle:'full',timeZone:'Europe/Lisbon'}).format(new Date(p.day+'T12:00:00Z'))}</time></p><p>Consulta o teu plano e regista o que realizaste. Cada área mantém os seus próprios registos.</p><button type="button" className="outline" onClick={()=>{setData(null);setStatus('loading');setAttempt(n=>n+1);}}>Atualizar o meu dia</button>{p.onCheckin&&<button type="button" className="outline" onClick={p.onCheckin}>Abrir check-ins</button>}</header>
  {status==='loading'?<p role="status">A consultar os teus registos…</p>:status==='denied'?<p role="alert">Não foi possível confirmar o acesso ao teu dia. Verifica a sessão.</p>:data&&<div className="aura-today-grid">
   <article className="panel" aria-label="Treino disponível"><h3>Treino</h3>
    {data.training.status==='not-selected'?<p>Seleciona um plano para consultar as sessões.</p>:data.training.status!=='ready'?<p>Treino indisponível neste momento.</p>:<>
     {data.training.value.state==='none'?<p>Sem plano publicado neste acompanhamento.</p>:<><strong>{data.training.value.title}</strong>{data.training.value.state==='outside-period'?<p>O plano não abrange o dia de hoje.</p>:<><p>Sessões disponíveis no plano, sem horário diário definido.</p><ul>{data.training.value.sessions.map(s=><li key={s.id}>{s.title} · {s.recorded?s.recorded+' registos hoje':'Sem registo de hoje carregado'}</li>)}</ul></>}</>}
     {data.training.value.limitedHistory&&<p>Histórico limitado; podem existir outros registos.</p>}
    </>}<button type="button" onClick={p.onTraining}>Abrir treino</button>
   </article>
   {p.planEnabled&&<article className="panel" aria-label="Plano alimentar de consulta"><h3>Plano alimentar</h3>{data.mealPlan.status!=='ready'?<p>Plano alimentar indisponível.</p>:data.mealPlan.value.status==='none'?<p>Sem plano disponibilizado.</p>:data.mealPlan.value.status==='withdrawn'?<p>Plano retirado pelo profissional.</p>:<><strong>{data.mealPlan.value.title}</strong><ul>{data.mealPlan.value.meals.map(m=><li key={m.id}>{m.time&&<time>{m.time} · </time>}{m.label}{m.alternatives>0?' · '+m.alternatives+' alternativas':''}</li>)}</ul><p>Refeições de referência do plano; não comprovam consumo.</p></>}<button type="button" onClick={p.onPlan}>Consultar plano e quantidades</button>{p.onShopping&&<button type="button" className="outline" onClick={p.onShopping}>Preparar lista de compras</button>}</article>}
   <article className="panel" aria-label="Diário alimentar de hoje"><h3>Diário alimentar</h3>{data.nutrition.status!=='ready'?<p>Diário indisponível neste momento.</p>:<>
    <p>{data.nutrition.value.recordedMeals} refeições registadas {data.nutrition.value.complete?'hoje':'na página carregada'}.</p>
    {!data.nutrition.value.complete?<p>Listagem incompleta; totais não apresentados.</p>:data.nutrition.value.recordedMeals>0&&data.nutrition.value.totals&&<dl>{([['calories','Energia','kcal'],['protein','Proteína','g'],['carbs','Hidratos','g'],['fat','Gordura','g']] as const).map(([k,label,unit])=><div key={k}><dt>{label}</dt><dd>{data.nutrition.status==='ready'&&data.nutrition.value.totals?.[k]!=null?fmt(data.nutrition.value.totals[k]!)+' '+unit:'Não disponível'}</dd></div>)}</dl>}
    <p>Valores dos alimentos registados; não são a totalidade do consumo do dia.</p>
   </>}<button type="button" onClick={p.onNutrition}>Registar refeição</button></article>
   <article className="panel" aria-label="Recuperação de hoje"><h3>Recuperação privada</h3>{data.recovery.status!=='ready'?<p>Recuperação indisponível neste momento.</p>:<><p>{data.recovery.value.reportedToday?'Registo de hoje disponível.':'Sem registo pessoal de hoje.'}</p>{data.recovery.value.reportedToday&&<p>Sono declarado: {data.recovery.value.sleepMinutesToday===null?'não indicado':Math.floor(data.recovery.value.sleepMinutesToday/60)+' h '+data.recovery.value.sleepMinutesToday%60+' min'}.</p>}</>}<button type="button" onClick={p.onRecovery}>Abrir recuperação</button></article>
  </div>}
  <p className="aura-caption">Sem pontuação de cumprimento, prescrição automática ou inferência de descanso. Um registo em falta não equivale a uma tarefa falhada.</p>
 </section>;
}
