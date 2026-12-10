'use client';
import {useEffect,useState} from 'react';
import {db} from '../../../../lib/supabase';
import {nutritionRequest} from '../../../../lib/nutrition-request';
import AuraBrand from '../../../../components/AuraBrand';
import PrivacyCasesWorkspace from '../../../../components/PrivacyCasesWorkspace';
import '../../../negocio/business.css';
export default function StudentPrivacyRequests(){
 const [user,setUser]=useState(''),[loading,setLoading]=useState(true);
 const enabled=process.env.NEXT_PUBLIC_AURA_PRIVACY_REQUESTS==='1'&&process.env.NEXT_PUBLIC_AURA_PRIVACY_OWN_RECORDS==='1';
 useEffect(()=>{
  if(!enabled)return;if(!db){setLoading(false);return;}
  const sdk=db,ctl=new AbortController();let version=0;
  const sub=sdk.auth.onAuthStateChange((_event,session)=>{version++;if(!ctl.signal.aborted){setUser(session?.user.id??'');setLoading(false);}});
  const observed=version;void nutritionRequest(ctl.signal,()=>sdk.auth.getUser()).then(r=>{if(!ctl.signal.aborted&&version===observed)setUser(r.error?'':r.data.user?.id??'');}).catch(()=>{}).finally(()=>{if(!ctl.signal.aborted)setLoading(false);});
  return()=>{ctl.abort();sub.data.subscription.unsubscribe();};
 },[enabled]);
 if(!enabled)return <main className="shell"><h1>Pedidos de privacidade indisponíveis</h1><a href="/aluno/privacidade">Voltar</a></main>;
 return <main className="shell aura-personal-workspace" id="main-content"><header><AuraBrand/><a className="outline link" href="/aluno/privacidade">Os meus dados</a></header><h1>Os meus pedidos</h1>{loading?<p role="status">A verificar conta…</p>:user?<PrivacyCasesWorkspace key={user} userId={user} org={null}/>:<p role="alert">Inicia sessão para consultar pedidos. <a href="/">Iniciar sessão</a></p>}</main>;
}
