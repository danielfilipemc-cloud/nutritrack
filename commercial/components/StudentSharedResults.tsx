'use client';
import {useEffect,useMemo,useState} from 'react';
import {db} from '../lib/supabase';
import {createSharingPort,compositionFields,type SharedGoal,type SharedComposition} from '../lib/student-sharing';
import {objectiveStates} from '../lib/objectives';
import type {TrainingScope} from '../lib/training-contract';
export default function StudentSharedResults({scope,userId,today,enabled}:{scope:TrainingScope;userId:string;today:string;enabled:boolean}){
 const port=useMemo(()=>db?createSharingPort(db,scope,userId,today):null,[scope.organizationId,scope.clientId,userId,today]);
 const [data,setData]=useState<(SharedGoal|SharedComposition)[]|null>(null),[status,setStatus]=useState<'loading'|'ready'|'unavailable'>('loading'),[revision,setRevision]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();setData(null);setStatus('loading');
  if(!enabled)return()=>controller.abort();
  if(!port){setStatus('unavailable');return()=>controller.abort();}
  void port.student(controller.signal).then(v=>{if(!controller.signal.aborted){setData(v);setStatus('ready');}}).catch(()=>{if(!controller.signal.aborted)setStatus('unavailable');});
  return()=>controller.abort();
 },[port,enabled,revision]);
 if(!enabled)return null;
 const goals=data?.filter((x):x is SharedGoal=>x.kind==='goal')??[],composition=data?.filter((x):x is SharedComposition=>x.kind==='composition')??[];
 return <section className="panel" aria-label="Resultados partilhados"><h2>Objetivos e resultados partilhados</h2><p>Apenas as versões atualmente disponibilizadas pelo profissional. Alterações ou retirada da partilha podem tornar resultados indisponíveis.</p>
 <button type="button" className="outline" onClick={()=>{setData(null);setStatus('loading');setRevision(n=>n+1);}}>Atualizar resultados partilhados</button>
 {status==='loading'?<p role="status">A consultar resultados…</p>:status==='unavailable'?<p role="alert">Resultados partilhados indisponíveis.</p>:<>
 <section aria-label="Objetivos partilhados"><h3>Objetivos</h3>{!goals.length?<p>Sem objetivos partilhados.</p>:<ul>{goals.map(x=><li key={x.sourceId}><strong>{x.data.title}</strong> · {objectiveStates[x.data.state]}{Object.hasOwn(x.data,'due_on')&&<span> · {x.data.due_on?'Prazo: '+x.data.due_on:'Sem prazo definido'}</span>}</li>)}</ul>}</section>
 <section aria-label="Composição corporal partilhada"><h3>Composição corporal</h3>{!composition.length?<p>Sem resultados de composição partilhados.</p>:<ul>{composition.slice().sort((a,b)=>b.data.day.localeCompare(a.data.day)||a.sourceId.localeCompare(b.sourceId)).map(x=><li key={x.sourceId}><strong>{x.data.day} · {x.data.method.toUpperCase()}</strong><dl>{(Object.keys(compositionFields) as (keyof typeof compositionFields)[]).filter(k=>Object.hasOwn(x.data,k)).map(k=><div key={k}><dt>{compositionFields[k]}</dt><dd>{x.data[k]?.toLocaleString('pt-PT',{maximumFractionDigits:2})}</dd></div>)}</dl></li>)}</ul>}<p>Valores reportados pelo método indicado. Sem comparações automáticas entre protocolos, nem diagnóstico.</p></section>
 </>}
 </section>;
}
