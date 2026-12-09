'use client';
import {useEffect,useState} from 'react';
import {personalTrainingOverview,personalRecoveryOverview,personalNutritionOverview} from '../lib/personal-overview';
import {personalAssessmentOverview} from '../lib/personal-assessment-overview';
import type {TrainingScope} from '../lib/training-contract';

type Source<T>={status:'loading'}|{status:'unavailable'}|{status:'ready';value:T};
type Props={identityKey:string;scope:TrainingScope;today:string;planId:string;
 trainingRead:(signal:AbortSignal)=>Promise<unknown>;
 recoveryRead:(end:string,days:7|28,signal:AbortSignal)=>Promise<unknown>;
 nutritionRead:(day:string,signal:AbortSignal)=>Promise<unknown>;
 assessmentRead:(signal:AbortSignal)=>Promise<unknown>;
 links:{training:string;recovery:string;nutrition?:string;assessment?:string}};
type Training=ReturnType<typeof personalTrainingOverview>;
type Recovery=ReturnType<typeof personalRecoveryOverview>;
type Nutrition=ReturnType<typeof personalNutritionOverview>;
type Assessment=ReturnType<typeof personalAssessmentOverview>;
const duration=(n:number)=>Math.floor(n/60)+' h '+(n%60)+' min';

/** Read-only candidate. The host supplies stable, independently authorized
 * reads and trusted internal links for the same authenticated student.
 * No permissions are inferred from the identity key or scope. */
