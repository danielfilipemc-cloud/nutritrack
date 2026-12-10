'use client';
import {useProfessional} from '../../lib/use-professional';
import ProfessionalShell from '../../components/ProfessionalShell';
import OrganizationSelect from '../../components/OrganizationSelect';
import ExerciseLibrary from '../../components/ExerciseLibrary';
import '../training.css';
export default function ExerciseLibraryRoute(){
 const {user,org,orgs,setOrg,status,refreshOrganizations}=useProfessional();
 if(process.env.NEXT_PUBLIC_AURA_EXERCISE_LIBRARY!=='1'||process.env.NEXT_PUBLIC_AURA_PRIVATE_PORTAL==='1')return <main className="shell" id="main-content"><h1>Biblioteca indisponível</h1><a href="/">Voltar à visão geral</a></main>;
 return <ProfessionalShell title="Biblioteca de exercícios" context={<OrganizationSelect organizations={orgs} value={org} onChange={setOrg}/>}>
 {user&&org?<ExerciseLibrary key={user.id+':'+org}/>:<section className="panel"><h1>Biblioteca de exercícios</h1><p role="status">{status}</p>{user?<button className="outline" onClick={refreshOrganizations}>Atualizar estabelecimentos</button>:<a href="/">Iniciar sessão</a>}</section>}
 </ProfessionalShell>;
}
