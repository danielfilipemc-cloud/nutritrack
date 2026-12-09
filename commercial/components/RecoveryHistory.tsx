'use client';
import {recoveryFields,type RecoveryField,recoveryWindow} from '../lib/recovery-contract';
export type RecoveryHistoryProjection=ReturnType<typeof recoveryWindow>;
const duration=(m:number|null)=>m===null?'Sem informação':Math.floor(m/60)+' h '+String(m%60).padStart(2,'0')+' min';
/** Read-only view of independently authorized personal current-day records. */
export default function RecoveryHistory({value}:{value:RecoveryHistoryProjection}){
 return <section aria-label="Histórico pessoal de recuperação"><h3>Últimos {value.days} dias</h3>
 <p>{value.start} a {value.end} · {value.reportedDays}/{value.days} dias com registo.</p>
 <p>As médias usam apenas os dias em que indicaste cada duração. Dias sem registo não contam como zero.</p>
 <dl><dt>Sono principal — média registada</dt><dd>{duration(value.sleep.averageMinutes)} ({value.sleep.reported}/{value.days} dias)</dd><dt>Sestas — média registada</dt><dd>{duration(value.naps.averageMinutes)} ({value.naps.reported}/{value.days} dias)</dd></dl>
 <details><summary>Perceções registadas</summary>{(Object.keys(recoveryFields) as RecoveryField[]).map(k=><section key={k}><h4>{recoveryFields[k].label}</h4><p>{value.distributions[k].reported}/{value.days} dias com resposta.</p><ul>{recoveryFields[k].anchors.map((a,i)=><li key={a}>{a}: {value.distributions[k].counts[i]}</li>)}</ul></section>)}</details>
 <details><summary>Consultar registos diários</summary>{value.entries.length===0?<p>Sem registos no período.</p>:value.entries.map(({body:r})=><article key={r.day}><h4>{r.day}</h4><p>Sono: {duration(r.sleepMinutes)} · Sestas: {duration(r.napMinutes)}</p><ul>{(Object.keys(recoveryFields) as RecoveryField[]).map(k=><li key={k}>{recoveryFields[k].label}: {r[k]===null?'Sem informação':recoveryFields[k].anchors[r[k]!-1]}</li>)}</ul></article>)}</details>
 <p>Estes registos são descritivos. Não calculam aptidão para treinar ou recuperação clínica.</p></section>;
}
