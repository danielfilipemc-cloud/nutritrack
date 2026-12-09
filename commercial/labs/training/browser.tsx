import {createRoot} from 'react-dom/client';
import {useState,useEffect} from 'react';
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
const root=createRoot(document.getElementById('root')!);
if(location.pathname.startsWith('/recovery/'))root.render(<RecoveryFixture/>);else root.render(<><p>Ensaio local — dados fictícios</p><TrainingWorkspace identityKey={'synthetic-'+audience} scope={{organizationId:id(10),clientId:id(100)}} planId={id(700)} audience={audience} today="2026-12-09" transport={transport} recipient={audience==='professional'?{id:id(4),label:'Aluno fictício'}:undefined}/></>);
