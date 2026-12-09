import {createRoot} from 'react-dom/client';
import TrainingWorkspace from '../../components/TrainingWorkspace';
import AssessmentFixture from './AssessmentFixture';
import PersonalEvolution from '../../components/PersonalEvolution';
import type {EvolutionPeriod} from '../../lib/personal-evolution';
import PersonalOverview from '../../components/PersonalOverview';
import RecoveryWorkspace from '../../components/RecoveryWorkspace';
import type {RecoveryTransport} from '../../lib/recovery-session';
import type {TrainingTransport} from '../../lib/training-session';
const id=(n:number)=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const professionalAssessment=location.pathname==='/assessment/professional';
const recovery=location.pathname==='/recovery';
const overview=location.pathname==='/overview';
const evolution=location.pathname==='/evolution';
const audience=location.pathname==='/student'||recovery||overview||evolution?'student':'professional';
const endpoint='/fixture/'+audience;
async function request(path:string,signal:AbortSignal,command?:unknown){
 const r=await fetch(endpoint+path,{method:command?'POST':'GET',signal,headers:{'Content-Type':'application/json'},...(command?{body:JSON.stringify(command)}:{})});
 if(!r.ok)throw Error('Fixture unavailable');return r.json();
}
const transport:TrainingTransport={read:signal=>request('/read',signal),write:(command,signal)=>request('/write',signal,command)};
const scope={organizationId:id(10),clientId:id(100)};
const recoveryPort:RecoveryTransport={
 readDay:async(day,signal)=>{const r=await fetch('/fixture/recovery/day?day='+encodeURIComponent(day),{signal});if(!r.ok)throw Error('Fixture unavailable');return r.json();},
 readWindow:async(day,days,signal)=>{const r=await fetch('/fixture/recovery/window?day='+encodeURIComponent(day)+'&days='+days,{signal});if(!r.ok)throw Error('Fixture unavailable');return r.json();},
 write:async(command,signal)=>{const r=await fetch('/fixture/recovery/write',{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(command)});if(!r.ok)throw Error('Fixture unavailable');return r.json();}
};
async function nutritionRead(day:string,signal:AbortSignal){
 const r=await fetch('/fixture/nutrition/day?day='+encodeURIComponent(day),{signal});if(!r.ok)throw Error('Fixture unavailable');return r.json();
}
async function assessmentRead(signal:AbortSignal){
 const r=await fetch('/fixture/assessment/published',{signal});if(!r.ok)throw Error('Fixture unavailable');return r.json();
}
async function nutritionRangeRead(days:EvolutionPeriod,signal:AbortSignal){
 const r=await fetch('/fixture/nutrition/range?days='+days,{signal});if(!r.ok)throw Error('Fixture unavailable');return r.json();
}
createRoot(document.getElementById('root')!).render(<><p>Ensaio local — dados fictícios</p>{audience==='student'&&<nav aria-label="Acompanhamento pessoal"><a href="/overview" aria-current={overview?"page":undefined}>Resumo</a> · <a href="/student" aria-current={recovery||overview||evolution?undefined:"page"}>Treino</a> · <a href="/recovery" aria-current={recovery?"page":undefined}>Recuperação</a> · <a href="/evolution" aria-current={evolution?"page":undefined}>Evolução</a></nav>}{audience==='professional'&&<nav aria-label="Acompanhamento profissional"><a href="/professional" aria-current={professionalAssessment?undefined:'page'}>Treino profissional</a> · <a href="/assessment/professional" aria-current={professionalAssessment?'page':undefined}>Avaliações profissionais</a></nav>}{professionalAssessment?<AssessmentFixture/>:evolution?<PersonalEvolution identityKey="synthetic-student" scope={scope} today="2026-12-09" planId={id(700)} trainingRead={transport.read} recoveryRead={recoveryPort.readWindow} nutritionRangeRead={nutritionRangeRead} assessmentRead={assessmentRead}/>:overview?<PersonalOverview identityKey="synthetic-student" scope={scope} today="2026-12-09" planId={id(700)} trainingRead={transport.read} recoveryRead={recoveryPort.readWindow} nutritionRead={nutritionRead} assessmentRead={assessmentRead} links={{training:"/student",recovery:"/recovery"}}/>:recovery?<RecoveryWorkspace identityKey="synthetic-student" scope={scope} today="2026-12-09" transport={recoveryPort} training={{planId:id(700),read:transport.read}}/>:<TrainingWorkspace identityKey={'synthetic-'+audience} scope={scope} planId={id(700)} audience={audience} today="2026-12-09" transport={transport} recipient={audience==='professional'?{id:id(4),label:'Aluno fictício'}:undefined}/>}</>);
