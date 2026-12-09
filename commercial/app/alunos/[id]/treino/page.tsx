'use client';
import {useParams} from 'next/navigation';
import ProfessionalTrainingPage from '../../../../components/ProfessionalTrainingPage';
import '../../../training.css';
export default function ProfileTrainingRoute(){
 const {id}=useParams<{id:string}>();
 if(process.env.NEXT_PUBLIC_AURA_PROFESSIONAL_TRAINING!=='1')return <main className="shell" id="main-content"><h1>Prescrição de treino indisponível</h1><a href="/alunos">Voltar aos alunos</a></main>;
 return <ProfessionalTrainingPage key={id} profileId={id}/>;
}
