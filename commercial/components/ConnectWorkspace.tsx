'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {createConnectPort,connectTopics,type ConnectAudience,type ConnectCommand,type ConnectPage,type ConnectTopic} from '../lib/connect-private';
import {useDraftNavigation} from '../lib/use-draft-navigation';
import type {TrainingScope} from '../lib/training-contract';
type List=Awaited<ReturnType<ReturnType<typeof createConnectPort>['list']>>;
type Guard={dirty:boolean;pending:boolean};
export default function ConnectWorkspace(p:{scope:TrainingScope;userId:string;audience:ConnectAudience;enabled:boolean;onGuardChange?:(g:Guard)=>void}){
 return <ScopedConnect key={p.scope.organizationId+':'+p.scope.clientId+':'+p.userId+':'+p.audience} {...p}/>;
}
function ScopedConnect({scope,userId,audience,enabled,onGuardChange}:Parameters<typeof ConnectWorkspace>[0]){
 const port=useMemo(()=>db?createConnectPort(db,scope,userId,audience):null,[scope.organizationId,scope.clientId,userId,audience]);
 const [list,setList]=useState<List|null>(null),[page,setPage]=useState<ConnectPage|null>(null),[selected,setSelected]=useState(''),[cursors,setCursors]=useState<(number|null)[]>([null]),[revision,setRevision]=useState(0),[status,setStatus]=useState<'loading'|'ready'|'denied'>('loading');
 const [draft,setDraft]=useState(''),[label,setLabel]=useState(''),[topic,setTopic]=useState<ConnectTopic>('general'),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[notice,setNotice]=useState('');
 const pending=useRef<ConnectCommand|null>(null),writing=useRef(false),read=useRef<AbortController|null>(null),write=useRef<AbortController|null>(null),epoch=useRef(0),guard=useRef<Guard>({dirty:false,pending:false}),notify=useRef(onGuardChange);notify.current=onGuardChange;
 guard.current={dirty:!!(draft.trim()||label.trim()),pending:busy||uncertain};
 useDraftNavigation(()=>guard.current,()=>setNotice('Confirma primeiro a operação pendente.'));
 useEffect(()=>{notify.current?.(guard.current);},[draft,label,busy,uncertain]);
 useEffect(()=>()=>{read.current?.abort();write.current?.abort();epoch.current++;notify.current?.({dirty:false,pending:false});},[]);
 const refresh=useCallback(()=>{read.current?.abort();setList(null);setPage(null);setStatus('loading');setRevision(n=>n+1);},[]);
 useEffect(()=>{
  if(!db)return;
  const sub=db.auth.onAuthStateChange((event,session)=>{
   if(event==='SIGNED_OUT'||session?.user.id&&session.user.id!==userId){
    epoch.current++;write.current?.abort();pending.current=null;writing.current=false;setBusy(false);setUncertain(false);setDraft('');setLabel('');setSelected('');setCursors([null]);
   }
   refresh();
  });
  const focus=()=>refresh(),visible=()=>{if(document.visibilityState==='visible')refresh();},restore=(e:PageTransitionEvent)=>{if(e.persisted)refresh();};
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',restore);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',restore);};
 },[refresh,userId]);
 const before=cursors.at(-1)??null;
 useEffect(()=>{
  const controller=new AbortController();read.current=controller;const {signal}=controller;
  setList(null);setPage(null);setStatus('loading');
  if(!enabled)return()=>controller.abort();
  void(async()=>{try{
   const client=db;if(!client||!port)throw Error();
   const first=await nutritionRequest(signal,()=>client.auth.getUser());if(first.error||first.data.user?.id!==userId)throw Error();
   const l=await port.list(signal),id=selected|| (l.items.length===1?l.items[0].id:'');
   if(id&&!l.items.some(t=>t.id===id))throw Error();
   const p=id?await port.read(id,before,signal):null;
   const last=await nutritionRequest(signal,()=>client.auth.getUser());if(last.error||last.data.user?.id!==userId)throw Error();
   if(!signal.aborted){if(id!==selected){setSelected(id);return;}setList(l);setPage(p);setStatus('ready');}
  }catch{if(!signal.aborted)setStatus('denied');}})();
  return()=>controller.abort();
 },[port,userId,enabled,selected,before,revision]);
 function permit(){if(writing.current||pending.current){setNotice('Confirma primeiro a operação pendente.');return false;}return !guard.current.dirty||window.confirm('Descartar o texto ainda não enviado?');}
 function select(id:string){if(!permit())return;read.current?.abort();setDraft('');setLabel('');setSelected(id);setCursors([null]);setList(null);setPage(null);setStatus('loading');setRevision(n=>n+1);}
 async function transmit(command:ConnectCommand){
  if(!port||!enabled||writing.current)return;
  writing.current=true;pending.current=command;guard.current.pending=true;notify.current?.(guard.current);setBusy(true);setNotice('');
  const controller=new AbortController();write.current=controller;const generation=epoch.current;
  try{
   const client=db;if(!client)throw Error();
   const first=await nutritionRequest(controller.signal,()=>client.auth.getUser());if(first.error||first.data.user?.id!==userId)throw Error();
   await port.mutate(command,controller.signal);
   if(controller.signal.aborted||generation!==epoch.current)return;
   pending.current=null;setUncertain(false);setDraft('');setLabel('');setCursors([null]);setSelected(command.threadId);setNotice(command.kind==='open'?'Canal disponibilizado.':command.kind==='close'?'Conversa encerrada.':'Mensagem confirmada.');refresh();
  }catch{
   if(generation!==epoch.current)return;setUncertain(true);setNotice('Resultado por confirmar. Não envies outra mensagem; consulta o histórico ou repete o mesmo pedido.');refresh();
  }finally{if(generation===epoch.current){writing.current=false;setBusy(false);}}
 }
 function send(e:FormEvent){e.preventDefault();if(!page||page.closed||audience==='staff'&&!page.started||!draft.trim()||status!=='ready'||busy||uncertain)return;void transmit({kind:'send',threadId:page.threadId,requestId:crypto.randomUUID(),topic,body:draft.trim()});}
 function open(e:FormEvent){e.preventDefault();if(audience!=='staff'||!list?.recipient||list.items.length||!label.trim()||busy||uncertain||status!=='ready')return;if(window.confirm('Disponibilizar este nome profissional ao aluno? O aluno decide se inicia a conversa.'))void transmit({kind:'open',threadId:crypto.randomUUID(),recipient:list.recipient,label:label.trim()});}
 if(!enabled)return null;
 const blocked=busy||uncertain||status!=='ready';
 return <section className="panel aura-connect" aria-label="Mensagens de acompanhamento" aria-busy={status==='loading'||busy}>
  <header><span className="eyebrow">AURA CONNECT</span><h2>Mensagens</h2><p>Conversa individual com o profissional associado. Não é um canal de urgência; não envies informação desnecessária ou documentos sensíveis.</p></header>
  <button type="button" className="outline" disabled={busy} onClick={refresh}>Atualizar mensagens</button>{status==='denied'&&selected&&!uncertain&&<button type="button" className="outline" disabled={busy} onClick={()=>select('')}>Voltar às conversas disponíveis</button>}
  <p role="status">{notice}</p>
  {uncertain&&<div role="alert"><p>Pedido por confirmar. A ausência de mensagem no histórico não prova que o envio falhou.</p><button disabled={busy} onClick={()=>{if(pending.current&&window.confirm('Repetir exclusivamente o mesmo pedido?'))void transmit(pending.current);}}>Repetir pedido exato</button>{status==='ready'&&<button className="outline" disabled={busy} onClick={()=>{if(window.confirm('Abandonar o pedido local sem assumir que falhou?')){pending.current=null;setUncertain(false);setDraft('');setLabel('');}}}>Abandonar pedido após consulta</button>}</div>}
  {status==='loading'?<p>A verificar acesso e mensagens…</p>:status==='denied'?<p role="alert">Mensagens indisponíveis neste acompanhamento. Confirma a sessão e as permissões.</p>:list&&<>
   {list.items.length===0?<p>Não há conversas disponíveis.</p>:<label>Conversa<select aria-label="Conversa" value={selected} disabled={busy||uncertain} onChange={e=>select(e.target.value)}><option value="">Escolher conversa</option>{list.items.map(t=><option key={t.id} value={t.id}>{t.label}{t.closed?' · Encerrada':''}</option>)}</select></label>}
   {audience==='staff'&&list.items.length===0&&(list.recipient?<form onSubmit={open}><label>Nome a apresentar ao aluno<input required minLength={2} maxLength={80} value={label} disabled={blocked} onChange={e=>setLabel(e.target.value)}/></label><button disabled={blocked||label.trim().length<2}>Disponibilizar canal</button></form>:<p>Não existe conta de aluno elegível para esta conversa.</p>)}
   {page&&<>
    <p>{page.closed?'Conversa encerrada. Não aceita novas mensagens.':page.started?'Conversa ativa.':audience==='student'?'Envia a primeira mensagem se quiseres iniciar a conversa.':'A aguardar a primeira mensagem do aluno.'}</p>
    <div className="aura-connect-history" aria-label="Histórico de mensagens">
     {page.items.length===0?<p>Sem mensagens nesta página.</p>:page.items.slice().reverse().map(m=><article key={m.seq} className={'aura-connect-message '+(m.sender===audience?'aura-connect-own':'')}><header><strong>{m.sender===audience?'Tu':m.sender==='student'?'Aluno':'Profissional'}</strong><small>{connectTopics[m.topic]}</small></header><p>{m.body}</p><time dateTime={m.sentAt}>{new Intl.DateTimeFormat('pt-PT',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Lisbon'}).format(new Date(m.sentAt))}</time></article>)}
    </div>
    <div className="aura-quick-actions"><button type="button" className="outline" disabled={blocked||cursors.length===1} onClick={()=>{if(permit()){setCursors(old=>old.slice(0,-1));refresh();}}}>Mais recentes</button><button type="button" className="outline" disabled={blocked||page.nextBefore===null} onClick={()=>{if(permit()){setCursors(old=>[...old,page.nextBefore]);refresh();}}}>Mais antigas</button></div>
    {!page.closed&&(audience==='student'||page.started)&&<form onSubmit={send}><label>Assunto<select aria-label="Assunto" value={topic} disabled={blocked} onChange={e=>setTopic(e.target.value as ConnectTopic)}>{Object.entries(connectTopics).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label><label>Mensagem<textarea required maxLength={2000} rows={4} value={draft} disabled={blocked} onChange={e=>setDraft(e.target.value)}/></label><p>{draft.length}/2000 caracteres</p><button disabled={blocked||!draft.trim()}>Enviar mensagem</button></form>}
    {!page.closed&&<button type="button" className="outline" disabled={blocked} onClick={()=>{if(permit()&&window.confirm('Encerrar definitivamente esta conversa? O histórico permanece acessível enquanto houver autorização.'))void transmit({kind:'close',threadId:page.threadId});}}>Encerrar conversa</button>}
   </>}
  </>}
 </section>;
}
