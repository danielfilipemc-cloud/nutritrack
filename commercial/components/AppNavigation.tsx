"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {useEffect,useRef} from "react";
import AuraBrand from './AuraBrand';
import AuraIcon,{type AuraIconName} from './AuraIcon';
const icons:Record<string,AuraIconName>={'/':'overview','/360':'overview','/alunos':'students','/agenda':'calendar','/avaliacoes':'assessment','/exercicios':'assessment','/evolucao':'evolution','/negocio':'overview','/equipa':'team','/marca':'brand','/definicoes':'settings'};
const groups = [
 {name:"Operação",links:[["/","Visão geral"],...(process.env.NEXT_PUBLIC_AURA_PROFESSIONAL_360==='1'&&process.env.NEXT_PUBLIC_AURA_PRIVATE_PORTAL!=='1'?[["/360","AURA 360"]]:[]),["/alunos","Alunos"],["/agenda","Agenda"]]},
 {name:"Acompanhamento",links:[["/avaliacoes","Avaliações"],["/evolucao","Evolução"],...(process.env.NEXT_PUBLIC_AURA_EXERCISE_LIBRARY==='1'&&process.env.NEXT_PUBLIC_AURA_PRIVATE_PORTAL!=='1'?[["/exercicios","Biblioteca de exercícios"]]:[])]},
 {name:"Estabelecimento",links:[...(process.env.NEXT_PUBLIC_AURA_BUSINESS_MANAGEMENT==='1'&&process.env.NEXT_PUBLIC_AURA_PRIVATE_PORTAL!=='1'?[["/negocio","Gestão comercial"]]:[]),["/equipa","Equipa e convites"],["/marca","A tua marca"],["/definicoes","Definições"]]},
];
export default function AppNavigation(){
 const path=usePathname();
 const disclosure=useRef<HTMLDetailsElement>(null);
 useEffect(()=>{const media=window.matchMedia('(min-width: 901px)');const update=()=>{if(disclosure.current)disclosure.current.open=media.matches;};update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update);},[path]);
 return <aside className="aura-sidebar"><div className="aura-app-nav__brand"><AuraBrand compact/></div>
 <details ref={disclosure} className="aura-nav-disclosure"><summary>Menu principal</summary><nav className="aura-app-nav" aria-label="Navegação principal"><div className="aura-app-nav__links">
 {groups.map(group=><div className="aura-nav-group" key={group.name}><p>{group.name}</p>{group.links.map(([href,label])=>{
 const active=path===href||(href!=="/"&&path.startsWith(href+"/"));
 return <Link key={href} href={href} aria-current={active?"page":undefined} className={active?"is-active":undefined}><AuraIcon name={icons[href]} className="aura-nav-icon"/><span className="aura-nav-label-desktop">{label}</span></Link>;
 })}</div>)}
 </div></nav></details><div className="aura-app-nav__foot">O teu negócio.<br/>Mais próximo dos teus alunos.<small>Ambiente de demonstração</small></div></aside>;
}
