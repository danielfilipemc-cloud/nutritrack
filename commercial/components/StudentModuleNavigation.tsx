'use client';
import {studentNavigation,type StudentArea} from '../lib/experience-navigation';
export default function StudentModuleNavigation({tabs,area,onNavigate}:{tabs:readonly (readonly [StudentArea,string])[];area:StudentArea;onNavigate:(area:StudentArea)=>void}){
 if(process.env.NEXT_PUBLIC_AURA_EXPERIENCE!=='1')return <nav className="aura-nutrition-tabs" aria-label="Módulos do acompanhamento">{tabs.map(([v,label])=><button type="button" className="outline" key={v} aria-pressed={area===v} onClick={()=>onNavigate(v)}>{label}</button>)}</nav>;
 const groups=studentNavigation(tabs.map(([id])=>id));
 return <nav className="aura-experience-student" aria-label="Módulos do acompanhamento">{groups.map(g=><div className="aura-experience-group" key={g.id} role="group" aria-label={g.label}><p aria-hidden="true">{g.label}</p><div className="aura-experience-links">{g.items.map(i=><button type="button" className="outline aura-experience-link" key={i.id} aria-pressed={area===i.id} aria-label={i.label} onClick={()=>onNavigate(i.id)}><span><strong>{i.label}</strong><small>{i.description}</small></span></button>)}</div></div>)}</nav>;
}