export default function PersonalOverview(p:Props){
 return <ScopedOverview key={JSON.stringify([p.identityKey,p.scope.organizationId,p.scope.clientId,p.planId,p.today])} {...p}/>;
}
function ScopedOverview(p:Props){
 const [training,setTraining]=useState<Source<Training>>({status:'loading'});
 const [recovery,setRecovery]=useState<Source<Recovery>>({status:'loading'});
 const [nutrition,setNutrition]=useState<Source<Nutrition>>({status:'loading'});
 const [assessment,setAssessment]=useState<Source<Assessment>>({status:'loading'});
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
  const controller=new AbortController(),scope={organizationId:p.scope.organizationId,clientId:p.scope.clientId};
  setTraining({status:'loading'});setRecovery({status:'loading'});setNutrition({status:'loading'});setAssessment({status:'loading'});
  void Promise.resolve().then(()=>p.trainingRead(controller.signal))
   .then(raw=>personalTrainingOverview(raw,scope,p.planId,p.today))
   .then(value=>{if(!controller.signal.aborted)setTraining({status:'ready',value});})
   .catch(()=>{if(!controller.signal.aborted)setTraining({status:'unavailable'});});
  void Promise.resolve().then(()=>p.recoveryRead(p.today,7,controller.signal))
   .then(raw=>personalRecoveryOverview(raw,scope,p.today))
   .then(value=>{if(!controller.signal.aborted)setRecovery({status:'ready',value});})
   .catch(()=>{if(!controller.signal.aborted)setRecovery({status:'unavailable'});});
  void Promise.resolve().then(()=>p.nutritionRead(p.today,controller.signal))
   .then(raw=>personalNutritionOverview(raw,p.today))
   .then(value=>{if(!controller.signal.aborted)setNutrition({status:'ready',value});})
   .catch(()=>{if(!controller.signal.aborted)setNutrition({status:'unavailable'});});
  void Promise.resolve().then(()=>p.assessmentRead(controller.signal))
   .then(raw=>personalAssessmentOverview(raw,p.today))
   .then(value=>{if(!controller.signal.aborted)setAssessment({status:'ready',value});})
   .catch(()=>{if(!controller.signal.aborted)setAssessment({status:'unavailable'});});
  return()=>controller.abort();
 },[p.trainingRead,p.recoveryRead,p.nutritionRead,p.assessmentRead,p.scope.organizationId,p.scope.clientId,p.planId,p.today,refresh]);
 return <section className="panel aura-training-workspace" aria-label="O meu acompanhamento">
  <h1>O meu acompanhamento</h1><p>Hoje · <time dateTime={p.today}>{p.today}</time></p>
  <p>Resumo dos teus registos disponíveis. Cada módulo é consultado de forma independente.</p>
  <button type="button" className="outline" onClick={()=>{setTraining({status:'loading'});setRecovery({status:'loading'});setNutrition({status:'loading'});setAssessment({status:'loading'});setRefresh(n=>n+1);}}>Atualizar resumo</button>
  <div className="aura-personal-grid">
   <section aria-label="Resumo de treino"><h2>Treino</h2>
    <div role="status">{training.status==='loading'?<p>A consultar treino…</p>:training.status==='unavailable'?<p>Treino indisponível neste momento.</p>:<>
     <p>{training.value.activePlan?'Plano disponibilizado.':'Sem plano disponibilizado.'}</p>
     {training.value.recordedToday===null?<p>Sem execução de hoje nos registos carregados da publicação ativa.</p>:<p>{training.value.recordedToday} {training.value.recordedToday===1?'sessão registada':'sessões registadas'} hoje · {training.value.performedToday} séries/lados realizados.</p>}
     {training.value.limitedHistory&&<p>Histórico carregado limitado.</p>}
    </>}</div><a href={p.links.training}>Abrir treino</a>
   </section>
   <section aria-label="Resumo de recuperação"><h2>Recuperação</h2>
    <div role="status">{recovery.status==='loading'?<p>A consultar recuperação…</p>:recovery.status==='unavailable'?<p>Recuperação indisponível neste momento.</p>:<>
     <p>{recovery.value.reportedToday?'Registo pessoal de hoje disponível.':'Sem registo pessoal de hoje.'}</p>
     {recovery.value.reportedToday&&<p>Sono declarado: {recovery.value.sleepMinutesToday===null?'não indicado':duration(recovery.value.sleepMinutesToday)}.</p>}
     <p>{recovery.value.reportedDays}/7 dias com registo.</p>
    </>}</div><a href={p.links.recovery}>Abrir recuperação</a>
   </section>
   <section aria-label="Resumo de nutrição"><h2>Nutrição</h2>
    <div role="status">{nutrition.status==='loading'?<p>A consultar alimentação…</p>:nutrition.status==='unavailable'?<p>Nutrição indisponível neste momento.</p>:<>
     {nutrition.value.complete?<p>{nutrition.value.recordedMeals===0?'Sem refeições registadas hoje.':nutrition.value.recordedMeals+' '+(nutrition.value.recordedMeals===1?'refeição registada':'refeições registadas')+' hoje.'}</p>:<p>{nutrition.value.recordedMeals} refeições registadas na página carregada. Listagem incompleta; totais não apresentados.</p>}
     {nutrition.value.totals&&nutrition.value.recordedMeals>0&&<><p>Totais dos alimentos registados (não equivalem ao consumo total do dia):</p><dl>
      {([['calories','Energia','kcal'],['protein','Proteína','g'],['carbs','Hidratos de carbono','g'],['fat','Gordura','g']] as const).map(([key,label,unit])=><div key={key}><dt>{label}</dt><dd>{nutrition.value.totals![key]===null?'Não disponível':nutrition.value.totals![key]+' '+unit}</dd></div>)}
     </dl></>}
    </>}</div>{p.links.nutrition&&<a href={p.links.nutrition}>Abrir diário nutricional</a>}
   </section>
   <section aria-label="Resumo de avaliações"><h2>Avaliações</h2>
    <div role="status">{assessment.status==='loading'?<p>A consultar avaliações…</p>:assessment.status==='unavailable'?<p>Avaliações indisponíveis neste momento.</p>:<>
     {assessment.value.latestDay===null?<p>Sem avaliações publicadas.</p>:<>
      <p>Data mais recente publicada: <time dateTime={assessment.value.latestDay}>{assessment.value.latestDay}</time>.</p>
      {assessment.value.multipleLatest?<p>Existem várias avaliações nesta data. Consulta os registos individuais.</p>:assessment.value.latestValues&&<dl>
       {([['weight_kg','Peso','kg'],['height_cm','Altura','cm'],['waist_cm','Cintura','cm']] as const).map(([key,label,unit])=><div key={key}><dt>{label}</dt><dd>{assessment.value.latestValues![key]===null?'Não registado':assessment.value.latestValues![key]+' '+unit}</dd></div>)}
      </dl>}
      <p>{assessment.value.loadedCount} avaliações publicadas carregadas.{assessment.value.mayHaveMore?' Poderão existir mais registos.':''}</p>
     </>}
    </>}</div>{p.links.assessment&&<a href={p.links.assessment}>Abrir avaliações</a>}
   </section>
  </div>
  <p>A ausência de registos não significa descanso, incumprimento ou falta de recuperação. Não são calculadas pontuações ou recomendações automáticas.</p>
 </section>;
}
