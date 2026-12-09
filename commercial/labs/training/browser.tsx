import {createRoot} from 'react-dom/client';
import TrainingWorkspace from '../../components/TrainingWorkspace';
import type {TrainingTransport} from '../../lib/training-session';
const id=(n:number)=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const audience=location.pathname==='/student'?'student':'professional';
const endpoint='/fixture/'+audience;
async function request(path:string,signal:AbortSignal,command?:unknown){
 const r=await fetch(endpoint+path,{method:command?'POST':'GET',signal,headers:{'Content-Type':'application/json'},...(command?{body:JSON.stringify(command)}:{})});
 if(!r.ok)throw Error('Fixture unavailable');return r.json();
}
const transport:TrainingTransport={read:signal=>request('/read',signal),write:(command,signal)=>request('/write',signal,command)};
createRoot(document.getElementById('root')!).render(<><p>Ensaio local — dados fictícios</p><TrainingWorkspace identityKey={'synthetic-'+audience} scope={{organizationId:id(10),clientId:id(100)}} planId={id(700)} audience={audience} today="2026-12-09" transport={transport} recipient={audience==='professional'?{id:id(4),label:'Aluno fictício'}:undefined}/></>);
