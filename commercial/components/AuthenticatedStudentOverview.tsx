'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import AuraBrand from './AuraBrand';
import {db} from '../lib/supabase';
import {businessToday} from '../lib/care';
import {createAuthenticatedStudentOverviewPort} from '../lib/authenticated-student-overview-port';
import {discoverStudentOverviewScopes,loadStudentOverview,studentScopeKey,type StudentScope} from '../lib/authenticated-student-overview';

type Result=Awaited<ReturnType<typeof loadStudentOverview>>;
type State={status:'loading'|'unavailable'|'choose'|'empty'|'ready';scopes:StudentScope[];choice:string;data:Result|null;day:string};
const blank=():State=>({status:'loading',scopes:[],choice:'',data:null,day:''});
const format=(v:number)=>new Intl.NumberFormat('pt-PT',{maximumFractionDigits:2}).format(v);
export default function AuthenticatedStudentOverview(){
 const [view,setView]=useState<State>(blank),[revision,setRevision]=useState(0);
 const request=useRef<AbortController|null>(null),selection=useRef(''),account=useRef('');
 const invalidate=useCallback((forget=false)=>{
  request.current?.abort();if(forget){selection.current='';account.current='';}
  setView(blank());setRevision(n=>n+1);
 },[]);
 useEffect(()=>{
  if(!db)return;
  // Synchronously invalidate display and pending results on identity/session
  // events. Do not call Auth or RPCs inside the Auth callback.
  const sub=db.auth.onAuthStateChange(event=>invalidate(event==='SIGNED_OUT'));
  const focus=()=>invalidate(),visibility=()=>{if(document.visibilityState==='visible')invalidate();},restored=(e:PageTransitionEvent)=>{if(e.persisted)invalidate();};
  window.addEventListener('focus',focus);window.addEventListener('pageshow',restored);document.addEventListener('visibilitychange',visibility);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);window.removeEventListener('pageshow',restored);document.removeEventListener('visibilitychange',visibility);request.current?.abort();};
 },[invalidate]);
 useEffect(()=>{
  const controller=new AbortController();request.current=controller;const {signal}=controller;
  const day=businessToday();
  void (async()=>{try{
   const port=createAuthenticatedStudentOverviewPort();
   const {userId,scopes}=await discoverStudentOverviewScopes(port,signal);
   if(signal.aborted)return;
   if(account.current!==userId){account.current=userId;selection.current='';}
   const chosen=scopes.find(s=>studentScopeKey(s)===selection.current)??(scopes.length===1?scopes[0]:undefined);
   const choice=chosen?studentScopeKey(chosen):'';selection.current=choice;
   if(!chosen){setView({status:scopes.length?'choose':'empty',scopes,choice,data:null,day});return;}
   setView({status:'loading',scopes,choice,data:null,day});
   const data=await loadStudentOverview(port,userId,chosen,day,signal);
   if(!signal.aborted)setView({status:'ready',scopes,choice,data,day});
  }catch{if(!signal.aborted)setView({status:'unavailable',scopes:[],choice:'',data:null,day});}})();
  return()=>controller.abort();
 },[revision]);
 const nutrition=view.data?.nutrition,assessment=view.data?.assessment;
 return <main className="shell aura-personal-workspace" id="main-content" tabIndex={-1}>
  <header><div><AuraBrand/><p>Área do aluno</p></div><a className="outline link" href="/aluno">Voltar ao meu espaço</a></header>
  <h1>O meu acompanhamento</h1>
  <p>Consulta de alimentação privada e medições publicadas, apenas na conta e no acompanhamento selecionados.</p>
  {view.scopes.length>1&&<label>Acompanhamento<select value={view.choice} onChange={e=>{selection.current=e.target.value;invalidate();}}><option value="">Escolher acompanhamento</option>{view.scopes.map((s,i)=><option key={studentScopeKey(s)} value={studentScopeKey(s)}>Acompanhamento {i+1}</option>)}</select></label>}
  <button type="button" className="outline" onClick={()=>invalidate()}>Atualizar acompanhamento</button>
  {view.status==='loading'&&<p role="status">A verificar sessão e acompanhamento…</p>}
  {view.status==='choose'&&<p role="status">Seleciona o acompanhamento a consultar.</p>}
  {view.status==='empty'&&<p role="status">Não tens um acompanhamento ativo nesta conta.</p>}
  {view.status==='unavailable'&&<p role="alert">Não foi possível confirmar o acesso. Inicia sessão ou confirma os requisitos em <a href="/seguranca">Segurança</a> e tenta novamente.</p>}
  {view.status==='ready'&&<section aria-label="Resumo pessoal autenticado">
   <p>Dia consultado: <time dateTime={view.day}>{view.day}</time>.</p>
   <div className="columns">
    <section className="panel" aria-label="Nutrição privada"><h2>Nutrição</h2>
     {nutrition?.status!=='ready'?<p>Nutrição indisponível neste momento.</p>:<>
      <p>{nutrition.value.complete?nutrition.value.recordedMeals===0?'Sem refeições registadas hoje.':nutrition.value.recordedMeals+' refeições registadas hoje.':'Listagem incompleta; totais não apresentados.'}</p>
      {nutrition.value.complete&&nutrition.value.recordedMeals>0&&nutrition.value.totals&&<><p>Totais dos alimentos registados, não consumo total do dia.</p><dl>{([['calories','Energia','kcal'],['protein','Proteína','g'],['carbs','Hidratos de carbono','g'],['fat','Gordura','g']] as const).map(([k,label,unit])=><div key={k}><dt>{label}</dt><dd>{nutrition.value.totals![k]===null?'Não disponível':format(nutrition.value.totals![k]!)+' '+unit}</dd></div>)}</dl></>}
     </>}
    </section>
    <section className="panel" aria-label="Avaliações publicadas"><h2>Avaliações</h2>
     {assessment?.status!=='ready'?<p>Avaliações indisponíveis neste momento.</p>:assessment.value.latestDay===null?<p>Sem avaliações publicadas.</p>:<>
      <p>Data mais recente publicada: <time dateTime={assessment.value.latestDay}>{assessment.value.latestDay}</time>.</p>
      {assessment.value.multipleLatest?<p>Várias avaliações nesta data; consulta os registos individuais.</p>:assessment.value.latestValues&&<dl>{([['weight_kg','Peso','kg'],['height_cm','Altura','cm'],['waist_cm','Cintura','cm']] as const).map(([k,label,unit])=><div key={k}><dt>{label}</dt><dd>{assessment.value.latestValues![k]===null?'Não registado':format(assessment.value.latestValues![k]!)+' '+unit}</dd></div>)}</dl>}
      {assessment.value.mayHaveMore&&<p>Primeira página carregada; poderão existir mais registos.</p>}
     </>}
    </section>
   </div>
   {process.env.NEXT_PUBLIC_AURA_CONNECTED_STUDENT==='1'?<p><a className="outline link" href="/aluno/acompanhamento/conectado">Abrir treino, recuperação e evolução</a></p>:<p>Treino, recuperação e evolução integrada ainda não estão disponíveis nesta área.</p>}
   <a className="outline link" href="/aluno">Abrir diário, plano e medições no meu espaço</a>
  </section>}
 </main>;
}
