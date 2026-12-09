'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {createSharingPort,compositionFields,type ShareKind,type ShareField,type ShareCommand} from '../lib/student-sharing';
import {useDraftNavigation} from '../lib/use-draft-navigation';
import type {TrainingScope} from '../lib/training-contract';
export type ShareCandidate={id:string;label:string;sourceRevision:number;contextRevision:number|null;fields:ShareField[]};
export default function StaffSharingPanel({scope,userId,today,kind,candidates,enabled=true,disabled=false,onPending}:{scope:TrainingScope;userId:string;today:string;kind:ShareKind;candidates:ShareCandidate[];enabled?:boolean;disabled?:boolean;onPending?:(v:boolean)=>void}){
 const port=useMemo(()=>db?createSharingPort(db,scope,userId,today):null,[scope.organizationId,scope.clientId,userId,today]);
 const [data,setData]=useState<Awaited<ReturnType<NonNullable<typeof port>['list']>>|null>(null),[selection,setSelection]=useState(''),[fields,setFields]=useState<ShareField[]>([]),[revision,setRevision]=useState(0),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[message,setMessage]=useState('');
 const pending=useRef<ShareCommand|null>(null),running=useRef(false),request=useRef<AbortController|null>(null),notify=useRef(onPending);notify.current=onPending;
 useDraftNavigation(()=>({dirty:false,pending:running.current||pending.current!==null}),()=>setMessage('Confirma primeiro a operação de partilha.'));
 const source=candidates.find(x=>x.id===selection),previous=data?.items.find(x=>x.sourceId===selection);
 useEffect(()=>{
  if(!db)return;
  const sub=db.auth.onAuthStateChange((event,session)=>{request.current?.abort();setData(null);if(event==='SIGNED_OUT'||session?.user.id&&session.user.id!==userId){pending.current=null;notify.current?.(false);setUncertain(false);}if(!running.current)setRevision(n=>n+1);});
  return()=>{sub.data.subscription.unsubscribe();request.current?.abort();notify.current?.(false);};
 },[userId]);
 useEffect(()=>{
  const controller=new AbortController();request.current=controller;setData(null);
  if(!enabled||!port||!db)return()=>controller.abort();
  const client=db;
  void(async()=>{try{const first=await nutritionRequest(controller.signal,()=>client.auth.getUser());if(first.error||first.data.user?.id!==userId)throw Error();
   const v=await port.list(kind,controller.signal);
   const last=await nutritionRequest(controller.signal,()=>client.auth.getUser());if(last.error||last.data.user?.id!==userId)throw Error();
   if(!controller.signal.aborted)setData(v);
  }catch{if(!controller.signal.aborted)setMessage('Partilhas indisponíveis. Confirma o MFA recente.');}})();
  return()=>controller.abort();
 },[port,kind,userId,revision,enabled]);
 async function transmit(command:ShareCommand){
  if(!port||running.current||!enabled)return;running.current=true;pending.current=command;setBusy(true);notify.current?.(true);setMessage('');
  const controller=new AbortController();request.current=controller;
  try{await port.save(kind,command,controller.signal);if(controller.signal.aborted)throw Error();pending.current=null;setUncertain(false);setMessage(command.active?'Partilha confirmada.':'Partilha retirada.');setRevision(n=>n+1);}
  catch{setData(null);setUncertain(true);setMessage('Resultado não confirmado. Repete apenas o mesmo pedido ou consulta o estado antes de abandonar.');}
  finally{running.current=false;setBusy(false);notify.current?.(pending.current!==null);}
 }
 function prepare(active:boolean){
  if(!data?.canWrite||busy||uncertain||disabled||!selection||((!source||!data.recipient)&&active)||(!previous?.active&&!active))return;
  if(active&&data.hasMore&&!previous){setMessage('Lista incompleta; não é possível determinar a revisão inicial.');return;}
  if(active&&kind==='composition'&&!fields.length)return;
  if(!window.confirm(active?'Disponibilizar exclusivamente os campos selecionados desta versão à conta associada?':'Retirar esta partilha? O histórico interno permanece.'))return;
  const ref=active?source!:previous!;
  void transmit({sourceId:selection,expected:previous?.revision??0,sourceRevision:ref.sourceRevision,contextRevision:ref.contextRevision,fields:active?fields:[],active,recipient:active?data.recipient:null,requestId:crypto.randomUUID()});
 }
 function label(x:ShareField){return x==='due_on'?'Prazo':compositionFields[x];}
 return <section className="panel" aria-label={kind==='goal'?'Partilha de objetivos':'Partilha de composição corporal'}>
  <h2>{kind==='goal'?'Partilhar objetivos':'Partilhar composição corporal'}</h2><p>{kind==='goal'?'O título e estado são sempre incluídos; o prazo é opcional.':'Seleciona apenas os valores reportados a disponibilizar. O dia e o método BIA/DXA acompanham os valores. A avaliação base tem de estar publicada.'} Uma alteração da versão exige nova publicação.</p>
  <button type="button" className="outline" disabled={busy||!enabled} onClick={()=>setRevision(n=>n+1)}>Atualizar partilhas</button>
  {uncertain&&<div role="alert"><p>Resultado por confirmar. Não inicies uma nova partilha enquanto este pedido estiver pendente.</p><button disabled={busy||!enabled} type="button" onClick={()=>{if(pending.current&&window.confirm('Repetir exclusivamente o pedido original?'))void transmit(pending.current);}}>Repetir pedido de partilha</button>{data&&<button type="button" className="outline" disabled={busy} onClick={()=>{if(window.confirm('Já consultaste a lista atual? Abandonar o pedido local sem assumir que falhou?')){pending.current=null;setUncertain(false);notify.current?.(false);}}}>Abandonar pedido após consulta</button>}</div>}
  {data?<><label>Registo a partilhar<select value={selection} disabled={busy||uncertain||disabled} onChange={e=>{setSelection(e.target.value);setFields([]);}}><option value="">Escolher registo</option>{candidates.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}{data.items.filter(x=>!candidates.some(c=>c.id===x.sourceId)).map(x=><option key={x.sourceId} value={x.sourceId}>Partilha anterior · {x.sourceId.slice(-6)}</option>)}</select></label>
  {selection&&<><p>{previous?previous.visible?'Versão disponível ao aluno.':previous.active?'Versão já indisponível; confirma antes de publicar novamente.':'Partilha retirada.':'Sem partilha nesta lista.'}</p>{previous?.active&&<p>Campos anteriormente autorizados: {previous.fields.map(label).join(', ')||'Título e estado'}</p>}
  {source&&data.canWrite&&<fieldset disabled={busy||uncertain||disabled}><legend>Campos a disponibilizar</legend>{source.fields.map(f=><label key={f}><input type="checkbox" checked={fields.includes(f)} onChange={e=>setFields(old=>e.target.checked?[...old,f]:old.filter(x=>x!==f))}/>{label(f)}</label>)}</fieldset>}
  {data.canWrite&&<div className="aura-quick-actions"><button type="button" disabled={busy||uncertain||disabled||!source||kind==='composition'&&!fields.length||data.hasMore&&!previous||!data.recipient} onClick={()=>prepare(true)}>Publicar versão selecionada</button><button type="button" className="outline" disabled={busy||uncertain||disabled||!previous?.active} onClick={()=>prepare(false)}>Retirar partilha</button></div>}</>}
  {data.canWrite&&!data.recipient&&<p>Não existe conta de aluno elegível para nova publicação. Podes retirar uma partilha anterior.</p>}{data.hasMore&&<p>Lista limitada a 100 partilhas. Novas partilhas bloqueadas quando não é conhecida a revisão anterior.</p>}</>:<p>Partilhas por confirmar.</p>}
  <p role="status">{message}</p>
 </section>;
}
