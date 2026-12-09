'use client';
import {useEffect,useState} from 'react';
import {evolutionRange,evolutionTraining,evolutionRecovery,evolutionNutrition,evolutionAssessment,recoverySegments,type EvolutionPeriod,type EvolutionPoint} from '../lib/personal-evolution';
import type {TrainingScope} from '../lib/training-contract';

type Props={identityKey:string;scope:TrainingScope;planId:string|null;today:string;
 trainingRead:(signal:AbortSignal)=>Promise<unknown>;
 recoveryRead:(end:string,days:7|28,signal:AbortSignal)=>Promise<unknown>;
 nutritionRangeRead:(days:EvolutionPeriod,signal:AbortSignal)=>Promise<unknown>;
 assessmentRead:(signal:AbortSignal)=>Promise<unknown>};
type Source<T>={status:'loading'}|{status:'unavailable'}|{status:'ready';value:T};
type Training=ReturnType<typeof evolutionTraining>;
type Recovery=ReturnType<typeof evolutionRecovery>;
type Nutrition=ReturnType<typeof evolutionNutrition>;
type Assessment=ReturnType<typeof evolutionAssessment>;
const format=(v:number)=>new Intl.NumberFormat('pt-PT',{maximumFractionDigits:2}).format(v);
const duration=(v:number)=>Math.floor(Math.round(v)/60)+' h '+Math.round(v)%60+' min';

