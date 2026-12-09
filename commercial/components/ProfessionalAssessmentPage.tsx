'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {db} from '../lib/supabase';
import {businessToday} from '../lib/care';
import {nutritionRequest} from '../lib/nutrition-request';
import {createProfessionalAssessmentPort,parseProfessionalAssessmentList} from '../lib/professional-assessment-port';
import {connectedNavigation,type ConnectedGuard} from '../lib/connected-student-context';
import AssessmentContextWorkspace from './AssessmentContextWorkspace';
import AssessmentReviewPanel from './AssessmentReviewPanel';
import StaffSharingPanel from './StaffSharingPanel';
import {compositionFields,type ShareField} from '../lib/student-sharing';
import AuraBrand from './AuraBrand';
type Binding={userId:string;org:string;client:string;day:string};
type Data=ReturnType<typeof parseProfessionalAssessmentList>;
const uuid=(s:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s);
export default function ProfessionalAssessmentPage({profileId}:{profileId:string}){
 const [org,setOrg]=useState(''),[binding,setBinding]=useState<Binding|null>(null),[data,setData]=useState<Data|null>(null),[selected,setSelected]=useState(''),[status,setStatus]=useState<'loading'|'ready'|'denied'>('loading'),[attempt,setAttempt]=useState(0),[message,setMessage]=useState('');
 const [sharingPending,setSharingPending]=useState(false);
 const current=useRef<Binding|null>(null),request=useRef<AbortController|null>(null),guard=useRef<ConnectedGuard>({dirty:false,pending:false});
 const notify=useCallback((g:ConnectedGuard)=>{guard.current=g;},[]);
 const clear=useCallback(()=>{if(guard.current.pending)setMessage('Uma operação anterior poderá ter sido gravada. Consulta a avaliação antes de repetir.');current.current=null;setBinding(null);setData(null);setSelected('');guard.current={dirty:false,pending:false};},[]);
 const refresh=useCallback(()=>{request.current?.abort();setStatus('loading');setAttempt(n=>n+1);},[]);
 useEffect(()=>{setOrg(new URLSearchParams(location.search).get('org')??'');},[]);
 useEffect(()=>{
  if(!db)return;
  const sub=db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||current.current&&session?.user.id&&current.current.userId!==session.user.id)clear();refresh();});
  const focus=()=>refresh(),visible=()=>{if(document.visibilityState==='visible')refresh();},restore=(e:PageTransitionEvent)=>{if(e.persisted)refresh();};
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',restore);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',restore);request.current?.abort();};
 },[clear,refresh]);
 useEffect(()=>{
  const controller=new AbortController();request.current=controller;const {signal}=controller;
  void(async()=>{try{
   if(!db||!uuid(org)||!uuid(profileId))throw Error();
   const client=db,first=await nutritionRequest(signal,()=>client.auth.getUser());
   if(first.error||!first.data.user)throw Error();
   const userId=first.data.user.id,old=current.current;
   if(old&&(old.userId!==userId||old.org!==org||old.client!==profileId))clear();
   const day=current.current?.day??businessToday(),port=createProfessionalAssessmentPort(client,{organizationId:org,clientId:profileId},userId,day);
   const v=await port.list(signal),last=await nutritionRequest(signal,()=>client.auth.getUser());
   if(signal.aborted)return;
   if(last.error||last.data.user?.id!==userId)throw Error();
   if(!current.current){const next={userId,org,client:profileId,day};current.current=next;setBinding(next);}
   // Do not discard an uncertain command on an ordinary refresh. If the
   // measurement disappeared, hide its editor until explicitly abandoned.
   if(!guard.current.dirty&&!guard.current.pending)setSelected(id=>v.items.some(x=>x.parent.id===id)?id:'');
   setData(v);setStatus('ready');
  }catch{if(!signal.aborted)setStatus('denied');}})();
  return()=>controller.abort();
 },[org,profileId,attempt,clear]);
 const scope=useMemo(()=>binding?{organizationId:binding.org,clientId:binding.client}:null,[binding]);
 const port=useMemo(()=>db&&binding&&scope?createProfessionalAssessmentPort(db,scope,binding.userId,binding.day):null,[binding,scope]);
 const transport=useMemo(()=>port&&selected?port.assessment(selected):null,[port,selected]);
 const currentAssessment=data?.items.find(x=>x.parent.id===selected);
 function choose(id:string){if(sharingPending){setMessage('Confirma primeiro a partilha pendente.');return;}const d=connectedNavigation(guard.current);if(d==='blocked'){setMessage('Confirma primeiro a gravação pendente.');return;}if(d==='confirm'&&!window.confirm('Descartar alterações do método?'))return;setSelected(id);setMessage('');}
 return <main className="shell aura-personal-workspace" id="main-content" tabIndex={-1}>
  <header><AuraBrand/><a className="outline link" href={'/alunos/'+encodeURIComponent(profileId)+'?org='+encodeURIComponent(org)+'&section=assessments'}>Voltar às avaliações</a></header>
  <h1>Métodos e composição corporal</h1><p>Documentação interna das avaliações existentes. A composição corporal e os protocolos não são partilhados automaticamente com o aluno.</p>
  <button type="button" className="outline" onClick={refresh}>Atualizar avaliações e permissões</button>
  {message&&<p role="status">{message}</p>}
  {status==='loading'&&<p role="status">A verificar sessão e competência de avaliações…</p>}
  {status==='denied'&&<p role="alert">Avaliações indisponíveis. Confirma a atribuição e o MFA recente em <a href="/seguranca">Segurança</a>.</p>}
  {binding&&(status==='denied'||selected&&!currentAssessment&&status==='ready')&&<button type="button" className="outline" onClick={()=>{if(window.confirm('Abandonar o contexto local? Uma operação sem confirmação poderá ter sido gravada.')){clear();refresh();}}}>Abandonar contexto local</button>}
  {binding&&scope&&data&&<div hidden={status!=='ready'} className={status!=='ready'?'aura-connected-hidden':undefined}>
   <section className="panel" aria-label="Avaliações disponíveis"><h2>Avaliações atuais</h2>
   <p>{data.canWrite?'Consulta e documentação autorizadas.':'Apenas consulta autorizada.'}</p>
   <label>Avaliação para documentar<select value={selected} onChange={e=>choose(e.target.value)}><option value="">Escolher avaliação</option>{data.items.map(x=><option key={x.parent.id} value={x.parent.id}>{x.parent.assessed_on} · {x.parent.id.slice(-6)} · {x.context?'método documentado':'sem contexto'}</option>)}{selected&&!currentAssessment&&<option value={selected}>Avaliação anterior indisponível</option>}</select></label>
   {data.hasMore&&<p>Primeiras 25 avaliações; podem existir outras.</p>}{data.items.length===0&&<p>Sem avaliações atuais.</p>}
   </section>
   {selected&&transport&&<div hidden={!currentAssessment} className={!currentAssessment?'aura-connected-hidden':undefined}><AssessmentContextWorkspace identityKey={binding.userId+':'+binding.org+':'+binding.client} scope={scope} assessmentId={selected} today={binding.day} transport={transport} readOnly={!data.canWrite||sharingPending} onGuardChange={notify} onSaved={refresh}/></div>}
   {process.env.NEXT_PUBLIC_AURA_STUDENT_SHARING==='1'&&<StaffSharingPanel scope={scope} userId={binding.userId} today={binding.day} kind="composition" enabled={status==='ready'} disabled={!data.canWrite||guard.current.dirty||guard.current.pending} candidates={data.items.flatMap(x=>x.context?.composition?[{id:x.parent.id,label:x.parent.assessed_on+' · v'+x.context.revision,sourceRevision:x.parent.revision,contextRevision:x.context.revision,fields:(Object.keys(compositionFields) as (keyof typeof compositionFields)[]).filter(k=>x.context?.composition?.[k]!=null) as ShareField[]}]:[])} onPending={setSharingPending}/>}
   <AssessmentReviewPanel identityKey={binding.userId+':'+binding.org+':'+binding.client} scope={scope} today={binding.day} evidence={data.items.flatMap(x=>x.context?[{parent:x.parent,context:x.context}]:[])} goals={data.goals} hasMore={data.hasMore}/>
   {data.goals!==undefined&&<p>Até 25 objetivos em curso, apenas para revisão numérica; nenhum estado é alterado por esta consulta.</p>}
  </div>}
 </main>;
}
