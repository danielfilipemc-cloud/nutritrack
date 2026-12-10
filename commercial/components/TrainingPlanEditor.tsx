'use client';
import {useState,type FormEvent} from 'react';
import {trainingExercise,type TrainingMode} from '../lib/training-catalog';
import {ExerciseFilterControls} from './ExerciseLibrary';
import {defaultExerciseFilters,filterExerciseLibrary,type ExerciseFilters} from '../lib/exercise-library';
import {searchTrainingExercises} from '../lib/training-guidance';
import TrainingExerciseGuide from './TrainingExerciseGuide';
import {changeExercise,draftTrainingPlan,newPosition,newBlock,newSession,type PlanDraft,type PositionDraft,type BlockDraft} from '../lib/training-editor';
import type {TrainingPlanV1,TrainingScope} from '../lib/training-contract';
type Props={value:PlanDraft;scope:TrainingScope;planId:string;revision:number;disabled?:boolean;onChange:(draft:PlanDraft)=>void;onPrepare:(plan:TrainingPlanV1)=>void};
const id=()=>globalThis.crypto.randomUUID();
const allowRemove=()=>window.confirm('Remover esta parte do rascunho?');
const units:Record<TrainingMode,string>={reps:'repetições',seconds:'segundos'};
function PositionEditor({value,onChange}:{value:PositionDraft;onChange:(v:PositionDraft)=>void}){
 const [query,setQuery]=useState(''),[filters,setFilters]=useState<ExerciseFilters>(defaultExerciseFilters);
 const libraryEnabled=process.env.NEXT_PUBLIC_AURA_EXERCISE_LIBRARY==='1';
 const e=value.exerciseId?trainingExercise(value.exerciseId):null;
 const matches=libraryEnabled?filterExerciseLibrary(filters):searchTrainingExercises(query),options=e&&!matches.some(x=>x.id===e.id)?[e,...matches]:matches;
 const patch=(p:Partial<PositionDraft>)=>onChange({...value,...p});
 const change=(next:string)=>{if(next!==value.exerciseId&&[value.min,value.max,value.loadKg,value.rir].some(Boolean)&&!window.confirm('Mudar de exercício limpa os objetivos e carga desta posição. Continuar?'))return;onChange(changeExercise(value,next));};
 return <div>
 {libraryEnabled?<ExerciseFilterControls value={filters} onChange={setFilters}/>:<label>Pesquisar exercício, músculo ou material<input type="search" value={query} onChange={ev=>setQuery(ev.target.value)}/></label>}
 {matches.length===0&&<p>Sem correspondências. O exercício já escolhido mantém-se.</p>}
 <label>Exercício<select aria-label="Exercício" required value={value.exerciseId} onChange={ev=>change(ev.target.value)}><option value="">Escolher exercício</option>{options.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
 {e&&<><p>{e.equipment} · {e.pattern}</p><TrainingExerciseGuide exerciseId={e.id} onAlternative={next=>{change(next);setQuery('');setFilters(defaultExerciseFilters);}}/><label>Unidade<select required value={value.mode} onChange={ev=>{const mode=ev.target.value as PositionDraft['mode'];if(mode===value.mode)return;if([value.min,value.max,value.rir].some(Boolean)&&!window.confirm('Mudar a unidade limpa o intervalo e o RIR. Continuar?'))return;patch({mode,min:'',max:'',rir:''});}}><option value="">Escolher unidade</option>{e.modes.map(m=><option key={m} value={m}>{units[m]}</option>)}</select></label>
 <label>Contagem<select required value={value.counting} onChange={ev=>{const counting=ev.target.value as PositionDraft['counting'];if(counting===value.counting)return;if([value.min,value.max,value.loadKg,value.rir].some(Boolean)&&!window.confirm('Mudar a contagem limpa os objetivos e carga. Continuar?'))return;patch({counting,min:'',max:'',loadKg:'',rir:''});}}><option value="">Escolher contagem</option>{e.sides.map(s=><option key={s} value={s}>{s==='total'?'Total':'Por lado'}</option>)}</select></label>
 <div className="columns"><label>Mínimo<input required inputMode="numeric" value={value.min} onChange={ev=>patch({min:ev.target.value})}/></label><label>Máximo<input required inputMode="numeric" value={value.max} onChange={ev=>patch({max:ev.target.value})}/></label></div>
 {e.load==='external-total-kg'&&<label>Carga externa total (kg), opcional<input inputMode="decimal" value={value.loadKg} onChange={ev=>patch({loadKg:ev.target.value})}/></label>}
 {value.mode==='reps'&&<label>Repetições em reserva (RIR), opcional<input inputMode="numeric" value={value.rir} onChange={ev=>patch({rir:ev.target.value})}/></label>}</>}
 </div>;
}
/** Controlled editor. No network, publication or implicit save. The host must
 * bind an authenticated transport, draft guards and receipt reconciliation. */
export default function TrainingPlanEditor({value,scope,planId,revision,disabled=false,onChange,onPrepare}:Props){
 const [error,setError]=useState('');
 const patch=(p:Partial<PlanDraft>)=>{setError('');onChange({...value,...p});};
 const session=(si:number,p:Partial<PlanDraft['sessions'][number]>)=>patch({sessions:value.sessions.map((s,i)=>i===si?{...s,...p}:s)});
 const block=(si:number,bi:number,p:Partial<BlockDraft>)=>session(si,{blocks:value.sessions[si].blocks.map((b,i)=>i===bi?{...b,...p}:b)});
 function submit(e:FormEvent){e.preventDefault();if(disabled)return;try{const result=draftTrainingPlan(value,scope,planId,revision);setError('');onPrepare(result);}catch(e){setError(e instanceof Error?e.message:'Revê o rascunho.');}}
 return <form aria-label="Editor de plano de treino" onSubmit={submit}><fieldset disabled={disabled}><legend>Preparar plano</legend>
 <label>Título do plano<input required minLength={2} maxLength={120} value={value.title} onChange={e=>patch({title:e.target.value})}/></label>
 <div className="columns"><label>Início<input type="date" required value={value.from} onChange={e=>patch({from:e.target.value})}/></label><label>Fim<input type="date" required value={value.to} onChange={e=>patch({to:e.target.value})}/></label></div>
 <p>Define os objetivos para este aluno. Não existem cargas ou repetições recomendadas automaticamente.</p>
 {value.sessions.map((s,si)=><fieldset key={s.id}><legend>Sessão {si+1}</legend><label>Nome da sessão<input aria-label="Nome da sessão" required maxLength={80} value={s.title} onChange={e=>session(si,{title:e.target.value})}/></label>
 {s.blocks.map((b,bi)=><fieldset key={b.id}><legend>Bloco {bi+1}</legend><label>Nome do bloco<input aria-label="Nome do bloco" required maxLength={80} value={b.title} onChange={e=>block(si,bi,{title:e.target.value})}/></label>
 <label>Formato<select value={b.kind} onChange={e=>{const kind=e.target.value as BlockDraft['kind'];if(kind==='single'&&b.items.length>1){setError('Remove primeiro as outras posições para converter em exercício individual.');return;}block(si,bi,{kind});}}><option value="single">Exercício individual</option><option value="circuit">Circuito</option></select></label>
 <div className="columns"><label>{b.kind==='single'?'Séries':'Rondas'}<input required inputMode="numeric" value={b.rounds} onChange={e=>block(si,bi,{rounds:e.target.value})}/></label><label>Descanso após {b.kind==='single'?'série':'ronda'} (s)<input required inputMode="numeric" value={b.restSeconds} onChange={e=>block(si,bi,{restSeconds:e.target.value})}/></label></div>
 {b.items.map((p,pi)=><fieldset key={p.id}><legend>Posição {pi+1}</legend><PositionEditor value={p} onChange={v=>block(si,bi,{items:b.items.map((x,i)=>i===pi?v:x)})}/>{b.items.length>1&&<button type="button" className="outline" onClick={()=>{if(allowRemove())block(si,bi,{items:b.items.filter((_,i)=>i!==pi)});}}>Remover posição {pi+1}</button>}</fieldset>)}
 {b.kind==='circuit'&&<button type="button" className="outline" disabled={b.items.length>=6} onClick={()=>block(si,bi,{items:[...b.items,newPosition(id())]})}>Adicionar posição</button>}
 <button type="button" className="outline" onClick={()=>{if(allowRemove())session(si,{blocks:s.blocks.filter((_,i)=>i!==bi)});}}>Remover bloco {bi+1}</button></fieldset>)}
 <button type="button" className="outline" disabled={s.blocks.length>=8} onClick={()=>session(si,{blocks:[...s.blocks,newBlock(id(),id())]})}>Adicionar bloco</button>
 <button type="button" className="outline" onClick={()=>{if(allowRemove())patch({sessions:value.sessions.filter((_,i)=>i!==si)});}}>Remover sessão {si+1}</button></fieldset>)}
 <button type="button" className="outline" disabled={value.sessions.length>=6} onClick={()=>patch({sessions:[...value.sessions,newSession(id(),id(),id())]})}>Adicionar sessão</button>
 {error&&<p role="alert">{error}</p>}<button disabled={disabled}>Validar rascunho</button><p>Validar não publica nem guarda o plano.</p></fieldset></form>;
}