function PointChart({points,label,unit,start,end}:{points:EvolutionPoint[];label:string;unit:string;start:string;end:string}){
 if(!points.length)return <p>Sem valores registados para este indicador no período.</p>;
 const min=Math.min(...points.map(p=>p.value)),max=Math.max(...points.map(p=>p.value)),pad=Math.max((max-min)*.12,.5),lo=Math.max(0,min-pad),hi=max+pad;
 const x=(date:string)=>42+294*(Date.parse(date)-Date.parse(start))/(Date.parse(end)-Date.parse(start));
 const y=(value:number)=>155-130*(value-lo)/(hi-lo);
 return <div className="aura-evolution-chart">
  <svg viewBox="0 0 360 190" role="img" aria-label={label+' · '+points.length+' dias com valores · '+unit}>
   {[0,1,2].map(i=>{const v=lo+(hi-lo)*i/2;return <g key={i}><line x1="42" x2="336" y1={y(v)} y2={y(v)} stroke="currentColor" opacity=".23"/><text x="38" y={y(v)+4} textAnchor="end" fontSize="10" fill="currentColor">{format(v)}</text></g>;})}
   {points.map(p=><circle key={p.date} cx={x(p.date)} cy={y(p.value)} r="3.5" fill="currentColor"><title>{p.date}: {format(p.value)} {unit}</title></circle>)}
   <text x="42" y="177" fontSize="10" fill="currentColor">{start}</text><text x="336" y="177" fontSize="10" textAnchor="end" fill="currentColor">{end}</text>
  </svg>
  <p>{points.length} dias com valores. Cada ponto é um valor registado; os espaços não representam zero.</p>
  <details><summary>Consultar valores — {label}</summary><table><caption>{label} ({unit})</caption><thead><tr><th scope="col">Data</th><th scope="col">Valor</th></tr></thead><tbody>{points.map(p=><tr key={p.date}><td>{p.date}</td><td>{format(p.value)}</td></tr>)}</tbody></table></details>
 </div>;
}
export default function PersonalEvolution(p:Props){
 return <Scoped key={JSON.stringify([p.identityKey,p.scope.organizationId,p.scope.clientId,p.planId,p.today])} {...p}/>;
}
function Scoped(p:Props){
 const [days,setDays]=useState<EvolutionPeriod>(7),[refresh,setRefresh]=useState(0);
 const range=evolutionRange(p.today,days);
 return <section className="panel aura-training-workspace" aria-label="Evolução pessoal">
  <h1>A minha evolução</h1><label>Período da evolução pessoal<select value={days} onChange={e=>setDays(Number(e.target.value) as EvolutionPeriod)}>
   <option value="7">7 dias</option><option value="30">30 dias</option><option value="90">90 dias</option>
  </select></label><p>{range.start} a {range.end}</p>
  <button type="button" className="outline" onClick={()=>setRefresh(n=>n+1)}>Atualizar evolução pessoal</button>
  <p>Indicadores descritivos dos registos carregados. Não medem adesão, condição clínica ou relações de causa e efeito.</p>
  <Period key={days+':'+refresh} {...p} days={days}/>
 </section>;
}
function Period(p:Props&{days:EvolutionPeriod}){
 const [training,setTraining]=useState<Source<Training>>({status:'loading'}),[recovery,setRecovery]=useState<Source<Recovery>>({status:'loading'}),[nutrition,setNutrition]=useState<Source<Nutrition>>({status:'loading'}),[assessment,setAssessment]=useState<Source<Assessment>>({status:'loading'});
 const [trainingMetric,setTrainingMetric]=useState<'frequency'|'volume'>('frequency'),[nutritionMetric,setNutritionMetric]=useState<'energy'|'protein'>('energy'),[assessmentMetric,setAssessmentMetric]=useState<'weight'|'height'|'waist'>('weight');
 const range=evolutionRange(p.today,p.days);
 useEffect(()=>{
  const controller=new AbortController(),signal=controller.signal,scope={organizationId:p.scope.organizationId,clientId:p.scope.clientId};
  function load<T>(read:()=>Promise<T>,set:(state:Source<T>)=>void){
   set({status:'loading'});
   void Promise.resolve().then(read).then(value=>{if(!signal.aborted)set({status:'ready',value});}).catch(()=>{if(!signal.aborted)set({status:'unavailable'});});
  }
  const planId=p.planId;
  if(planId!==null)load(async()=>evolutionTraining(await p.trainingRead(signal),scope,planId,p.today,p.days),setTraining);
  else setTraining({status:'unavailable'});
  load(async()=>{const windows:unknown[]=[];for(const segment of recoverySegments(p.today,p.days)){if(signal.aborted)throw Error('Cancelled');windows.push(await p.recoveryRead(segment.end,segment.days,signal));}return evolutionRecovery(windows,scope,p.today,p.days);},setRecovery);
  load(async()=>evolutionNutrition(await p.nutritionRangeRead(p.days,signal),p.today,p.days),setNutrition);
  load(async()=>evolutionAssessment(await p.assessmentRead(signal),p.today,p.days),setAssessment);
  return()=>controller.abort();
 },[p.trainingRead,p.recoveryRead,p.nutritionRangeRead,p.assessmentRead,p.scope.organizationId,p.scope.clientId,p.planId,p.today,p.days]);
 return <div className="aura-personal-grid">
  <section aria-label="Evolução do treino"><h2>Treino</h2>
   <div role="status">{training.status==='loading'?<p>A consultar treino…</p>:training.status==='unavailable'?<p>{p.planId===null?'Seleciona um plano disponibilizado para consultar a sua evolução.':'Evolução de treino indisponível.'}</p>:<>
    <p>{training.value.sessions} {training.value.sessions===1?'sessão registada':'sessões registadas'} · {training.value.recordedDays} {training.value.recordedDays===1?'dia':'dias'} · {training.value.performedSlots} {training.value.performedSlots===1?'série/lado realizado':'séries/lados realizados'}.</p>
    <p>{training.value.activePublication===null?'Sem publicação ativa.':'Apenas publicação ativa e execuções carregadas.'} {training.value.limited?'O histórico carregado é limitado.':''}</p>
   </>}</div>
   {training.status==='ready'&&<><label>Indicador de treino<select value={trainingMetric} onChange={e=>setTrainingMetric(e.target.value as typeof trainingMetric)}><option value="frequency">Sessões registadas</option><option value="volume">Séries/lados realizados</option></select></label><PointChart {...range} points={training.value[trainingMetric]} label={trainingMetric==='frequency'?'Sessões registadas':'Séries/lados realizados'} unit={trainingMetric==='frequency'?'sessões':'séries/lados'}/></>}
  </section>
  <section aria-label="Evolução da nutrição"><h2>Nutrição</h2>
   <div role="status">{nutrition.status==='loading'?<p>A consultar alimentação…</p>:nutrition.status==='unavailable'?<p>Evolução nutricional indisponível.</p>:<>
    <p>{nutrition.value.recordedDays}/{p.days} dias com refeições registadas e listagem completa.</p>
    {nutrition.value.partialDays>0&&<p>{nutrition.value.partialDays} dias com listagem incompleta, excluídos dos totais.</p>}
    <p>Média dos registos com energia conhecida: {nutrition.value.averageEnergy===null?'não disponível':format(nutrition.value.averageEnergy)+' kcal'} ({nutrition.value.energy.length} dias).</p>
    <p>Média dos registos com proteína conhecida: {nutrition.value.averageProtein===null?'não disponível':format(nutrition.value.averageProtein)+' g'} ({nutrition.value.protein.length} dias).</p>
   </>}</div>
   {nutrition.status==='ready'&&<><p>Alimentos registados, não consumo total do dia.</p><label>Indicador nutricional<select value={nutritionMetric} onChange={e=>setNutritionMetric(e.target.value as typeof nutritionMetric)}><option value="energy">Energia</option><option value="protein">Proteína</option></select></label><PointChart {...range} points={nutrition.value[nutritionMetric]} label={nutritionMetric==='energy'?'Energia registada':'Proteína registada'} unit={nutritionMetric==='energy'?'kcal':'g'}/></>}
  </section>
  <section aria-label="Evolução da recuperação"><h2>Recuperação</h2>
   <div role="status">{recovery.status==='loading'?<p>A consultar recuperação…</p>:recovery.status==='unavailable'?<p>Evolução de recuperação indisponível.</p>:<>
    <p>{recovery.value.recordedDays}/{p.days} dias com registo pessoal.</p>
    <p>Sono médio declarado: {recovery.value.averageSleepMinutes===null?'não disponível':duration(recovery.value.averageSleepMinutes)} ({recovery.value.sleep.length} dias).</p>
   </>}</div>
   {recovery.status==='ready'&&<><PointChart {...range} points={recovery.value.sleep} label="Sono declarado" unit="min"/><details><summary>Distribuição de respostas subjetivas</summary><table><caption>Contagem de respostas, escala de 1 a 5</caption><thead><tr><th scope="col">Nível</th><th scope="col">Fadiga</th><th scope="col">Recuperação</th></tr></thead><tbody>{recovery.value.fatigue.map((n,i)=><tr key={i}><td>{i+1}</td><td>{n}</td><td>{recovery.value.recovery[i]}</td></tr>)}</tbody></table><p>Escalas distintas; sem média ou pontuação conjunta.</p></details></>}
  </section>
  <section aria-label="Evolução das avaliações"><h2>Avaliações</h2>
   <div role="status">{assessment.status==='loading'?<p>A consultar avaliações…</p>:assessment.status==='unavailable'?<p>Evolução de avaliações indisponível.</p>:<>
    <p>{assessment.value.loadedCount} {assessment.value.loadedCount===1?'avaliação publicada carregada':'avaliações publicadas carregadas'} no período.</p>
    {assessment.value.limited&&<p>Primeira página de avaliações; poderão existir mais registos.</p>}
    {assessment.value.omittedDays>0&&<p>{assessment.value.omittedDays} dias omitidos do gráfico por ambiguidade ou limite da página.</p>}
   </>}</div>
   {assessment.status==='ready'&&<><p>Medições publicadas, sem pressupor protocolos comparáveis.</p><label>Indicador físico<select value={assessmentMetric} onChange={e=>setAssessmentMetric(e.target.value as typeof assessmentMetric)}><option value="weight">Peso</option><option value="height">Altura</option><option value="waist">Cintura</option></select></label><PointChart {...range} points={assessment.value[assessmentMetric]} label={assessmentMetric==='weight'?'Peso':assessmentMetric==='height'?'Altura':'Cintura'} unit={assessmentMetric==='weight'?'kg':'cm'}/></>}
  </section>
 </div>;
}
