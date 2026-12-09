import AuthenticatedStudentOverview from '../../../components/AuthenticatedStudentOverview';

export const metadata={title:'O meu acompanhamento — AURA Business',robots:{index:false,follow:false}};
export default function StudentOverviewPage(){
 // Disabled in every existing deployment unless explicitly built with all gates.
 if(process.env.NEXT_PUBLIC_AURA_AUTHENTICATED_OVERVIEW!=='1'||process.env.NEXT_PUBLIC_AURA_PERSONAL_NUTRITION!=='1'||process.env.NEXT_PUBLIC_AURA_PRIVATE_DAILY_SESSION!=='1')
  return <main className="shell" id="main-content" tabIndex={-1}><h1>Acompanhamento indisponível</h1><p>Esta área ainda não está ativada.</p><a href="/aluno">Voltar ao meu espaço</a></main>;
 return <AuthenticatedStudentOverview/>;
}
