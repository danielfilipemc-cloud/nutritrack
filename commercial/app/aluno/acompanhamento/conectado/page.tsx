import ConnectedStudentWorkspace from '../../../../components/ConnectedStudentWorkspace';
import '../../../training.css';
export const metadata={title:'Acompanhamento integrado — AURA Business',robots:{index:false,follow:false}};
export default function ConnectedStudentPage(){
 if(process.env.NEXT_PUBLIC_AURA_CONNECTED_STUDENT!=='1'||process.env.NEXT_PUBLIC_AURA_AUTHENTICATED_OVERVIEW!=='1'||process.env.NEXT_PUBLIC_AURA_PERSONAL_NUTRITION!=='1'||process.env.NEXT_PUBLIC_AURA_PRIVATE_DAILY_SESSION!=='1')
  return <main className="shell" id="main-content" tabIndex={-1}><h1>Acompanhamento integrado indisponível</h1><p>Esta área ainda não está ativada.</p><a href="/aluno/acompanhamento">Voltar ao resumo</a></main>;
 return <ConnectedStudentWorkspace/>;
}
