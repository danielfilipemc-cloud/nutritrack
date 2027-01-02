'use client';
import {useEffect,useRef,useState} from 'react';
import {db} from '../lib/supabase';
import {createNutritionPlanOfferPort} from '../lib/nutrition-plan-offer';
import {createPersonalPlanReader,type PersonalPlanScope} from '../lib/nutrition-personal-plan';
import {NutritionPersistenceError} from '../lib/nutrition-persistence';
import {nutritionError,staleNutrition} from '../lib/use-nutrition-resource';
import {NutritionStudentOfferControls} from './NutritionPlanOfferControls';
type Port=ReturnType<typeof createNutritionPlanOfferPort>;
type Reader=ReturnType<typeof createPersonalPlanReader>;
type Command=Parameters<Port['decide']>[0];
type Data={pending:Awaited<ReturnType<Port['pending']>>;accepted:Awaited<ReturnType<Port['accepted']>>;current:Awaited<ReturnType<Reader['read']>>};
/** Mount with a key per account, organization and student. `planVersion` changes when the
 * plan beside it may have changed; `draftOpen` keeps an unsaved plan draft from being overtaken. */
export default function NutritionStudentOfferPanel({organizationId,clientId,userId,active,planVersion,draftOpen,onDecided,onDenied,onStateChange,onWarning,onReload}:PersonalPlanScope&{active:boolean;planVersion:number;draftOpen:boolean;onDecided:()=>void;onDenied:()=>void;onStateChange:(dirty:boolean,pending:boolean)=>void;onWarning:(shown:boolean)=>void;onReload:()=>void}){
 const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setText]=useState({text:'',keep:false}),[attempt,setAttempt]=useState(0),[uncertain,setUncertain]=useState<Command|null>(null),[abandoned,setAbandoned]=useState(false);
 // Outcomes stay until something newer is known; faults disappear with the next read.
 const setMessage=(text:string,keep=false)=>setText({text,keep}),seenPlan=useRef(planVersion),refused=useRef(onDenied);refused.current=onDenied;
 const ports=useRef<{offers:Port;reader:Reader}|null>(null),notify=useRef(onStateChange);notify.current=onStateChange;
 // The transport lives as long as the identity: revalidating the session must not lose the answer to a write.
 useEffect(()=>{
  if(!db)return;const scope={organizationId,clientId,userId},item={offers:createNutritionPlanOfferPort(db,scope,'student'),reader:createPersonalPlanReader(db,scope)};ports.current=item;
  return()=>{item.offers.dispose();item.reader.dispose();if(ports.current===item)ports.current=null;notify.current(false,false);};
 },[organizationId,clientId,userId]);
 useEffect(()=>{notify.current(!!uncertain,busy||!!uncertain&&!abandoned);},[uncertain,abandoned,busy]);
 useEffect(()=>{
  setData(null);const item=ports.current;if(!active)return;if(!item){setLoading(false);setMessage('Serviço indisponível.');return;}
  const planChanged=seenPlan.current!==planVersion;seenPlan.current=planVersion;setText(old=>old.keep&&!planChanged?old:{text:'',keep:false});
  let valid=true;setLoading(true);
  void Promise.all([item.offers.pending(),item.offers.accepted(),item.reader.read()]).then(([pending,accepted,current])=>{if(valid)setData({pending,accepted,current});})
   .catch(e=>{if(!valid||staleNutrition(e))return;setMessage(nutritionError(e));if(e instanceof NutritionPersistenceError&&e.kind==='denied')refused.current();}).finally(()=>{if(valid)setLoading(false);});
  return()=>{valid=false;};
 },[organizationId,clientId,userId,active,attempt,planVersion]);
 function settled(command:Command,revision:number){
  setUncertain(null);setAbandoned(false);setMessage(command.operation==='accept'?`Plano aceite. É agora a versão ${revision} do teu plano pessoal.`:`Cópia retirada na versão ${revision}. O histórico foi preservado.`,true);
  setAttempt(n=>n+1);onDecided();
 }
 function fault(e:unknown){
  setMessage(nutritionError(e));if(e instanceof NutritionPersistenceError&&e.kind==='denied'){setData(null);onDenied();}
 }
 async function decide(input:Omit<Command,'requestId'>){
  const item=ports.current;if(!item||!active||busy||uncertain||draftOpen)return;const command={...input,requestId:crypto.randomUUID()};setBusy(true);setMessage('');
  try{const r=await item.offers.decide(command);if(ports.current===item)settled(command,r.personalRevision);}
  catch(e){
   if(ports.current!==item||staleNutrition(e))return;
   if(e instanceof NutritionPersistenceError&&e.kind==='uncertain'){setUncertain(command);setAbandoned(false);return;}
   if(e instanceof NutritionPersistenceError&&e.kind==='conflict'){setMessage('A entrega ou o teu plano mudou entretanto. Este pedido não alterou nada. Revê a versão atualizada e confirma de novo.',true);setAttempt(n=>n+1);onReload();return;}
   fault(e);
  }finally{if(ports.current===item)setBusy(false);}
 }
 async function check(){
  const item=ports.current,command=uncertain;if(!item||!command||busy)return;setBusy(true);
  try{
   const r=await item.offers.decisionStatus(command.requestId);if(ports.current!==item)return;
   if(!r){setMessage('Ainda não existe recibo. Isto não prova que o pedido foi recusado. Não repitas o pedido; volta a consultar mais tarde.',true);return;}
   if(r.offerId!==command.offerId||r.operation!==command.operation||r.expectedRevision!==command.expectedRevision)throw new NutritionPersistenceError('invalid-response');
   settled(command,r.personalRevision);
  }catch(e){if(ports.current===item&&!staleNutrition(e))fault(e);}
  finally{if(ports.current===item)setBusy(false);}
 }
 const shown=active?data:null,warning=shown?.accepted?.sourceState==='withdrawn'&&shown.current.status==='available',warn=useRef(onWarning);warn.current=onWarning;
 // Tells the page around it whether this panel is already showing the withdrawal of the plan in use.
 useEffect(()=>{warn.current(warning);},[warning]);useEffect(()=>()=>warn.current(false),[]);
 return <NutritionStudentOfferControls pending={shown?.pending??null} accepted={shown?.accepted??null} current={shown?.current??null} ready={!!shown} busy={busy||loading} draftOpen={draftOpen}
  message={loading&&active?'A carregar entregas…':message.text} uncertainRequest={uncertain?.requestId??null} abandoned={abandoned} onAbandon={()=>setAbandoned(true)}
  onCheckReceipt={()=>void check()} onReload={()=>{setMessage('');setAttempt(n=>n+1);onReload();}} onDecision={input=>void decide(input)}/>;
}
