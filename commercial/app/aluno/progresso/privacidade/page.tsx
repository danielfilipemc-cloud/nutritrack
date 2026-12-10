'use client';
import {useEffect,useState} from 'react';
import {db} from '../../../../lib/supabase';
import {nutritionRequest} from '../../../../lib/nutrition-request';
import AuraBrand from '../../../../components/AuraBrand';
import ProgressWorkspace from '../../../../components/ProgressWorkspace';
import '../../../training.css';
export default function PhotoPrivacyRoute(){
 const [user,setUser]=useState(''),[loading,setLoading]=useState(true),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(!db){setLoading(false);return;}
  const client=db,ctl=new AbortController();setUser('');setLoading(true);
  void nutritionRequest(ctl.signal,()=>client.auth.getUser()).then(r=>{if(!ctl.signal.aborted&&!r.error)setUser(r.data.user?.id??'');}).catch(()=>{}).finally(()=>{if(!ctl.signal.aborted)setLoading(false);});
  const sub=client.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'){ctl.abort();setUser('');setLoading(false);}else if(event==='SIGNED_IN'||event==='USER_UPDATED'){ctl.abort();setUser('');setAttempt(n=>n+1);}});
  return()=>{ctl.abort();sub.data.subscription.unsubscribe();};
 },[attempt]);
 if(process.env.NEXT_PUBLIC_AURA_PROGRESS!=='1')return <main className="shell"><h1>Fotografias indisponíveis</h1><a href="/aluno">Voltar</a></main>;
 return <main className="shell aura-personal-workspace" id="main-content"><header><AuraBrand/><a className="outline link" href="/aluno/acompanhamento/conectado">Voltar ao acompanhamento</a></header><h1>Privacidade das fotografias</h1><p>Gestão da própria conta, independente de um acompanhamento ativo. Requer autenticação recente.</p>{loading?<p role="status">A verificar conta…</p>:user?<ProgressWorkspace scope={null} userId={user} audience="privacy" enabled={true}/>:<p role="alert">Inicia sessão para gerir as tuas fotografias. <a href="/">Iniciar sessão</a></p>}</main>;
}
