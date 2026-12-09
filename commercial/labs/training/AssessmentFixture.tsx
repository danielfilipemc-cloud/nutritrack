import {useState,useEffect,useRef,useMemo} from 'react';
import AssessmentContextWorkspace from '../../components/AssessmentContextWorkspace';
import AssessmentReviewPanel from '../../components/AssessmentReviewPanel';
import {parseAssessmentContextRead,type CurrentAssessmentEvidence} from '../../lib/assessment-context';
import type {Objective} from '../../lib/objectives';
const id=(n:number)=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const scope={organizationId:id(10),clientId:id(100)};
export default function AssessmentFixture(){
 const today='2026-12-09',path='/fixture/assessment/',guard=useRef({dirty:false,pending:false}),generation=useRef(0);
 const [items,setItems]=useState<ReturnType<typeof parseAssessmentContextRead>[]>([]),[goals,setGoals]=useState<Pick<Objective,'id'|'organization_id'|'client_id'|'state'|'revision'|'title'>[]|undefined>(undefined),[selected,setSelected]=useState(''),[status,setStatus]=useState('');
 const [pending,setPending]=useState(false),[loaded,setLoaded]=useState(false);
 async function refresh(){const g=++generation.current;setLoaded(false);setItems([]);setGoals(undefined);setStatus('A carregar avaliações…');try{const r=await fetch(path+'list',{cache:'no-store'});if(!r.ok)throw Error();const v=await r.json();const rows=v.items.map((x:ReturnType<typeof parseAssessmentContextRead>)=>parseAssessmentContextRead(x,scope,today,x.parent.id));if(g!==generation.current)return;setItems(rows);setGoals(v.goals);setLoaded(true);setStatus('');}catch{if(g===generation.current)setStatus('Avaliações indisponíveis.');}}
 useEffect(()=>{void refresh();return()=>{generation.current++;};},[]);
 const transport=useMemo(()=>({read:async(signal:AbortSignal)=>{const r=await fetch(path+'read/'+selected,{signal});if(!r.ok)throw Error();return r.json();},write:async(command:unknown,signal:AbortSignal)=>{const r=await fetch(path+'write/'+selected,{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(command)});if(!r.ok)throw Error();return r.json();}}),[selected]);
 const evidence:CurrentAssessmentEvidence[]=items.flatMap(m=>m.context?[{parent:m.parent,context:m.context}]:[]);
 return <><section className="panel" aria-label="Avaliações de ensaio"><h2>Avaliações</h2><p role="status">{status}</p><label>Avaliação para documentar<select value={selected} disabled={pending||!loaded} onChange={e=>{if(guard.current.pending||guard.current.dirty&&!window.confirm('Descartar alterações do método?'))return;setSelected(e.target.value);}}><option value="">Escolher avaliação</option>{selected&&!items.some(m=>m.parent.id===selected)&&<option value={selected}>Avaliação em consulta</option>}{items.map(m=><option key={m.parent.id} value={m.parent.id}>{m.parent.assessed_on} · {m.parent.weight_kg} kg</option>)}</select></label></section>
 {selected&&<AssessmentContextWorkspace identityKey="synthetic-staff" scope={scope} assessmentId={selected} today={today} transport={transport} onGuardChange={g=>{guard.current=g;setPending(g.pending);}} onSaved={()=>void refresh()}/>}
 {loaded&&<AssessmentReviewPanel identityKey="synthetic-staff" scope={scope} today={today} evidence={evidence} goals={goals} hasMore={false}/>}</>;
}
