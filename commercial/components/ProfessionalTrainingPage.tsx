'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {db} from '../lib/supabase';
import {businessToday} from '../lib/care';
import {nutritionRequest} from '../lib/nutrition-request';
import {createProfessionalTrainingPort,parseProfessionalTrainingContext} from '../lib/professional-training-port';
import {connectedNavigation,type ConnectedGuard} from '../lib/connected-student-context';
import TrainingWorkspace from './TrainingWorkspace';
import AuraBrand from './AuraBrand';
type Context=ReturnType<typeof parseProfessionalTrainingContext>;
type Binding={userId:string;org:string;client:string;day:string};
const uuid=(x:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
export default function ProfessionalTrainingPage({profileId}:{profileId:string}){
 const [org,setOrg]=useState(''),[binding,setBinding]=useState<Binding|null>(null),[status,setStatus]=useState<'loading'|'denied'|'ready'>('loading'),[attempt,setAttempt]=useState(0),[details,setDetails]=useState<Context|null>(null),[plan,setPlan]=useState<string|null>(null),[message,setMessage]=useState('');
 const current=useRef<Binding|null>(null),request=useRef<AbortController|null>(null),guard=useRef<ConnectedGuard>({dirty:false,pending:false});
 const notify=useCallback((g:ConnectedGuard)=>{guard.current=g;},[]);
 const clear=useCallback(()=>{if(guard.current.pending)setMessage('Uma operação anterior poderá ter sido gravada. Consulta o histórico antes de repetir.');current.current=null;setBinding(null);setDetails(null);setPlan(null);guard.current={dirty:false,pending:false};},[]);
 const refresh=useCallback(()=>{request.current?.abort();setStatus('loading');setAttempt(n=>n+1);},[]);
 useEffect(()=>{setOrg(new URLSearchParams(location.search).get('org')??'');},[]);
 useEffect(()=>{
  if(!db)return;
  const sub=db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||current.current&&session?.user.id&&current.current.userId!==session.user.id)clear();refresh();});
  const focus=()=>refresh(),visibility=()=>{if(document.visibilityState==='visible')refresh();},restore=(e:PageTransitionEvent)=>{if(e.persisted)refresh();};
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visibility);window.addEventListener('pageshow',restore);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pageshow',restore);request.current?.abort();};
 },[clear,refresh]);
 useEffect(()=>{
  const controller=new AbortController();request.current=controller;const {signal}=controller;
  void(async()=>{try{
   if(!db||!uuid(org)||!uuid(profileId))throw Error();
   const client=db,first=await nutritionRequest(signal,()=>client.auth.getUser());
   if(first.error||!first.data.user)throw Error();
   const userId=first.data.user.id,old=current.current;
   if(old&&(old.userId!==userId||old.org!==org||old.client!==profileId))clear();
   const p=createProfessionalTrainingPort(client,{organizationId:org,clientId:profileId},userId);
   const v=await p.context(signal),last=await nutritionRequest(signal,()=>client.auth.getUser());
   if(signal.aborted)return;
   if(last.error||last.data.user?.id!==userId)throw Error();
   if(!current.current){const next={userId,org,client:profileId,day:businessToday()};current.current=next;setBinding(next);setPlan(v.planIds.length===1?v.planIds[0]:null);}
   else if(!guard.current.dirty&&!guard.current.pending)setPlan(previous=>previous&&v.planIds.includes(previous)?previous:v.planIds.length===1?v.planIds[0]:null);
   setDetails(v);setStatus('ready');
  }catch{if(!signal.aborted)setStatus('denied');}})();
  return()=>controller.abort();
 },[org,profileId,attempt,clear]);
 const scope=useMemo(()=>binding?{organizationId:binding.org,clientId:binding.client}:null,[binding]);
 const port=useMemo(()=>db&&binding&&scope?createProfessionalTrainingPort(db,scope,binding.userId):null,[binding,scope]);
 const transport=useMemo(()=>port&&plan?port.training(plan):null,[port,plan]);
 function choose(next:string|null){
  const decision=connectedNavigation(guard.current);if(decision==='blocked'){setMessage('Resolve primeiro a gravação pendente.');return;}
  if(decision==='confirm'&&!window.confirm('Descartar alterações não guardadas?'))return;
  setPlan(next);setMessage('');
 }
 return <main className="shell aura-personal-workspace" id="main-content" tabIndex={-1}>
  <header><AuraBrand/><a className="outline link" href={'/alunos/'+encodeURIComponent(profileId)+'?org='+encodeURIComponent(org)}>Voltar à ficha do aluno</a></header>
  <h1>Prescrição de treino</h1><p>Planos versionados, publicação explícita para a conta associada e revisão de execuções.</p>
  <button type="button" className="outline" onClick={refresh}>Atualizar permissões e planos</button>
  {message&&<p role="status">{message}</p>}
  {status==='loading'&&<p role="status">A verificar sessão e competência de treino…</p>}
  {status==='denied'&&<><p role="alert">Treino indisponível neste contexto. Confirma a atribuição e o MFA recente em <a href="/seguranca">Segurança</a>.</p>{binding&&<button type="button" className="outline" onClick={()=>{if(window.confirm('Abandonar o contexto local? Uma operação sem confirmação poderá ter sido gravada.'))clear();}}>Abandonar contexto local</button>}</>}
  {binding&&scope&&details&&<div hidden={status!=='ready'} className={status!=='ready'?'aura-connected-hidden':undefined}>
   <p>{details.canWrite?'Consulta e prescrição autorizadas.':'Apenas consulta autorizada.'}</p>
   <label>Plano de treino<select value={plan??''} onChange={e=>choose(e.target.value||null)}><option value="">Selecionar plano</option>{details.planIds.map((id,i)=><option value={id} key={id}>Plano {i+1}</option>)}{plan&&!details.planIds.includes(plan)&&<option value={plan}>Novo plano / plano em edição</option>}</select></label>
   {details.hasMore&&<p>Primeiros 25 planos; poderão existir outros.</p>}
   {details.canWrite&&<button type="button" onClick={()=>choose(crypto.randomUUID())}>Novo plano de treino</button>}
   {details.canWrite&&!details.recipientUserId&&<p>Sem conta de aluno elegível para publicação. Podes guardar o rascunho.</p>}
   {transport&&plan&&<TrainingWorkspace identityKey={binding.userId+':'+binding.org+':'+binding.client} scope={scope} planId={plan} audience="professional" today={binding.day} transport={transport} recipient={details.recipientUserId?{id:details.recipientUserId,label:'conta associada ao aluno'}:undefined} onGuardChange={notify}/>}
  </div>}
 </main>;
}
