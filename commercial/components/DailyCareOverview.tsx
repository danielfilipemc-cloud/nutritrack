'use client';
import type {dailyCareContext} from '../lib/daily-care-context';
const level={low:'Baixo',medium:'Moderado',high:'Elevado'} as const;
const quality={poor:'Fraca',fair:'Razoável',good:'Boa'} as const;
/** Read-only view. Receives only the minimized composition, never raw notes,
 * receipts, identities of professionals or records from unauthorized sources. */
export default function DailyCareOverview({value}:{value:ReturnType<typeof dailyCareContext>}){
 const r=value.recovery?.answers;
 return <section className="panel" aria-label="Contexto diário de acompanhamento"><h2>Acompanhamento · {value.day}</h2><p>Dados do mesmo dia, de fontes distintas. Não significam uma relação de causa e efeito.</p>
 <h3>Treino</h3>{value.training?<><p>{value.training.recordedExecutions} {value.training.recordedExecutions===1?'registo':'registos'} · {value.training.executionsWithPerformedResults} com resultados realizados · {value.training.performedSlots} séries/lados realizados.</p><p>Publicação {value.training.publicationRevision}. Apenas registos carregados{value.training.hasMore?' (histórico limitado)':''}.</p></>:<p>{value.coverage.training==='not-provided'?'Fonte não disponibilizada.':'Sem registos da publicação ativa neste dia, entre os carregados.'}</p>}
 <h3>Avaliação física</h3>{value.assessment?<>{value.assessment.records.length?value.assessment.records.map((a,i)=><p key={i}>{[a.weight_kg===null?null:a.weight_kg+' kg',a.height_cm===null?null:'Altura '+a.height_cm+' cm',a.waist_cm===null?null:'Cintura '+a.waist_cm+' cm'].filter(Boolean).join(' · ')}</p>):<p>Sem medições atuais carregadas para este dia.</p>}{value.assessment.more&&<p>Janela de avaliações incompleta.</p>}</>:<p>Fonte não disponibilizada.</p>}
 <h3>Recuperação</h3>{r?<dl><dt>Sono estimado</dt><dd>{r.sleepMinutes===null?'Sem resposta':Math.floor(r.sleepMinutes/60)+' h '+r.sleepMinutes%60+' min'}</dd><dt>Qualidade do sono</dt><dd>{r.sleepQuality===null?'Sem resposta':quality[r.sleepQuality]}</dd><dt>Fadiga sentida</dt><dd>{r.fatigue===null?'Sem resposta':level[r.fatigue]}</dd><dt>Desconforto muscular</dt><dd>{r.soreness===null?'Sem resposta':level[r.soreness]}</dd><dt>Stress sentido</dt><dd>{r.stress===null?'Sem resposta':level[r.stress]}</dd></dl>:<p>{value.coverage.recovery==='not-provided'?'Fonte não disponibilizada.':'Sem respostas disponíveis neste contexto.'}</p>}
 <p>Autorrelatos e medições registadas, sem diagnóstico, pontuação de recuperação ou ajuste automático do treino.</p></section>;
}
