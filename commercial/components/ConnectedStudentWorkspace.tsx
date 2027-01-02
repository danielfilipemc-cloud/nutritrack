'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {db} from '../lib/supabase';
import {businessToday} from '../lib/care';
import {createAuthenticatedStudentOverviewPort} from '../lib/authenticated-student-overview-port';
import {discoverStudentOverviewScopes,studentScopeKey,type StudentScope} from '../lib/authenticated-student-overview';
import {connectedNavigation,verifyConnectedStudent,type ConnectedGuard} from '../lib/connected-student-context';
import {createStudentModuleTransports,parseStudentTrainingPlans} from '../lib/student-module-transports';
import type {EvolutionPeriod} from '../lib/personal-evolution';
import AuraBrand from './AuraBrand';
import TrainingWorkspace from './TrainingWorkspace';
import RecoveryWorkspace from './RecoveryWorkspace';
import StudentSharedResults from './StudentSharedResults';
import ShoppingWorkspace from './ShoppingWorkspace';
import ProgressWorkspace from './ProgressWorkspace';
import CheckinWorkspace from './CheckinWorkspace';
import ConnectWorkspace from './ConnectWorkspace';
import StudentToday from './StudentToday';
import NutritionWorkspace from './NutritionWorkspace';
import PersonalMealPlan from './PersonalMealPlan';
import StudentPlanWithOffers from './StudentPlanWithOffers';
import PlanSourceAlert from './PlanSourceAlert';
import {planAreaHash,studentPlanOffersEnabled} from '../lib/student-plan-offers';
import {useDraftNavigation} from '../lib/use-draft-navigation';
import StudentModuleNavigation from './StudentModuleNavigation';
import type {StudentArea} from '../lib/experience-navigation';
import PersonalEvolution from './PersonalEvolution';

