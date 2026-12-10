'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {createCheckinPort,questions,checkinStates,type CheckinAnswers,type CheckinCommand,type RatingKey} from '../lib/checkin-periodic';
import {useDraftNavigation} from '../lib/use-draft-navigation';
import {businessToday,addDays} from '../lib/care';
import type {TrainingScope} from '../lib/training-contract';
import type {ConnectAudience} from '../lib/connect-private';
type Guard={dirty:boolean;pending:boolean};
type Props={scope:TrainingScope;userId:string;audience:ConnectAudience;enabled:boolean;onGuardChange?:(g:Guard)=>void};
type List=Awaited<ReturnType<ReturnType<typeof createCheckinPort>['list']>>;
const empty=():CheckinAnswers=>({training:null,nutrition:null,energy:null,satisfaction:null,note:null});
const ratingKeys=Object.keys(questions) as RatingKey[];
const ratingLabel=['','Muito mal','Mal','Razoável','Bem','Muito bem'];
export default function CheckinWorkspace(p:Props){return <ScopedCheckin key={p.scope.organizationId+':'+p.scope.clientId+':'+p.userId+':'+p.audience} {...p}/>;}
function ScopedCheckin({scope,userId,audience,enabled,onGuardChange}:Props){
 const port=useMemo(()=>db?createCheckinPort(db,scope,userId,audience):null,[scope.organizationId,scope.clientId,userId,audience]);
 const [list,setList]=useState<List|null>(null),[status,setStatus]=useState<'loading'|'ready'|'denied'>('loading'),[revision,setRevision]=useState(0),[selected,setSelected]=useState(''),[cursors,setCursors]=useState<(string|null)[]>([null]);
 const [answers,setAnswers]=useState<CheckinAnswers>(empty),[note,setNote]=useState(''),[feedback,setFeedback]=useState(''),[label,setLabel]=useState(''),[opens,setOpens]=useState(businessToday),[due,setDue]=useState(()=>addDays(businessToday(),7)),[datesDirty,setDatesDirty]=useState(false);
 const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[notice,setNotice]=useState('');
 const pending=useRef<CheckinCommand|null>(null),writing=useRef(false),read=useRef<AbortController|null>(null),write=useRef<AbortController|null>(null),epoch=useRef(0),guard=useRef<Guard>({dirty:false,pending:false}),notify=useRef(onGuardChange);notify.current=onGuardChange;
 guard.current={dirty:ratingKeys.some(k=>answers[k]!==null)||!!(note.trim()||feedback.trim()||label.trim())||datesDirty,pending:busy||uncertain};
 useDraftNavigation(()=>guard.current,()=>setNotice('Confirma primeiro a operação pendente.'));
 useEffect(()=>{notify.current?.(guard.current);},[answers,note,feedback,label,datesDirty,busy,uncertain]);
 const reset=useCallback(()=>{setAnswers(empty());setNote('');setFeedback('');setLabel('');setOpens(businessToday());setDue(addDays(businessToday(),7));setDatesDirty(false);},[]);
 useEffect(()=>()=>{read.current?.abort();write.current?.abort();epoch.current++;notify.current?.({dirty:false,pending:false});},[]);
 const refresh=useCallback(()=>{read.current?.abort();setList(null);setStatus('loading');setRevision(n=>n+1);},[]);
 useEffect(()=>{
  if(!db)return;
  const sub=db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||session?.user.id&&session.user.id!==userId){epoch.current++;write.current?.abort();pending.current=null;writing.current=false;setBusy(false);setUncertain(false);reset();setSelected('');setCursors([null]);}refresh();});
  const focus=()=>refresh(),visible=()=>{if(document.visibilityState==='visible')refresh();},restore=(e:PageTransitionEvent)=>{if(e.persisted)refresh();};
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',restore);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',restore);};
 },[refresh,reset,userId]);
 const after=cursors.at(-1)??null;
 useEffect(()=>{
  const controller=new AbortController();read.current=controller;const {signal}=controller;setList(null);setStatus('loading');
  if(!enabled)return()=>controller.abort();
  void(async()=>{try{const client=db;if(!client||!port)throw Error();
   const first=await nutritionRequest(signal,()=>client.auth.getUser());if(first.error||first.data.user?.id!==userId)throw Error();
   const l=await port.list(after,signal),last=await nutritionRequest(signal,()=>client.auth.getUser());
   if(last.error||last.data.user?.id!==userId)throw Error();
   if(!signal.aborted){setList(l);setStatus('ready');}
  }catch{if(!signal.aborted)setStatus('denied');}})();
  return()=>controller.abort();
 },[port,userId,enabled,after,revision]);
 function permit(){if(writing.current||pending.current){setNotice('Confirma primeiro a operação pendente.');return false;}return !guard.current.dirty||window.confirm('Descartar alterações não enviadas?');}
 function select(id:string){if(permit()){reset();setSelected(id);setNotice('');}}
 async function transmit(command:CheckinCommand){
  if(!port||!enabled||writing.current)return;
  writing.current=true;pending.current=command;guard.current.pending=true;notify.current?.(guard.current);setBusy(true);setNotice('');
  const controller=new AbortController();write.current=controller;const generation=epoch.current;
  try{const client=db;if(!client)throw Error();
   const first=await nutritionRequest(controller.signal,()=>client.auth.getUser());if(first.error||first.data.user?.id!==userId)throw Error();
   await port.action(command,controller.signal);
   if(controller.signal.aborted||generation!==epoch.current)return;
   pending.current=null;setUncertain(false);reset();setSelected(command.op==='invite'?'':command.id);setNotice('Operação confirmada.');refresh();
  }catch{if(generation!==epoch.current)return;setUncertain(true);setNotice('Resultado por confirmar. Consulta o histórico ou repete o mesmo pedido.');refresh();}
  finally{if(generation===epoch.current){writing.current=false;setBusy(false);}}
 }
 const item=list?.items.find(x=>x.id===selected),blocked=busy||uncertain||status!=='ready';
 function invite(e:FormEvent){e.preventDefault();if(blocked||audience!=='staff'||!list?.recipient)return;
  if(window.confirm('Disponibilizar este check-in à conta associada? O aluno pode recusar ou escolher quais as perguntas a responder.'))void transmit({id:crypto.randomUUID(),requestId:crypto.randomUUID(),expected:0,op:'invite',body:{recipient:list.recipient.userId,linkedAt:list.recipient.linkedAt,professionalLabel:label.trim(),opensOn:opens,dueOn:due}});
 }
 function perform(op:'submit'|'review'|'decline'|'cancel',body:unknown){if(blocked||!item)return;
  if(window.confirm(op==='submit'?'Enviar estas respostas ao profissional indicado? Depois do envio não podem ser alteradas nesta versão.':op==='review'?'Publicar este feedback ao aluno?':op==='decline'?'Recusar este check-in?':'Cancelar este convite?'))void transmit({id:item.id,requestId:crypto.randomUUID(),expected:item.revision,op,body});
 }
 if(!enabled)return null;
 return <section className="panel aura-checkin" aria-label="Check-ins de acompanhamento" aria-busy={status==='loading'||busy}>
  <header><span className="eyebrow">AURA CHECK-IN</span><h2>Check-ins</h2><p>Revisão periódica voluntária do acompanhamento. Não é uma avaliação clínica, nem um canal de urgência. Só o profissional indicado e o aluno associado podem consultar as respostas.</p></header>
  <button type="button" className="outline" disabled={busy} onClick={refresh}>Atualizar check-ins</button><p role="status">{notice}</p>
  {uncertain&&<div role="alert"><p>Pedido por confirmar. Não inicies uma nova operação até confirmares o estado.</p><button disabled={busy} onClick={()=>{if(pending.current&&window.confirm('Repetir exclusivamente o mesmo pedido?'))void transmit(pending.current);}}>Repetir pedido exato</button>{status==='ready'&&<button type="button" className="outline" disabled={busy} onClick={()=>{if(window.confirm('Abandonar o pedido local sem assumir que falhou?')){pending.current=null;setUncertain(false);reset();}}}>Abandonar após consulta</button>}</div>}
  {status==='loading'?<p>A verificar sessão e check-ins…</p>:status==='denied'?<p role="alert">Check-ins indisponíveis. Confirma a sessão e a atribuição.</p>:list&&<>
   <p>Dia consultado: {list.day}. O prazo é uma referência operacional; o aluno pode responder mais tarde.</p>
   <label>Check-in<select aria-label="Check-in" value={item?.id??''} disabled={busy||uncertain} onChange={e=>select(e.target.value)}><option value="">Escolher check-in</option>{list.items.slice().sort((a,b)=>b.dueOn.localeCompare(a.dueOn)||a.id.localeCompare(b.id)).map(x=><option key={x.id} value={x.id}>{x.professionalLabel} · {x.dueOn} · {checkinStates[x.state]}</option>)}</select></label>
   {!list.items.length&&<p>Sem check-ins nesta página.</p>}
   <div className="aura-quick-actions"><button type="button" className="outline" disabled={blocked||cursors.length===1} onClick={()=>{if(permit()){reset();setSelected('');setCursors(old=>old.slice(0,-1));refresh();}}}>Página anterior</button><button type="button" className="outline" disabled={blocked||list.nextCursor===null} onClick={()=>{if(permit()){reset();setSelected('');setCursors(old=>[...old,list.nextCursor]);refresh();}}}>Página seguinte</button></div>
   {audience==='staff'&&!item&&list.recipient&&<form onSubmit={invite}><h3>Disponibilizar check-in</h3><p>Um convite por profissional/aluno de cada vez; revê, cancela ou aguarda a resposta anterior.</p><label>Nome a apresentar ao aluno<input required minLength={2} maxLength={80} value={label} disabled={blocked} onChange={e=>setLabel(e.target.value)}/></label><label>Disponível a partir de<input type="date" required min={list.day} max={addDays(list.day,90)} value={opens} disabled={blocked} onChange={e=>{setOpens(e.target.value);setDatesDirty(true);}}/></label><label>Prazo de resposta<input type="date" required min={opens||list.day} max={addDays(list.day,90)} value={due} disabled={blocked} onChange={e=>{setDue(e.target.value);setDatesDirty(true);}}/></label><button disabled={blocked||label.trim().length<2||!opens||!due||opens<list.day||due<opens||due>addDays(list.day,90)}>Disponibilizar convite</button></form>}
   {audience==='staff'&&!item&&!list.recipient&&<p>Sem conta elegível para novo convite.</p>}
   {item&&<article className="aura-checkin-detail"><h3>{checkinStates[item.state]}</h3><p>Profissional: {item.professionalLabel} · {item.opensOn} a {item.dueOn}</p>{item.state==='invited'&&item.dueOn<list.day&&<p>Prazo ultrapassado; ainda pode ser respondido.</p>}
    {item.state==='invited'&&audience==='student'&&(item.opensOn>list.day?<p>Questionário ainda não disponível.</p>:<form onSubmit={e=>{e.preventDefault();perform('submit',{...answers,note:note.trim()||null});}}>
     <p>Respostas opcionais: 1 (muito mal) a 5 (muito bem). Escolhe pelo menos uma resposta ou escreve uma observação.</p>
     {ratingKeys.map(k=><label key={k}>{questions[k]}<select aria-label={questions[k]} value={answers[k]??''} disabled={blocked} onChange={e=>setAnswers(old=>({...old,[k]:e.target.value?Number(e.target.value):null}))}><option value="">Prefiro não responder</option>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n} — {ratingLabel[n]}</option>)}</select></label>)}
     <label>Dificuldades ou observações<textarea value={note} rows={4} maxLength={1000} disabled={blocked} onChange={e=>setNote(e.target.value)}/></label><button disabled={blocked||!ratingKeys.some(k=>answers[k]!==null)&&!note.trim()}>Enviar respostas</button></form>)}
    {item.state==='invited'&&<button type="button" className="outline" disabled={blocked} onClick={()=>{if(permit())perform(audience==='staff'?'cancel':'decline',{});}}>{audience==='staff'?'Cancelar convite':'Recusar check-in'}</button>}
    {item.answers&&<><h4>Respostas enviadas</h4><dl>{ratingKeys.map(k=><div key={k}><dt>{questions[k]}</dt><dd>{item.answers![k]===null?'Não respondido':ratingLabel[item.answers![k]!]+ ' ('+item.answers![k]+'/5)'}</dd></div>)}</dl>{item.answers.note&&<p className="aura-checkin-note">{item.answers.note}</p>}</>}
    {audience==='staff'&&item.state==='submitted'&&<form onSubmit={e=>{e.preventDefault();perform('review',feedback.trim());}}><label>Feedback a disponibilizar ao aluno<textarea value={feedback} rows={4} maxLength={1000} disabled={blocked} onChange={e=>setFeedback(e.target.value)}/></label><button disabled={blocked||!feedback.trim()}>Publicar revisão</button></form>}
    {item.feedback&&<><h4>Feedback do profissional</h4><p className="aura-checkin-note">{item.feedback}</p></>}
   </article>}
  </>}
 </section>;
}
