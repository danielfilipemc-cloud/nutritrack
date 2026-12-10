'use client';
import {useState} from 'react';
import {useProfessional} from '../../../lib/use-professional';
import ProfessionalShell from '../../../components/ProfessionalShell';
import OrganizationSelect from '../../../components/OrganizationSelect';
import CommercialNavigation from '../../../components/CommercialNavigation';
import TenantBrand from '../../../components/TenantBrand';
import PrivacyCasesWorkspace from '../../../components/PrivacyCasesWorkspace';
import '../business.css';
import './lifecycle.css';
export default function PrivacyRequestsRoute(){
 const {user,org,orgs,setOrg,status,refreshOrganizations}=useProfessional();
 const [guard,setGuard]=useState(false),member=orgs.find(o=>o.id===org);
 if(process.env.NEXT_PUBLIC_AURA_PRIVACY_REQUESTS!=='1'||process.env.NEXT_PUBLIC_AURA_BUSINESS_MANAGEMENT!=='1'||process.env.NEXT_PUBLIC_AURA_PRIVATE_PORTAL==='1')return <main className="shell" id="main-content"><h1>Pedidos de privacidade indisponíveis</h1><a href="/negocio">Voltar à gestão comercial</a></main>;
 return <ProfessionalShell title="Pedidos de privacidade" commercialOrg={member&&member.role==='owner'?org:undefined} context={<OrganizationSelect organizations={orgs} value={org} onChange={setOrg} disabled={guard}/>}>
 {user&&org&&member&&member.role==='owner'?<><TenantBrand key={user.id+':'+org} org={org} name={member.name} subtitle="Pedidos de privacidade"/><CommercialNavigation org={org} role={member.role}/>{process.env.NEXT_PUBLIC_AURA_DATA_LIFECYCLE==='1'&&<a className="outline link" href={'/negocio/privacidade/conservacao?org='+encodeURIComponent(org)}>Propostas de conservação</a>}<PrivacyCasesWorkspace key={user.id+':'+org} org={org} userId={user.id} onBusy={setGuard}/></>:<section className="panel"><h1>Pedidos de privacidade</h1><p role="status">{user&&member?'Esta área é reservada ao proprietário do estabelecimento.':status}</p>{user?<button className="outline" onClick={refreshOrganizations}>Atualizar estabelecimentos</button>:<a href="/">Iniciar sessão</a>}</section>}
 </ProfessionalShell>;
}
