'use client';
import {useProfessional} from '../../../lib/use-professional';
import ProfessionalShell from '../../../components/ProfessionalShell';
import OrganizationSelect from '../../../components/OrganizationSelect';
import CommercialNavigation from '../../../components/CommercialNavigation';
import TenantBrand from '../../../components/TenantBrand';
import AnalyticsWorkspace from '../../../components/AnalyticsWorkspace';
import '../business.css';
import './analytics.css';
export default function AnalyticsRoute(){
 const {user,org,orgs,setOrg,status,refreshOrganizations}=useProfessional();
 const member=orgs.find(o=>o.id===org);
 if(process.env.NEXT_PUBLIC_AURA_ANALYTICS!=='1'||process.env.NEXT_PUBLIC_AURA_CRM!=='1'||process.env.NEXT_PUBLIC_AURA_FINANCE!=='1'||process.env.NEXT_PUBLIC_AURA_BUSINESS_MANAGEMENT!=='1'||process.env.NEXT_PUBLIC_AURA_PRIVATE_PORTAL==='1')return <main className="shell" id="main-content"><h1>Indicadores indisponíveis</h1><a href="/negocio">Voltar à gestão comercial</a></main>;
 return <ProfessionalShell title="Indicadores" commercialOrg={member&&(member.role==='owner'||member.role==='admin')?org:undefined} context={<OrganizationSelect organizations={orgs} value={org} onChange={setOrg}/>}>
 {user&&org&&member&&(member.role==='owner'||member.role==='admin')?<><TenantBrand key={user.id+':'+org} org={org} name={member.name} subtitle="Indicadores"/><CommercialNavigation org={org} role={member.role}/><AnalyticsWorkspace key={user.id+':'+org} org={org} userId={user.id}/></>:<section className="panel"><h1>Indicadores</h1><p role="status">{user&&member?'Esta área é reservada à gestão comercial do estabelecimento.':status}</p>{user?<button className="outline" onClick={refreshOrganizations}>Atualizar estabelecimentos</button>:<a href="/">Iniciar sessão</a>}</section>}
 </ProfessionalShell>;
}
