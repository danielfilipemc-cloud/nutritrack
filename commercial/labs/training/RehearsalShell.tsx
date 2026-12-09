type Role='student'|'professional';
const links={
 student:[{href:'/overview',label:'Resumo'},{href:'/student',label:'Treino'},{href:'/recovery',label:'Recuperação'},{href:'/evolution',label:'Evolução'}],
 professional:[{href:'/professional',label:'Treino profissional'},{href:'/assessment/professional',label:'Avaliações profissionais'}]
} as const;
/** Synthetic routes only. Navigation is not authorization and must not be used
 * to infer an actual user role. No switch between roles in this shell. */
export default function RehearsalShell({role,path,children}:{role:Role;path:string;children:React.ReactNode}){
 return <><header className="aura-rehearsal-header">
  <div><span className="eyebrow">AURA BUSINESS</span><p className="aura-rehearsal-subtitle">{role==='student'?'Acompanhamento pessoal':'Acompanhamento profissional'}</p><p>Ensaio local — dados fictícios</p></div>
  <nav aria-label={role==='student'?'Acompanhamento pessoal':'Acompanhamento profissional'} className="aura-rehearsal-nav">
   {links[role].map(link=><a key={link.href} href={link.href} aria-current={path===link.href?'page':undefined}>{link.label}</a>)}
  </nav>
 </header>{children}</>;
}
