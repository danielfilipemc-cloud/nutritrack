'use client';
import ExerciseSchematic from './ExerciseSchematic';
import {exerciseGuide,exerciseAlternatives} from '../lib/training-guidance';
export default function TrainingExerciseGuide({exerciseId,onAlternative}:{exerciseId:string;onAlternative?:(id:string)=>void}){
 const g=exerciseGuide(exerciseId),alternatives=exerciseAlternatives(exerciseId);
 return <details><summary>Movimento e orientação</summary>
 {process.env.NEXT_PUBLIC_AURA_EXERCISE_LIBRARY==='1'&&<ExerciseSchematic exerciseId={exerciseId}/>}
 <p>{g.setup}</p><p>{g.cue}</p>
 <dl><dt>Ações articulares</dt><dd>{g.actions}</dd><dt>Músculos envolvidos (exemplos)</dt><dd>{g.muscles.join(', ')}</dd><dt>O que pode alterar a execução</dt><dd>{g.variables}</dd></dl>
 <p>Orientação geral; respeita o plano individual. Se surgir dor nova ou aguda, interrompe e procura orientação adequada.</p>
 {onAlternative&&alternatives.length>0&&<><h4>Alternativas a avaliar pelo profissional</h4><p>Não são equivalentes. Revê a amplitude, a carga e os objetivos antes de escolher.</p>{alternatives.map(a=><div key={a.exercise.id}><p>{a.exercise.name}: {a.reason}</p><button type="button" className="outline" onClick={()=>onAlternative(a.exercise.id)}>Escolher {a.exercise.name}</button></div>)}</>}
 <details><summary>Referências de anatomia e movimento</summary><p>Ficha editorial {g.guideVersion}. Não é uma avaliação clínica ou medição de ativação muscular.</p><ul>{g.references.map(r=><li key={r.key}><a href={r.url} target="_blank" rel="noreferrer">{r.key==='exercises'?'NASM — biblioteca de exercícios':'OpenStax — anatomia e movimento'}</a></li>)}</ul></details>
 </details>;
}
