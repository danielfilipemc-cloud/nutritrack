'use client';
import {useProfessional} from '../../lib/use-professional';
import ProfessionalShell from '../../components/ProfessionalShell';
import OrganizationSelect from '../../components/OrganizationSelect';
import TenantBrand from '../../components/TenantBrand';
import Professional360 from '../../components/Professional360';
import './professional-360.css';
export default function Professional360Route(){
 const {user,org,orgs,setOrg,status,refreshOrganizations}=useProfessional();
 if(process.env.NEXT_PUBLIC_AURA_PROFESSIONAL_360!=='1'||process.env.NEXT_PUBLIC_AURA_PRIVATE_PORTAL==='1')return <main className="shell" id="main-content"><h1>AURA 360 indisponível</h1><a href="/">Voltar à visão geral</a></main>;
 return <ProfessionalShell title="AURA Professional 360" context={<OrganizationSelect organizations={orgs} value={org} onChange={setOrg}/>}>
 {user&&org?<><TenantBrand key={user.id+':'+org} org={org} name={orgs.find(o=>o.id===org)?.name||'AURA'} subtitle="Acompanhamento profissional"/><Professional360 key={user.id+':'+org} org={org} userId={user.id}/></>:<section className="panel"><h1>AURA Professional 360</h1><p role="status">{status}</p>{user?<button className="outline" onClick={refreshOrganizations}>Atualizar estabelecimentos</button>:<a href="/">Iniciar sessão</a>}</section>}
 </ProfessionalShell>;
}
