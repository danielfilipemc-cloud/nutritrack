'use client';
import {useState} from 'react';
import {useProfessional} from '../../lib/use-professional';
import ProfessionalShell from '../../components/ProfessionalShell';
import OrganizationSelect from '../../components/OrganizationSelect';
import CommercialNavigation from '../../components/CommercialNavigation';
import TenantBrand from '../../components/TenantBrand';
import BusinessWorkspace from '../../components/BusinessWorkspace';
import './business.css';
export default function BusinessRoute(){
 const {user,org,orgs,setOrg,status,refreshOrganizations}=useProfessional();
 const [guard,setGuard]=useState(false),member=orgs.find(o=>o.id===org);
 if(process.env.NEXT_PUBLIC_AURA_BUSINESS_MANAGEMENT!=='1'||process.env.NEXT_PUBLIC_AURA_PRIVATE_PORTAL==='1')return <main className="shell" id="main-content"><h1>Gestão comercial indisponível</h1><a href="/">Voltar à visão geral</a></main>;
 return <ProfessionalShell title="Gestão comercial" context={<OrganizationSelect organizations={orgs} value={org} onChange={setOrg} disabled={guard}/>}>
 {user&&org&&member&&(member.role==='owner'||member.role==='admin')?<><TenantBrand key={user.id+':'+org} org={org} name={member.name} subtitle="Gestão comercial"/><CommercialNavigation org={org} role={member.role}/>{member.role==='owner'&&process.env.NEXT_PUBLIC_AURA_PRIVACY_REQUESTS==='1'&&<a className="outline link" href={'/negocio/privacidade?org='+encodeURIComponent(org)}>Pedidos de privacidade</a>}<BusinessWorkspace key={user.id+':'+org} org={org} userId={user.id} onBusy={setGuard}/></>:<section className="panel"><h1>Gestão comercial</h1><p role="status">{user&&member?'Esta área é reservada à gestão do estabelecimento.':status}</p>{user?<button className="outline" onClick={refreshOrganizations}>Atualizar estabelecimentos</button>:<a href="/">Iniciar sessão</a>}</section>}
 </ProfessionalShell>;
}
