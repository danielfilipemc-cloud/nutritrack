"use client";
import type {ReactNode} from "react";
import {usePathname} from "next/navigation";
import AppNavigation from "./AppNavigation";
import SessionActions from "./SessionActions";

export default function ProfessionalShell({title, children, context, commercialOrg}: {title: string; children: ReactNode; context?:ReactNode; commercialOrg?:string}) {
  const path=usePathname();
  const commercial=process.env.NEXT_PUBLIC_AURA_EXPERIENCE==='1'&&!!commercialOrg&&path.startsWith('/negocio/');
  return <div className="aura-workspace"><AppNavigation/><main className="shell" id="main-content" tabIndex={-1}>
    <header className="aura-workspace-header"><nav aria-label="Localização"><ol className="aura-breadcrumbs"><li><a href="/">AURA Business</a></li>{path.startsWith('/alunos/')&&<li><a href="/alunos">Alunos</a></li>}{commercial&&<li><a href={'/negocio?org='+encodeURIComponent(commercialOrg!)}>Gestão comercial</a></li>}<li aria-current="page">{title}</li></ol></nav>{context&&<div className="aura-workspace-context">{context}</div>}<SessionActions/></header>
    {children}
    <footer>AURA Business · Demonstração com dados fictícios.</footer>
  </main></div>;
}
