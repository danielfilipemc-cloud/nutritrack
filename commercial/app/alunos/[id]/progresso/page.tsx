'use client';
import {useEffect,useState} from 'react';
import {useParams} from 'next/navigation';
import {useProfessional} from '../../../../lib/use-professional';
import AuraBrand from '../../../../components/AuraBrand';
import ProgressWorkspace from '../../../../components/ProgressWorkspace';
import '../../../training.css';
export default function ProfessionalProgressRoute(){
 const {id}=useParams<{id:string}>(),{user,orgs,authLoading}=useProfessional();
 const [org,setOrg]=useState('');
 useEffect(()=>{setOrg(new URLSearchParams(location.search).get('org')??'');},[]);
 if(process.env.NEXT_PUBLIC_AURA_PROGRESS!=='1'||process.env.NEXT_PUBLIC_AURA_PRIVATE_PORTAL==='1')return <main className="shell"><h1>Fotografias indisponíveis</h1><a href="/alunos">Voltar aos alunos</a></main>;
 const allowed=!!user&&orgs.some(o=>o.id===org)&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
 return <main className="shell aura-personal-workspace" id="main-content"><header><AuraBrand/><a className="outline link" href={'/alunos/'+encodeURIComponent(id)+'?org='+encodeURIComponent(org)+'&section=evolution'}>Voltar à evolução</a></header><h1>Evolução visual partilhada</h1>{authLoading?<p role="status">A verificar sessão…</p>:allowed&&user?<ProgressWorkspace scope={{organizationId:org,clientId:id}} userId={user.id} audience="staff" enabled={true}/>:<p role="alert">Não foi possível confirmar o estabelecimento e a sessão.</p>}</main>;
}
