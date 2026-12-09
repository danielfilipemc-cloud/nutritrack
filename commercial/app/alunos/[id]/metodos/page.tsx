'use client';
import {useParams} from 'next/navigation';
import ProfessionalAssessmentPage from '../../../../components/ProfessionalAssessmentPage';
import '../../../training.css';
export default function ProfileAssessmentMethodsRoute(){
 const {id}=useParams<{id:string}>();
 if(process.env.NEXT_PUBLIC_AURA_PROFESSIONAL_ASSESSMENT!=='1')return <main className="shell" id="main-content"><h1>Métodos de avaliação indisponíveis</h1><a href="/alunos">Voltar aos alunos</a></main>;
 return <ProfessionalAssessmentPage key={id} profileId={id}/>;
}
