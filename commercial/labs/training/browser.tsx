import {createRoot} from 'react-dom/client';
import {useState,useEffect,useRef,useMemo} from 'react';
import AssessmentContextWorkspace from '../../components/AssessmentContextWorkspace';
import AssessmentReviewPanel from '../../components/AssessmentReviewPanel';
import {parseAssessmentContextRead,type CurrentAssessmentEvidence} from '../../lib/assessment-context';
import type {Objective} from '../../lib/objectives';
import RecoveryWorkspace from '../../components/RecoveryWorkspace';
import DailyCareOverview from '../../components/DailyCareOverview';
import type {dailyCareContext} from '../../lib/daily-care-context';
import TrainingWorkspace from '../../components/TrainingWorkspace';
import type {TrainingTransport} from '../../lib/training-session';
const id=(n:number)=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const audience=location.pathname.endsWith('/student')?'student':'professional';
const endpoint='/fixture/'+audience;
async function request(path:string,signal:AbortSignal,command?:unknown){
 const r=await fetch(endpoint+path,{method:command?'POST':'GET',signal,headers:{'Content-Type':'application/json'},...(command?{body:JSON.stringify(command)}:{})});
 if(!r.ok)throw Error('Fixture unavailable');return r.json();
}
const transport:TrainingTransport={read:signal=>request('/read',signal),write:(command,signal)=>request('/write',signal,command)};
const scope={organizationId:id(10),clientId:id(100)};
function RecoveryFixture(){
 const [view,setView]=useState<ReturnType<typeof dailyCareContext>|null>(null),[status,setStatus]=useState('');
 const recoveryEndpoint='/fixture/recovery/'+audience;
 const [port]=useState(()=>({read:async(signal:AbortSignal)=>{const r=await fetch(recoveryEndpoint+'/read',{signal});if(!r.ok)throw Error('Fixture unavailable');return r.json();},write:async(command:unknown,signal:AbortSignal)=>{const r=await fetch(recoveryEndpoint+'/write',{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(command)});if(!r.ok)throw Error('Fixture unavailable');return r.json();}}));
 async function refresh(signal?:AbortSignal){setView(null);setStatus('A carregar contexto…');try{const r=await fetch(recoveryEndpoint+'/context',{signal});if(!r.ok)throw Error('Fixture unavailable');const v=await r.json();if(!signal?.aborted){setView(v);setStatus('');}}catch{if(!signal?.aborted)setStatus('Contexto indisponível.');}}
 useEffect(()=>{const c=new AbortController();void refresh(c.signal);return()=>c.abort();},[]);
 return <><p>Ensaio local — dados fictícios</p>{audience==='student'&&<RecoveryWorkspace identityKey="synthetic-student" scope={scope} studentUserId={id(4)} today="2026-12-09" day="2026-12-09" transport={port} recipient={{id:id(2),label:'Profissional fictício'}}/>}<button type="button" className="outline" onClick={()=>void refresh()}>Atualizar contexto diário</button><p role="status">{status}</p>{view&&<DailyCareOverview value={view}/>}</>;
}
function AssessmentFixture(){
 const today='2026-12-09',path='/fixture/assessment/',guard=useRef({dirty:false,pending:false}),generation=useRef(0);
 const [items,setItems]=useState<ReturnType<typeof parseAssessmentContextRead>[]>([]),[goals,setGoals]=useState<Pick<Objective,'id'|'organization_id'|'client_id'|'state'|'revision'|'title'>[]|undefined>(undefined),[selected,setSelected]=useState(''),[status,setStatus]=useState('');
 const [pending,setPending]=useState(false),[loaded,setLoaded]=useState(false);
 async function refresh(){const g=++generation.current;setLoaded(false);setItems([]);setGoals(undefined);setStatus('A carregar avaliações…');try{const r=await fetch(path+'list',{cache:'no-store'});if(!r.ok)throw Error();const v=await r.json();const rows=v.items.map((x:ReturnType<typeof parseAssessmentContextRead>)=>parseAssessmentContextRead(x,scope,today,x.parent.id));if(g!==generation.current)return;setItems(rows);setGoals(v.goals);setLoaded(true);setStatus('');}catch{if(g===generation.current)setStatus('Avaliações indisponíveis.');}}
 useEffect(()=>{void refresh();return()=>{generation.current++;};},[]);
 const transport=useMemo(()=>({read:async(signal:AbortSignal)=>{const r=await fetch(path+'read/'+selected,{signal});if(!r.ok)throw Error();return r.json();},write:async(command:unknown,signal:AbortSignal)=>{const r=await fetch(path+'write/'+selected,{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(command)});if(!r.ok)throw Error();return r.json();}}),[selected]);
 const evidence:CurrentAssessmentEvidence[]=items.flatMap(m=>m.context?[{parent:m.parent,context:m.context}]:[]);
 return <><p>Ensaio local — dados fictícios</p><section className="panel" aria-label="Avaliações de ensaio"><h2>Avaliações</h2><p role="status">{status}</p><label>Avaliação para documentar<select value={selected} disabled={pending||!loaded} onChange={e=>{if(guard.current.pending||guard.current.dirty&&!window.confirm('Descartar alterações do método?'))return;setSelected(e.target.value);}}><option value="">Escolher avaliação</option>{selected&&!items.some(m=>m.parent.id===selected)&&<option value={selected}>Avaliação em consulta</option>}{items.map(m=><option key={m.parent.id} value={m.parent.id}>{m.parent.assessed_on} · {m.parent.weight_kg} kg</option>)}</select></label></section>
 {selected&&<AssessmentContextWorkspace identityKey="synthetic-staff" scope={scope} assessmentId={selected} today={today} transport={transport} onGuardChange={g=>{guard.current=g;setPending(g.pending);}} onSaved={()=>void refresh()}/>}
 {loaded&&<AssessmentReviewPanel identityKey="synthetic-staff" scope={scope} today={today} evidence={evidence} goals={goals} hasMore={false}/>}</>;
}
const root=createRoot(document.getElementById('root')!);
if(location.pathname.startsWith('/assessment/'))root.render(<AssessmentFixture/>);else if(location.pathname.startsWith('/recovery/'))root.render(<RecoveryFixture/>);else root.render(<><p>Ensaio local — dados fictícios</p><TrainingWorkspace identityKey={'synthetic-'+audience} scope={{organizationId:id(10),clientId:id(100)}} planId={id(700)} audience={audience} today="2026-12-09" transport={transport} recipient={audience==='professional'?{id:id(4),label:'Aluno fictício'}:undefined}/></>);
