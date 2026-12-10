'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {db} from '../../../lib/supabase';
import {nutritionRequest} from '../../../lib/nutrition-request';
import {readOwnRecords,sections} from '../../../lib/privacy-own-records';
import {ConsentHistoryPanel} from '../../../components/DataLifecyclePanels';
import '../../negocio/privacidade/lifecycle.css';
import AuraBrand from '../../../components/AuraBrand';
export default function OwnPrivacyPage(){
 const [user,setUser]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[attempt,setAttempt]=useState(0);
 const request=useRef<AbortController|null>(null),identity=useRef('');
 const reset=useCallback(()=>{request.current?.abort();identity.current='';setUser('');setBusy(false);setNotice('');setLoading(true);setAttempt(n=>n+1);},[]);
 const enabled=process.env.NEXT_PUBLIC_AURA_PRIVACY_OWN_RECORDS==='1';
 useEffect(()=>{
  if(!enabled)return;if(!db){setLoading(false);return;}
  const sdk=db,ctl=new AbortController();
  void nutritionRequest(ctl.signal,()=>sdk.auth.getUser()).then(r=>{if(!ctl.signal.aborted&&!r.error){identity.current=r.data.user?.id??'';setUser(identity.current);}}).catch(()=>{}).finally(()=>{if(!ctl.signal.aborted)setLoading(false);});
  return()=>ctl.abort();
 },[attempt,enabled]);
 useEffect(()=>{
  if(!enabled||!db)return;
  const sub=db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||event==='USER_UPDATED'||session?.user.id&&session.user.id!==identity.current)reset();});
  const visible=()=>{if(document.visibilityState==='hidden'){request.current?.abort();setBusy(false);setNotice('');}else reset();};
  const restore=(e:PageTransitionEvent)=>{if(e.persisted)reset();};
  document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',restore);window.addEventListener('focus',reset);
  return()=>{sub.data.subscription.unsubscribe();document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',restore);window.removeEventListener('focus',reset);request.current?.abort();identity.current='';};
 },[reset,enabled]);
 async function download(){
  const sdk=db;if(!sdk||!user||busy||identity.current!==user)return;
  if(!window.confirm('O ficheiro contém informação pessoal sensível. Guarda-o num local seguro. Esta é uma exportação parcial dos teus próprios registos, não da conta inteira. Continuar?'))return;
  request.current?.abort();const ctl=new AbortController();request.current=ctl;const signal=ctl.signal;setBusy(true);setNotice('');
  try{
   const a=await nutritionRequest(signal,()=>sdk.auth.getUser());if(a.error||a.data.user?.id!==user)throw Error();
   const payload=await readOwnRecords(sdk,user,signal);
   const b=await nutritionRequest(signal,()=>sdk.auth.getUser());if(signal.aborted||b.error||b.data.user?.id!==user||identity.current!==user||document.visibilityState!=='visible')throw Error();
   const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'}));
   try{const link=document.createElement('a');link.href=url;link.download='aura-registos-proprios.json';document.body.append(link);link.click();link.remove();}finally{URL.revokeObjectURL(url);}
   setNotice('Exportação parcial preparada. Confirma o ficheiro na pasta de transferências.');
  }catch{if(!signal.aborted)setNotice('Não foi possível exportar. Confirma a autenticação multifator recente. Se o limite de exportação for excedido, solicita uma cópia assistida.');}
  finally{if(request.current===ctl)setBusy(false);}
 }
 if(!enabled)return <main className="shell"><h1>Privacidade indisponível</h1><a href="/aluno">Voltar</a></main>;
 return <main className="shell aura-personal-workspace" id="main-content"><header><AuraBrand/><a className="outline link" href="/aluno/acompanhamento/conectado">Voltar ao acompanhamento</a></header><h1>Os meus dados</h1>{process.env.NEXT_PUBLIC_AURA_PRIVACY_REQUESTS==='1'&&<a className="outline link" href="/aluno/privacidade/pedidos">Os meus pedidos de privacidade</a>}<section className="panel"><h2>Exportar os meus registos</h2><p>Disponível para a própria conta, mesmo sem acompanhamento ativo. Requer autenticação multifator recente.</p><ul>{Object.values(sections).map(label=><li key={label}>{label}</li>)}</ul><p>Exportação parcial. Não inclui todo o histórico de nutrição, planos publicados, mensagens recebidas, comentários de profissionais, avaliações, fotografias, dados comerciais ou dados técnicos da conta. Para acesso integral ou eliminação da conta, contacta o responsável pelo tratamento. A exportação não elimina dados.</p>{loading?<p role="status">A verificar conta…</p>:user?<button type="button" disabled={busy} onClick={()=>void download()}>{busy?'A preparar…':'Exportar registos próprios'}</button>:<p role="alert">Inicia sessão para consultar os teus dados. <a href="/">Iniciar sessão</a></p>}<p role="status">{notice}</p><button className="outline" type="button" onClick={reset}>Verificar sessão</button></section>{process.env.NEXT_PUBLIC_AURA_DATA_LIFECYCLE==='1'&&user&&!loading&&<ConsentHistoryPanel key={user} user={user}/>}{process.env.NEXT_PUBLIC_AURA_PROGRESS==='1'&&<section className="panel"><h2>Fotografias</h2><p>Consulta, guarda uma cópia, retira partilhas ou elimina fotografias próprias na área dedicada.</p><a className="outline link" href="/aluno/progresso/privacidade">Privacidade das fotografias</a></section>}</main>;
}
