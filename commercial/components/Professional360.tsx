'use client';
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {createProfessional360Port,professional360Signals,professional360Summary,type Professional360Page,type Professional360Row} from '../lib/professional-360';
import CheckinPortfolio from './CheckinPortfolio';
import DailyPriorities from './DailyPriorities';
import StudentIdentity from './StudentIdentity';
const enabledTraining=process.env.NEXT_PUBLIC_AURA_PROFESSIONAL_TRAINING==='1';
const enabledNutrition=process.env.NEXT_PUBLIC_AURA_NATIVE_NUTRITION==='1';
const enabledMethods=process.env.NEXT_PUBLIC_AURA_PROFESSIONAL_ASSESSMENT==='1';
function StudentCard({row,org,today}:{row:Professional360Row;org:string;today:string}){
 const s=professional360Signals(row,today),base='/alunos/'+encodeURIComponent(row.id),q='?org='+encodeURIComponent(org),profile=base+q;
 return <article className="panel aura-360-student">
  <header><StudentIdentity name={row.name}><h3>{row.name}</h3></StudentIdentity><span className="aura-360-status">{s.hasPriority?'Tem prioridades':'Sem prioridade identificada nos dados autorizados'}</span></header>
  <div className="aura-360-indicators">
   <div><h4>Avaliações</h4>{row.assessment===null?<p>Sem acesso</p>:<><p>{row.assessment.latestDay?'Última: '+row.assessment.latestDay:'Sem avaliação atual'}</p>{s.assessmentDue&&<strong>Rever avaliação</strong>}</>}</div>
   <div><h4>Objetivos e acompanhamento</h4>{row.followup===null?<p>Sem acesso</p>:<><p>{row.followup.activeGoals} objetivos em curso · {row.followup.overdueGoals} em atraso</p><p>{row.followup.nextReview?'Revisão: '+row.followup.nextReview:'Sem revisão agendada'}</p>{s.reviewDue&&<strong>Revisão até hoje</strong>}</>}</div>
   <div><h4>Treino</h4>{row.training===null?<p>Sem acesso</p>:<><p>{row.training.publishedPlans} planos publicados</p><p>{row.training.unreviewedExecutions} execuções por rever</p></>}</div>
   <div><h4>Nutrição</h4><p>{row.nutrition?enabledNutrition?'Área profissional autorizada':'Área ainda não ativada':'Sem acesso'}</p><small>Diário pessoal excluído.</small></div>
  </div>
  <nav className="aura-quick-actions" aria-label={'Ações de '+row.name}>
   <a className="outline link" href={profile}>Abrir ficha</a>
   {row.assessment!==null&&<><a className="outline link" href={profile+'&section=assessments'}>Avaliações</a><a className="outline link" href={profile+'&section=evolution'}>Evolução</a>{enabledMethods&&<a className="outline link" href={base+'/metodos'+q}>Métodos</a>}</>}
   {row.followup!==null&&<>{process.env.NEXT_PUBLIC_AURA_CONNECT==='1'&&<a className="outline link" href={base+'/mensagens'+q}>Mensagens</a>}<a className="outline link" href={profile+'&section=care'}>Acompanhamento</a><a className="outline link" href={profile+'&section=objectives'}>Objetivos</a></>}
   {row.training!==null&&enabledTraining&&<a className="outline link" href={base+'/treino'+q}>Prescrição e feedback</a>}
   {row.nutrition&&enabledNutrition&&<a className="outline link" href={profile+'&section=nutrition'}>Nutrição</a>}
   {row.schedule&&<a className="outline link" href={profile+'&section=agenda'}>Agenda</a>}
  </nav>
 </article>;
}
export default function Professional360({org,userId}:{org:string;userId:string}){
 const [draft,setDraft]=useState(''),[search,setSearch]=useState(''),[cursors,setCursors]=useState<(string|null)[]>([null]),[onlyPriorities,setOnlyPriorities]=useState(false),[revision,setRevision]=useState(0),[data,setData]=useState<Professional360Page|null>(null),[status,setStatus]=useState<'loading'|'ready'|'denied'>('loading');
 const request=useRef<AbortController|null>(null);
 const after=cursors[cursors.length-1];
 const refresh=useCallback(()=>{request.current?.abort();setData(null);setStatus('loading');setRevision(n=>n+1);},[]);
 useEffect(()=>{
  if(!db)return;
  const sub=db.auth.onAuthStateChange(()=>refresh());
  const focus=()=>refresh(),visible=()=>{if(document.visibilityState==='visible')refresh();},restore=(e:PageTransitionEvent)=>{if(e.persisted)refresh();};
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',restore);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',restore);request.current?.abort();};
 },[refresh]);
 useEffect(()=>{
  const controller=new AbortController();request.current=controller;const {signal}=controller;
  setData(null);setStatus('loading');
  void(async()=>{try{
   if(!db)throw Error();const client=db,first=await nutritionRequest(signal,()=>client.auth.getUser());
   if(first.error||first.data.user?.id!==userId)throw Error();
   const v=await createProfessional360Port(client,org,userId)(search,after,signal);
   const last=await nutritionRequest(signal,()=>client.auth.getUser());
   if(last.error||last.data.user?.id!==userId)throw Error();
   if(!signal.aborted){setData(v);setStatus('ready');}
  }catch{if(!signal.aborted)setStatus('denied');}})();
  return()=>controller.abort();
 },[org,userId,search,after,revision]);
 function searchNow(e:FormEvent){e.preventDefault();request.current?.abort();setData(null);setStatus('loading');setSearch(draft.trim());setCursors([null]);setRevision(n=>n+1);}
 function page(next:boolean){if(!data)return;const cursor=data.nextCursor;if(next&&cursor===null||!next&&cursors.length===1)return;request.current?.abort();setData(null);setStatus('loading');setCursors(old=>next?[...old,cursor]:old.slice(0,-1));}
 const summary=data?professional360Summary(data):null;
 const rows=data?.items.filter(row=>!onlyPriorities||professional360Signals(row,data.day).hasPriority)??[];
 return <div className="aura-360">
  <section className="panel aura-360-hero"><span className="eyebrow">AURA PROFESSIONAL 360</span><h1>Acompanhamento em conjunto</h1><p>Carteira de alunos, revisões e próximos passos num único espaço. Os indicadores são operacionais, não uma avaliação clínica.</p><button className="outline" type="button" onClick={refresh}>Atualizar carteira e permissões</button></section>
  <section className="panel" aria-label="Carteira de alunos" aria-busy={status==='loading'}>
   <h2>Carteira de alunos</h2><form onSubmit={searchNow} className="aura-priority-filters"><label>Pesquisar aluno na carteira<input maxLength={160} value={draft} onChange={e=>setDraft(e.target.value)}/></label><button type="submit" className="outline">Pesquisar carteira</button></form>
   <label><input type="checkbox" checked={onlyPriorities} onChange={e=>setOnlyPriorities(e.target.checked)}/> Mostrar apenas prioridades desta página</label>
   {status==='loading'?<p role="status">A verificar sessão e carteira…</p>:status==='denied'?<p role="alert">Carteira indisponível. Confirma o MFA recente em <a href="/seguranca">Segurança</a> e atualiza.</p>:data&&summary&&<>
    <p className="aura-caption">Página {cursors.length} · até 25 alunos ativos autorizados · {data.day}. Os números abaixo abrangem só esta página, não todo o estabelecimento.</p>
    <div className="stat" aria-label="Indicadores desta página">
     <div><span>Alunos carregados</span><strong>{summary.loaded}</strong></div>
     <div><span>Com prioridade identificada</span><strong>{summary.priorities}</strong></div>
     <div><span>Avaliação a rever</span><strong>{summary.assessments.available?summary.assessments.due:'—'}</strong><small>{summary.assessments.available} com acesso</small></div>
     <div><span>Revisão ou objetivo</span><strong>{summary.followup.available?summary.followup.due:'—'}</strong><small>{summary.followup.available} com acesso</small></div>
     <div><span>Treino por rever</span><strong>{summary.training.available?summary.training.due:'—'}</strong><small>{summary.training.available} com acesso</small></div>
    </div>
    {!rows.length?<p>{onlyPriorities?'Sem prioridades identificadas nesta página.':'Sem alunos para esta pesquisa e permissões.'}</p>:<div className="aura-360-cards">{rows.map(row=><StudentCard key={row.id} row={row} org={org} today={data.day}/>)}</div>}
    <nav className="aura-quick-actions" aria-label="Paginação da carteira"><button type="button" className="outline" disabled={cursors.length===1} onClick={()=>page(false)}>Anterior</button><span>Página {cursors.length}</span><button type="button" className="outline" disabled={!data.nextCursor} onClick={()=>page(true)}>Seguinte</button></nav>
   </>}
  </section>
  {status==='ready'&&data&&process.env.NEXT_PUBLIC_AURA_CHECKIN==='1'&&<CheckinPortfolio data={data} userId={userId}/>}
  {status==='ready'&&data&&<div className="aura-360-daily"><DailyPriorities key={'agenda:'+revision} org={org} userId={userId} mode="schedule"/><DailyPriorities key={'priorities:'+revision} org={org} userId={userId}/></div>}
 </div>;
}
