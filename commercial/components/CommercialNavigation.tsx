'use client';
import {usePathname} from 'next/navigation';
import AuraIcon from './AuraIcon';
import {commercialNavigation} from '../lib/experience-navigation';
const flags={business:process.env.NEXT_PUBLIC_AURA_BUSINESS_MANAGEMENT==='1',finance:process.env.NEXT_PUBLIC_AURA_FINANCE==='1',crm:process.env.NEXT_PUBLIC_AURA_CRM==='1',analytics:process.env.NEXT_PUBLIC_AURA_ANALYTICS==='1',privatePortal:process.env.NEXT_PUBLIC_AURA_PRIVATE_PORTAL==='1'};
export default function CommercialNavigation({org,role}:{org:string;role:string}){
 const path=usePathname(),items=commercialNavigation(flags,role,org);
 if(process.env.NEXT_PUBLIC_AURA_EXPERIENCE!=='1'||!items.length)return null;
 return <nav className="aura-experience-commercial" aria-label="Módulos de gestão comercial"><div className="aura-experience-nav-heading"><span className="eyebrow">AURA BUSINESS</span><span>{role==='owner'?'Gestão do estabelecimento':'Consulta administrativa'}</span></div><div className="aura-experience-links">{items.map(i=><a key={i.id} className="aura-experience-link" href={i.href} aria-current={path===i.path?'page':undefined}><AuraIcon name={i.id==='crm'?'students':i.id==='analytics'?'evolution':i.id==='finance'?'assessment':'overview'}/><span><strong>{i.label}</strong><small>{i.description}</small></span></a>)}</div></nav>;
}
