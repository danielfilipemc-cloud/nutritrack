'use client';
import {useState} from 'react';
import {defaultExerciseFilters,exerciseRegions,equipmentGroups,skillGroups,filterExerciseLibrary,type ExerciseFilters,type Region,type EquipmentGroup,type SkillGroup} from '../lib/exercise-library';
import TrainingExerciseGuide from './TrainingExerciseGuide';
export function ExerciseFilterControls({value,onChange}:{value:ExerciseFilters;onChange:(v:ExerciseFilters)=>void}){
 return <div className="aura-exercise-filters">
 <label>Pesquisar exercício, músculo ou material<input type="search" maxLength={160} value={value.query} onChange={e=>onChange({...value,query:e.target.value})}/></label>
 <label>Região corporal<select aria-label="Região corporal" value={value.region} onChange={e=>onChange({...value,region:e.target.value as Region|''})}><option value="">Todas</option>{Object.entries(exerciseRegions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <label>Equipamento<select aria-label="Equipamento" value={value.equipment} onChange={e=>onChange({...value,equipment:e.target.value as EquipmentGroup|''})}><option value="">Todos</option>{Object.entries(equipmentGroups).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <label>Exigência técnica<select aria-label="Exigência técnica" value={value.skill} onChange={e=>onChange({...value,skill:e.target.value as SkillGroup|''})}><option value="">Todas</option>{Object.entries(skillGroups).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <button type="button" className="outline" onClick={()=>onChange(defaultExerciseFilters)}>Limpar filtros</button>
 </div>;
}
export default function ExerciseLibrary({exerciseIds}:{exerciseIds?:readonly string[]}){
 const [filters,setFilters]=useState<ExerciseFilters>(defaultExerciseFilters);
 const rows=filterExerciseLibrary(filters,exerciseIds);
 return <section className="panel aura-exercise-library" aria-label="Biblioteca de exercícios"><span className="eyebrow">AURA EXERCISE LIBRARY</span><h2>{exerciseIds===undefined?'Biblioteca de exercícios':'Exercícios do teu plano'}</h2><p>{exerciseIds===undefined?'Consulta os movimentos do catálogo atual antes de os escolheres na prescrição.':'Consulta as orientações dos exercícios do teu plano publicado. Qualquer alteração é definida pelo profissional.'}</p>
 <ExerciseFilterControls value={filters} onChange={setFilters}/>
 <p role="status">{rows.length} exercícios encontrados</p>
 <p className="aura-caption">A classificação descreve as exigências do movimento; não é uma avaliação da dificuldade ou adequação individual.</p>
 {rows.length===0?<p>Sem correspondências para estes filtros.</p>:<div className="aura-exercise-grid">{rows.map(e=><article key={e.id} className="aura-exercise-card"><h3>{e.name}</h3><p>{e.equipment} · {e.pattern}</p><p>{e.regions.map(r=>exerciseRegions[r]).join(' · ')} · {skillGroups[e.skill]}</p><p>{e.guide.muscles.join(', ')}</p><TrainingExerciseGuide exerciseId={e.id}/></article>)}</div>}
 </section>;
}