type Context={userId:string;scope:StudentScope;day:string;generation:number};
type Status='checking'|'choose'|'empty'|'denied'|'ready';
type Area=StudentArea;
const shoppingEnabled=process.env.NEXT_PUBLIC_AURA_SHOPPING==='1'&&process.env.NEXT_PUBLIC_AURA_PERSONAL_PLAN==='1';
const progressEnabled=process.env.NEXT_PUBLIC_AURA_PROGRESS==='1';
const checkinEnabled=process.env.NEXT_PUBLIC_AURA_CHECKIN==='1';
const connectEnabled=process.env.NEXT_PUBLIC_AURA_CONNECT==='1';
const todayEnabled=process.env.NEXT_PUBLIC_AURA_TODAY==='1';
const planEnabled=todayEnabled&&process.env.NEXT_PUBLIC_AURA_PERSONAL_PLAN==='1';
const offersEnabled=planEnabled&&studentPlanOffersEnabled;
// Rendered only after the session check in the browser, so the address is available.
const firstArea=():Area=>offersEnabled&&window.location.hash===planAreaHash?'plan':todayEnabled?'today':'training';
const clean=():ConnectedGuard=>({dirty:false,pending:false});
export default function ConnectedStudentWorkspace(){
 const [status,setStatus]=useState<Status>('checking'),[attempt,setAttempt]=useState(0),[scopes,setScopes]=useState<StudentScope[]>([]),[choice,setChoice]=useState(''),[context,setContext]=useState<Context|null>(null),[warning,setWarning]=useState('');
 const current=useRef<Context|null>(null),guard=useRef<ConnectedGuard>(clean()),account=useRef(''),selected=useRef(''),request=useRef<AbortController|null>(null),generation=useRef(0);
 const notify=useCallback((g:ConnectedGuard)=>{guard.current=g;},[]);
 const clear=useCallback(()=>{
  if(guard.current.pending)setWarning('Uma operação anterior poderá ter sido gravada. Consulta o histórico antes de a repetir.');
  else if(guard.current.dirty)setWarning('As alterações locais não guardadas foram descartadas porque o contexto foi encerrado.');
  guard.current=clean();current.current=null;setContext(null);
 },[]);
 const revalidate=useCallback(()=>{
  request.current?.abort();setStatus('checking');setAttempt(n=>n+1);
 },[]);
 useEffect(()=>{
  if(!db)return;
  const sub=db.auth.onAuthStateChange((event,session)=>{
   if(event==='SIGNED_OUT'||account.current&&session?.user.id&&session.user.id!==account.current){
    clear();account.current='';selected.current='';setScopes([]);setChoice('');
   }
   revalidate();
  });
  const focus=()=>revalidate(),visible=()=>{if(document.visibilityState==='visible')revalidate();},restored=(e:PageTransitionEvent)=>{if(e.persisted)revalidate();};
  window.addEventListener('focus',focus);window.addEventListener('pageshow',restored);document.addEventListener('visibilitychange',visible);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);window.removeEventListener('pageshow',restored);document.removeEventListener('visibilitychange',visible);request.current?.abort();};
 },[clear,revalidate]);
 useEffect(()=>{
  const controller=new AbortController();request.current=controller;const {signal}=controller;
  void (async()=>{try{
   const port=createAuthenticatedStudentOverviewPort();
   const found=await discoverStudentOverviewScopes(port,signal);if(signal.aborted)return;
   if(account.current!==found.userId){clear();selected.current='';account.current=found.userId;}
   setScopes(found.scopes);
   const chosen=found.scopes.find(s=>studentScopeKey(s)===selected.current)??(!selected.current&&found.scopes.length===1?found.scopes[0]:undefined);
   if(!chosen){clear();selected.current='';setChoice('');setStatus(found.scopes.length?'choose':'empty');return;}
   selected.current=studentScopeKey(chosen);setChoice(selected.current);
   await verifyConnectedStudent(port,found.userId,chosen,signal);if(signal.aborted)return;
   const old=current.current;
   // Same context: preserve mounted editor, including an exact uncertain receipt.
   // Never silently discard a dirty draft or create a new command on focus.
   if(!old||old.userId!==found.userId||studentScopeKey(old.scope)!==selected.current||!guard.current.dirty&&!guard.current.pending&&old.day!==businessToday()){
    const next={userId:found.userId,scope:chosen,day:businessToday(),generation:++generation.current};current.current=next;setContext(next);
   }
   setStatus('ready');
  }catch{if(!signal.aborted){
    // Do not retain a clean or merely dirty sensitive editor in a denied DOM.
    // An uncertain write is the sole exception until access is restored or the
    // user explicitly abandons the context; loss of identity/link clears both.
    if(!guard.current.pending)clear();setStatus('denied');
   }}})();
  return()=>controller.abort();
 },[attempt,clear]);
 function select(next:string){
  const decision=connectedNavigation(guard.current);
  if(decision==='blocked'){setWarning('Resolve primeiro a gravação pendente.');return;}
  if(decision==='confirm'&&!window.confirm('Descartar alterações não guardadas?'))return;
  clear();selected.current=next;setChoice(next);revalidate();
 }
 return <main className="shell aura-personal-workspace" id="main-content" tabIndex={-1}>
  <header><div><AuraBrand/><p>Área do aluno</p></div><a className="outline link" href="/aluno/acompanhamento">Resumo pessoal</a></header>
  <h1>Acompanhamento integrado</h1>{process.env.NEXT_PUBLIC_AURA_PRIVACY_OWN_RECORDS==='1'&&<a className="outline link" href="/aluno/privacidade">Os meus dados</a>}{progressEnabled&&<a className="outline link" href="/aluno/progresso/privacidade">Privacidade das fotografias</a>}
  <p>Consulta o teu plano, regista o dia e acompanha a tua evolução. A sessão e as permissões são verificadas no servidor.</p>
  {scopes.length>1&&<label>Acompanhamento<select value={choice} disabled={status==='checking'} onChange={e=>select(e.target.value)}><option value="">Escolher acompanhamento</option>{scopes.map((s,i)=><option key={studentScopeKey(s)} value={studentScopeKey(s)}>Acompanhamento {i+1}</option>)}</select></label>}
  <button type="button" className="outline" onClick={revalidate}>Verificar sessão</button>
  {warning&&<p role="status">{warning}</p>}
  {status==='checking'&&<p role="status">A verificar sessão e acompanhamento…</p>}
  {status==='choose'&&<p>Seleciona um acompanhamento.</p>}
  {status==='empty'&&<p>Não tens um acompanhamento ativo nesta conta.</p>}
  {status==='denied'&&studentPlanOffersEnabled&&<p>Se ainda não confirmaste o segundo fator nesta sessão, <a href="/seguranca">confirma-o em Segurança</a>.</p>}
  {status==='denied'&&<><p role="alert">Não foi possível confirmar o acesso. Verifica a sessão e tenta novamente. Nenhuma gravação é confirmada por esta mensagem.</p>{context&&<button type="button" className="outline" onClick={()=>{if(window.confirm('Abandonar o contexto local? Uma operação sem confirmação poderá ter sido gravada; consulta o histórico antes de repetir.'))clear();}}>Abandonar contexto local</button>}</>}
  {context&&<div hidden={status!=='ready'} className={status!=='ready'?'aura-connected-hidden':undefined}><ConnectedModules key={context.generation} context={context} onGuardChange={notify} authorized={status==='ready'} revalidation={attempt}/></div>}
 </main>;
}
function ConnectedModules({context,onGuardChange,authorized,revalidation}:{context:Context;onGuardChange:(g:ConnectedGuard)=>void;authorized:boolean;revalidation:number}){
 const {scope,userId,day}=context,identityKey=userId+':'+studentScopeKey(scope);
 const ports=useMemo(()=>db?createStudentModuleTransports(db,scope,userId):null,[scope,userId]);
 const [area,setArea]=useState<Area>(firstArea),[plans,setPlans]=useState<ReturnType<typeof parseStudentTrainingPlans>|null>(null),[planId,setPlanId]=useState<string|null>(null),[loading,setLoading]=useState(true),[attempt,setAttempt]=useState(0),[message,setMessage]=useState('');
 // The address only chooses the first area once: later reloads follow the usual start.
 useEffect(()=>{if(offersEnabled&&window.location.hash===planAreaHash)window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search);},[]);
 const [covered,setCovered]=useState(false),[planReads,setPlanReads]=useState(0),[decisions,setDecisions]=useState(0);
 // After a decision the panel's warning was about the previous plan.
 const planChanged=useCallback((decided:boolean)=>{setPlanReads(n=>n+1);if(decided){setCovered(false);setDecisions(n=>n+1);}},[]);
 const guard=useRef<ConnectedGuard>(clean());
 useDraftNavigation(()=>area==='nutrition'||area==='plan'?guard.current:clean(),()=>setMessage('Resolve primeiro a gravação pendente.'));
 const notify=useCallback((g:ConnectedGuard)=>{guard.current=g;onGuardChange(g);},[onGuardChange]);
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setPlans(null);
  void (async()=>{try{
   if(!ports)throw Error();const v=await ports.plans(controller.signal);
   if(!controller.signal.aborted){setPlans(v);setPlanId(old=>old&&v.planIds.includes(old)?old:v.planIds.length===1?v.planIds[0]:null);}
  }catch{if(!controller.signal.aborted){setPlanId(null);setMessage('Não foi possível consultar os planos.');}}
  finally{if(!controller.signal.aborted)setLoading(false);}})();
  return()=>controller.abort();
 },[ports,attempt]);
 function permit(){
  const decision=connectedNavigation(guard.current);
  if(decision==='blocked'){setMessage('Resolve primeiro a gravação pendente.');return false;}
  return decision!=='confirm'||window.confirm('Descartar alterações não guardadas?');
 }
 function navigate(next:Area){if(next!==area&&permit()){notify(clean());setArea(next);setMessage('');}}
 const tabs:readonly (readonly [Area,string])[]=[...(todayEnabled?[['today','Hoje'] as const]:[]),['training','Treino'],...(todayEnabled?[['nutrition','Diário alimentar'] as const]:[]),...(planEnabled?[['plan','Plano alimentar'] as const]:[]),['recovery','Recuperação'],['evolution','Evolução'],...(connectEnabled?[['connect','Mensagens'] as const]:[]),...(checkinEnabled?[['checkin','Check-ins'] as const]:[]),...(progressEnabled?[['progress','Fotografias'] as const]:[]),...(shoppingEnabled?[['shopping','Compras'] as const]:[])];
 const showPlans=area==='training'||area==='evolution'||area==='today';
 const training=useMemo(()=>ports&&planId?ports.training(planId):null,[ports,planId]);
 const noTraining=useCallback(async()=>{throw Error('No plan selected');},[]);
 const nutritionRangeRead=useCallback((days:EvolutionPeriod,signal:AbortSignal)=>{if(!ports)throw Error();return ports.nutritionRange(day,days,signal);},[ports,day]);
 if(!ports)return <p>Serviço indisponível.</p>;
 return <>
  <StudentModuleNavigation tabs={tabs} area={area} onNavigate={navigate}/>
  <p role="status">{message}</p>
  {/* One instance for every area. The deliveries panel needs a recent code and the current link; the plan does not.
   Shown wherever the plan is used, also for shopping alone and with delivery off. */}
  {(planEnabled||shoppingEnabled)&&<PlanSourceAlert scopes={[scope]} userId={userId} version={revalidation+':'+planReads+':'+(area==='plan')} decisions={decisions} enabled={authorized} covered={covered} hint={area==='plan'||!planEnabled?'':'Abre Plano alimentar para o rever.'}/>}
  {showPlans&&<>{loading?<p>A consultar planos disponibilizados…</p>:plans?<>
   {plans.planIds.length===0?<p>Sem planos disponibilizados ou histórico de treino nesta conta.</p>:<label>Plano de treino<select value={planId??''} onChange={e=>{if(permit()){notify(clean());setPlanId(e.target.value||null);setMessage('');}}}><option value="">Selecionar plano</option>{plans.planIds.map((id,i)=><option value={id} key={id}>Plano {i+1}</option>)}</select></label>}
   {plans.hasMore&&<p>Primeiros 25 planos; poderão existir outros.</p>}
  </>:<p>Planos indisponíveis.</p>}
  <button type="button" className="outline" disabled={loading} onClick={()=>{if(permit()){notify(clean());setPlanId(null);setAttempt(n=>n+1);}}}>Atualizar lista de planos</button></>}
  {todayEnabled&&area==='today'&&authorized&&!loading&&<StudentToday key={revalidation+':'+(planId??'none')} scope={scope} userId={userId} day={day} planId={planId} training={training} recovery={ports.recovery} planEnabled={planEnabled} onTraining={()=>navigate('training')} onRecovery={()=>navigate('recovery')} onNutrition={()=>navigate('nutrition')} onPlan={()=>navigate('plan')} onCheckin={checkinEnabled?()=>navigate('checkin'):undefined} onShopping={shoppingEnabled?()=>navigate('shopping'):undefined}/>}
  {todayEnabled&&area==='nutrition'&&<NutritionWorkspace key={identityKey} access="student" org={scope.organizationId} clientId={scope.clientId} userId={userId} onDirtyChange={(dirty,pending=false)=>notify({dirty,pending})}/>}
  {offersEnabled&&area==='plan'&&<StudentPlanWithOffers key={identityKey} scope={scope} userId={userId} active={authorized} onGuardChange={notify} onWarning={setCovered} onPlanChange={planChanged}/>}
  {planEnabled&&!offersEnabled&&area==='plan'&&<PersonalMealPlan key={identityKey} org={scope.organizationId} clientId={scope.clientId} userId={userId} active={authorized} onDirtyChange={(dirty,pending=false)=>notify({dirty,pending})}/>}
  {shoppingEnabled&&area==='shopping'&&<ShoppingWorkspace scope={scope} userId={userId} enabled={authorized} onGuardChange={notify}/>}
  {progressEnabled&&area==='progress'&&<ProgressWorkspace scope={scope} userId={userId} audience="student" enabled={authorized} onGuardChange={notify}/>}
  {checkinEnabled&&area==='checkin'&&<CheckinWorkspace scope={scope} userId={userId} audience="student" enabled={authorized} onGuardChange={notify}/>}
  {connectEnabled&&area==='connect'&&<ConnectWorkspace scope={scope} userId={userId} audience="student" enabled={authorized} onGuardChange={notify}/>}
  {area==='training'&&training&&planId&&<TrainingWorkspace identityKey={identityKey} scope={scope} planId={planId} audience="student" today={day} transport={training} onGuardChange={notify}/>}
  {area==='recovery'&&<RecoveryWorkspace identityKey={identityKey} scope={scope} today={day} transport={ports.recovery} training={training&&planId?{planId,read:training.read}:undefined} onGuardChange={notify}/>}
  {area==='evolution'&&progressEnabled&&<button type="button" className="outline" onClick={()=>navigate('progress')}>Consultar evolução visual</button>}
  {area==='evolution'&&<PersonalEvolution identityKey={identityKey} scope={scope} today={day} planId={planId} trainingRead={training?.read??noTraining} recoveryRead={ports.recovery.readWindow} nutritionRangeRead={nutritionRangeRead} assessmentRead={ports.publishedAssessments}/>}
  {area==='evolution'&&authorized&&process.env.NEXT_PUBLIC_AURA_STUDENT_SHARING==='1'&&<StudentSharedResults key={revalidation} scope={scope} userId={userId} today={day} enabled={authorized}/>}
 </>
}
