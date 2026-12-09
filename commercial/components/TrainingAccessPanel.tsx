'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {createTrainingAccessPort,TrainingAccessError,type TrainingAccess,type TrainingAccessMode} from '../lib/training-access-port';
import {useDraftNavigation} from '../lib/use-draft-navigation';
const labels={none:'Sem competência',read:'Apenas consulta',write:'Consulta e prescrição'} as const;
export default function TrainingAccessPanel({org,userId,staff,owner,assigned,clientName,disabled,onBusy}:{org:string;userId:string;staff:string;owner:boolean;assigned:boolean;clientName?:string;disabled:boolean;onBusy:(busy:boolean)=>void}){
 const port=useMemo(()=>db&&staff?createTrainingAccessPort(db,org,userId,staff):null,[org,userId,staff]);
 const [data,setData]=useState<TrainingAccess|null>(null),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0),[message,setMessage]=useState(''),[uncertain,setUncertain]=useState(false);
 const pending=useRef(false),request=useRef<AbortController|null>(null),notify=useRef(onBusy);notify.current=onBusy;
 useDraftNavigation(()=>({dirty:false,pending:pending.current}),()=>setMessage('Aguarda a confirmação da alteração de competência.'));
 useEffect(()=>{
  if(!port||!db)return;const client=db,controller=new AbortController();request.current=controller;const {signal}=controller;
  setData(null);
  void(async()=>{try{
   const first=await nutritionRequest(signal,()=>client.auth.getUser());
   if(first.error||first.data.user?.id!==userId)throw Error();
   const v=await port.read(signal);
   const last=await nutritionRequest(signal,()=>client.auth.getUser());
   if(last.error||last.data.user?.id!==userId)throw Error();
   if(!signal.aborted){setData(v);setUncertain(false);}
  }catch{if(!signal.aborted)setMessage('Não foi possível verificar a competência de treino. Confirma o MFA recente.');}})();
  return()=>controller.abort();
 },[port,userId,revision]);
 useEffect(()=>{
  if(!db)return;const sub=db.auth.onAuthStateChange(()=>{request.current?.abort();setData(null);if(!pending.current)setRevision(n=>n+1);});
  return()=>{sub.data.subscription.unsubscribe();request.current?.abort();notify.current(false);};
 },[]);
 async function save(next:TrainingAccessMode){
  if(!port||!data||!owner||!data.canManage||disabled||pending.current||uncertain||next===data.mode)return;
  if(!window.confirm('Alterar a competência de treino para «'+labels[next]+'»? A alteração afeta todos os alunos já atribuídos a este profissional neste estabelecimento.'))return;
  pending.current=true;setBusy(true);notify.current(true);setMessage('');
  const controller=new AbortController();request.current=controller;
  try{
   const result=await port.save(data,next,controller.signal);
   if(!controller.signal.aborted){setData(result);setMessage('Competência atualizada.');}
   else{setData(null);setUncertain(true);setMessage('Resultado por confirmar. Atualiza antes de repetir.');}
  }catch(e){
   setData(null);setUncertain(true);
   setMessage(e instanceof TrainingAccessError&&e.kind==='conflict'?'A competência mudou. Atualiza antes de repetir.':'Não foi possível confirmar a alteração. Atualiza antes de repetir.');
  }finally{pending.current=false;setBusy(false);notify.current(false);}
 }
 return <section className="panel" aria-label="Competência de treino">
  <h2>Competência de treino</h2>
  <p>A competência é separada da atribuição ao aluno. Não concede acesso à recuperação privada nem a outras áreas.</p>
  {!staff?<p>Seleciona um profissional na área de competências.</p>:data?<><p>Competência atual: <strong>{labels[data.mode]}</strong></p>
  {clientName&&<p>{clientName}: {assigned?'atribuição existente':'sem atribuição'}. {assigned&&data.mode!=='none'?'Acesso de treino sujeito à sessão e ao estado do aluno.':'Sem acesso de treino por esta combinação.'}</p>}
  {owner&&data.canManage?<div className="aura-quick-actions">{(['read','write','none'] as const).map(m=><button type="button" className="outline" key={m} disabled={disabled||busy||uncertain||data.mode===m} onClick={()=>void save(m)}>{labels[m]}</button>)}</div>:<p>Só o proprietário pode alterar a competência.</p>}</>:<p>Competência por confirmar.</p>}
  <button type="button" className="outline" disabled={busy||disabled||!staff} onClick={()=>{setMessage('');setRevision(n=>n+1);}}>Atualizar competência de treino</button>
  <p role="status">{message}</p><p>As atribuições são geridas na secção de atribuições e abrangem as competências existentes do profissional. A alteração de treino não cria nem remove atribuições.</p>
 </section>;
}
