'use client';
import {useState} from 'react';
import {useProfessional} from '../../../../lib/use-professional';
import ProfessionalShell from '../../../../components/ProfessionalShell';
import OrganizationSelect from '../../../../components/OrganizationSelect';
import CommercialNavigation from '../../../../components/CommercialNavigation';
import TenantBrand from '../../../../components/TenantBrand';
import RetentionProposalWorkspace from '../../../../components/RetentionProposalWorkspace';
import '../../business.css';
import '../lifecycle.css';
export default function RetentionProposalsRoute(){
 const {user,org,orgs,setOrg,status,refreshOrganizations}=useProfessional();
 const [guard,setGuard]=useState(false),member=orgs.find(o=>o.id===org);
 if(process.env.NEXT_PUBLIC_AURA_DATA_LIFECYCLE!=='1'||process.env.NEXT_PUBLIC_AURA_PRIVACY_REQUESTS!=='1'||process.env.NEXT_PUBLIC_AURA_BUSINESS_MANAGEMENT!=='1'||process.env.NEXT_PUBLIC_AURA_PRIVATE_PORTAL==='1')return <main className="shell" id="main-content"><h1>Propostas de conservação indisponíveis</h1><a href="/negocio">Voltar à gestão comercial</a></main>;
 return <ProfessionalShell title="Propostas de conservação" commercialOrg={member&&member.role==='owner'?org:undefined} context={<OrganizationSelect organizations={orgs} value={org} onChange={setOrg} disabled={guard}/>}>
 {user&&org&&member&&member.role==='owner'?<><TenantBrand key={user.id+':'+org} org={org} name={member.name} subtitle="Propostas de conservação"/><CommercialNavigation org={org} role={member.role}/><a className="outline link" href={'/negocio/privacidade?org='+encodeURIComponent(org)}>Voltar aos pedidos de privacidade</a><RetentionProposalWorkspace key={user.id+':'+org} org={org} userId={user.id} onBusy={setGuard}/></>:<section className="panel"><h1>Propostas de conservação</h1><p role="status">{user&&member?'Esta área é reservada ao proprietário do estabelecimento.':status}</p>{user?<button className="outline" onClick={refreshOrganizations}>Atualizar estabelecimentos</button>:<a href="/">Iniciar sessão</a>}</section>}
 </ProfessionalShell>;
}
