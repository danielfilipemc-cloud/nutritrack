'use client';
import {useState} from 'react';
import {assessmentComparison,assessmentObjectiveReview,type CurrentAssessmentEvidence,type ComparableMetric} from '../lib/assessment-context';
import type {Objective} from '../lib/objectives';
import type {TrainingScope} from '../lib/training-contract';
import {measurement} from '../lib/validation';
type Goal=Pick<Objective,'id'|'organization_id'|'client_id'|'state'|'revision'|'title'>;
const metrics:Record<ComparableMetric,string>={weight_kg:'Peso (kg)',height_cm:'Altura (cm)',waist_cm:'Cintura (cm)',bodyFatPct:'Gordura reportada (%)',fatMassKg:'Massa gorda reportada (kg)',fatFreeMassKg:'Massa isenta de gordura reportada (kg)',leanSoftTissueKg:'Massa magra de tecidos moles reportada (kg)'};
const evidenceKey=(e:CurrentAssessmentEvidence)=>[e.parent.id,e.parent.revision,e.context.revision].join(':');
const goalKey=(g:Goal)=>g.id+':'+g.revision;
const statuses={'not-distinct-days':'Escolhe duas avaliações de dias diferentes, por ordem cronológica.','missing-value':'Não existem os dois valores necessários.','protocol-not-confirmed':'Método, equipamento ou condições não comparáveis. Consulta os valores separadamente.'};
const fmt=(n:number)=>n.toLocaleString('pt-PT',{maximumFractionDigits:2});
/** Independent Assessment and Followup authorization is required at the host.
 * No writes, inferred targets, automatic goal conclusion or stored review. */
export default function AssessmentReviewPanel(p:{identityKey:string;scope:TrainingScope;today:string;evidence:CurrentAssessmentEvidence[];goals?:Goal[];hasMore:boolean}){
 return <ScopedReview key={JSON.stringify([p.identityKey,p.scope.organizationId,p.scope.clientId,p.today])} {...p}/>;
}
function ScopedReview({scope,today,evidence,goals,hasMore}:Parameters<typeof AssessmentReviewPanel>[0]){
 const [earlier,setEarlier]=useState(''),[later,setLater]=useState(''),[metric,setMetric]=useState<ComparableMetric>('weight_kg'),[goal,setGoal]=useState(''),[target,setTarget]=useState(''),[direction,setDirection]=useState<'at-least'|'at-most'>('at-most');
 const a=evidence.find(e=>evidenceKey(e)===earlier),b=evidence.find(e=>evidenceKey(e)===later),g=goals?.find(e=>goalKey(e)===goal&&e.state==='active');
 let comparison:ReturnType<typeof assessmentComparison>|null=null,review:ReturnType<typeof assessmentObjectiveReview>|null=null,error='';
 try{
  if(a&&b){comparison=assessmentComparison(a,b,metric,scope,today);if(g&&target.trim()){
   const value=measurement(target,metric==='bodyFatPct'?100:metric==='height_cm'||metric==='waist_cm'?300:500,metric==='height_cm'||metric==='waist_cm'?1:2);
   if(value!==null)review=assessmentObjectiveReview(g,{objectiveId:g.id,objectiveRevision:g.revision,metric,value,direction},a,b,scope,today);
  }}
 }catch{comparison=null;review=null;error='Revê as avaliações atuais e a referência introduzida.';}
 const options=evidence.map(e=><option key={evidenceKey(e)} value={evidenceKey(e)}>{e.parent.assessed_on} · {e.parent.id.slice(-6)} · contexto v{e.context.revision}</option>);
 return <section className="panel aura-training-workspace" aria-label="Revisão longitudinal"><h2>Comparar avaliações</h2><p>Escolhe dois dias com método documentado. Mesmo protocolo declarado não prova mudança corporal real: existe erro de medição.</p>
 {hasMore&&<p>Janela incompleta; só estão disponíveis os contextos carregados.</p>}
 <label>Referência inicial<select value={earlier} onChange={e=>setEarlier(e.target.value)}><option value="">Escolher avaliação</option>{earlier&&!a&&<option value={earlier}>Versão anterior indisponível</option>}{options}</select></label>
 <label>Avaliação posterior<select value={later} onChange={e=>setLater(e.target.value)}><option value="">Escolher avaliação</option>{later&&!b&&<option value={later}>Versão anterior indisponível</option>}{options}</select></label>
 <label>Indicador da comparação<select value={metric} onChange={e=>{setMetric(e.target.value as ComparableMetric);setTarget('');}}>{Object.entries(metrics).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>
 {comparison&&(comparison.status==='recorded-difference'?<p role="status">Diferença registada: {comparison.delta>0?'+':''}{fmt(comparison.delta)} {comparison.unit==='percentage-points'?'p.p.':comparison.unit} ({fmt(comparison.earlier)} → {fmt(comparison.later)}).</p>:<p role="status">{statuses[comparison.status]}</p>)}
 {goals&&<details><summary>Rever um objetivo de acompanhamento</summary><p>Referência numérica introduzida para esta consulta. Não altera o objetivo nem constitui uma prescrição.</p>
 <label>Objetivo atual<select value={goal} onChange={e=>{setGoal(e.target.value);setTarget('');}}><option value="">Escolher objetivo</option>{goal&&!g&&<option value={goal}>Versão anterior indisponível</option>}{goals.filter(x=>x.state==='active').map(x=><option value={goalKey(x)} key={goalKey(x)}>{x.title} · v{x.revision}</option>)}</select></label>
 {g&&<><label>Referência de comparação<select value={direction} onChange={e=>setDirection(e.target.value as typeof direction)}><option value="at-most">Até</option><option value="at-least">Pelo menos</option></select></label><label>Valor de referência · {metrics[metric]}<input inputMode="decimal" value={target} onChange={e=>setTarget(e.target.value)}/></label>
 {review&&<p role="status">{review.status==='review-only'?(review.observedMeetsReference?'O valor posterior está dentro da referência indicada.':'O valor posterior está fora da referência indicada.')+' O objetivo permanece em curso.':'Não há dados comparáveis suficientes para esta revisão.'}</p>}</>}
 </details>}{error&&<p role="alert">{error}</p>}</section>;
}
