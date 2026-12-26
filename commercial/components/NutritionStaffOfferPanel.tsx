'use client';
import {useEffect,useRef,useState} from 'react';
import {createNutritionPlanOfferPort} from '../lib/nutrition-plan-offer';
import type {DocumentVersion} from '../lib/nutrition-document-persistence';
import {NutritionPersistenceError} from '../lib/nutrition-persistence';
import {useNutritionResource,nutritionError,staleNutrition,type NutritionContext} from '../lib/use-nutrition-resource';
import {NutritionStaffOfferControls} from './NutritionPlanOfferControls';
type Port=ReturnType<typeof createNutritionPlanOfferPort>;
type Offers=Awaited<ReturnType<Port['staffOffers']>>;
type OfferCommand=Parameters<Port['offer']>[0];
type Uncertain={type:'offer';command:OfferCommand}|{type:'cancel';offerId:string};
/** Delivery controller for the professional. The request identity exists before the
 * write; an unknown result is only ever resolved by reading, never by sending again. */
export default function NutritionStaffOfferPanel({publication,onStateChange,...context}:NutritionContext&{publication:DocumentVersion|null;onStateChange:(dirty:boolean,pending:boolean)=>void}){
 const resource=useNutritionResource(context,'offers',client=>createNutritionPlanOfferPort(client,{organizationId:context.org,clientId:context.clientId,userId:context.userId},'staff'),async port=>({recipient:await port.recipient(),offers:await port.staffOffers()}));
 const [extra,setExtra]=useState<Offers|null>(null),[message,setText]=useState({text:'',keep:false}),[uncertain,setUncertain]=useState<Uncertain|null>(null),[abandoned,setAbandoned]=useState(false);
 const setMessage=(text:string,keep=false)=>setText({text,keep});
 const notify=useRef(onStateChange);notify.current=onStateChange;
 useEffect(()=>{setExtra(null);if(resource.data)setText(old=>old.keep?old:{text:'',keep:false});},[resource.data]);
 // Publishing or withdrawing beside this panel changes what the listed deliveries mean.
 const source=publication?publication.documentId+':'+publication.revision:'',seen=useRef(source),reload=useRef(resource);reload.current=resource;
 useEffect(()=>{if(seen.current===source)return;seen.current=source;if(!reload.current.busy)reload.current.refresh();},[source]);
 useEffect(()=>{notify.current(!!uncertain,resource.busy||!!uncertain&&!abandoned);},[uncertain,abandoned,resource.busy]);
 useEffect(()=>()=>notify.current(false,false),[]);
 const first=resource.data?.offers,offers:Offers={offers:[...(first?.offers||[]),...(extra?.offers||[])],nextCursor:extra?extra.nextCursor:first?.nextCursor??null};
 function settled(text:string){setUncertain(null);setAbandoned(false);setMessage(text,true);resource.refresh();}
 function failed(e:unknown,pending:Uncertain){
  if(staleNutrition(e))return;
  if(e instanceof NutritionPersistenceError&&e.kind==='uncertain'){setUncertain(pending);setAbandoned(false);setMessage('');return;}
  if(e instanceof NutritionPersistenceError&&e.kind==='conflict'){setMessage('A publicação, o vínculo ou a entrega mudou entretanto. Nada foi alterado por este pedido. Revê os dados atualizados e confirma de novo.',true);resource.refresh();return;}
  setMessage(nutritionError(e));
 }
 async function offer(input:Omit<OfferCommand,'requestId'>){
  if(uncertain||resource.busy)return;const command={...input,requestId:crypto.randomUUID()};setMessage('');
  try{await resource.run(port=>port.offer(command),true);settled('Versão disponibilizada. O aluno decide se a aceita.');}catch(e){failed(e,{type:'offer',command});}
 }
 async function cancel(offerId:string){
  if(uncertain||resource.busy)return;setMessage('');
  try{await resource.run(port=>port.cancel(offerId),true);settled('Entrega cancelada. As cópias pessoais já aceites não foram apagadas.');}catch(e){failed(e,{type:'cancel',offerId});}
 }
 async function check(){
  if(!uncertain||resource.busy)return;const item=uncertain;
  try{
   if(item.type==='offer'){
    const r=await resource.run(port=>port.offerStatus(item.command.requestId));
    if(!r){setMessage('Ainda não existe recibo. Isto não prova que o pedido foi recusado. Não repitas o pedido; volta a consultar mais tarde.',true);return;}
    if(r.recipientId!==item.command.recipientId||r.documentId!==item.command.documentId||r.documentRevision!==item.command.documentRevision)throw new NutritionPersistenceError('invalid-response');
    settled('Entrega confirmada pelo recibo.');return;
   }
   // Cancellation has no receipt: only the listed state of this exact offer is evidence.
   const found=await resource.run(async port=>{
    let after:string|null=null;
    for(let page=0;page<50;page++){const list:Offers=await port.staffOffers(after),row=list.offers.find(o=>o.offerId===item.offerId);if(row)return row;if(!list.nextCursor)return null;after=list.nextCursor;}
    return null;
   });
   if(!found){setMessage('Não foi possível encontrar esta entrega na lista. O resultado continua por confirmar.',true);return;}
   // Cancelling the same offer again is idempotent, so an active offer may be cancelled anew by explicit choice.
   settled(found.cancelled?'Cancelamento confirmado na lista de entregas.':'A entrega ainda consta como ativa. Se continuares a querer cancelá-la, confirma de novo abaixo.');
  }catch(e){if(!staleNutrition(e))setMessage(nutritionError(e));}
 }
 async function more(){
  if(!offers.nextCursor)return;const after=offers.nextCursor;
  try{const next=await resource.run(port=>port.staffOffers(after));setExtra(old=>({offers:[...(old?.offers||[]),...next.offers],nextCursor:next.nextCursor}));}catch(e){if(!staleNutrition(e))setMessage(nutritionError(e));}
 }
 return <NutritionStaffOfferControls publication={publication} recipient={resource.data?.recipient??null} offers={offers} ready={resource.ready&&resource.canWrite} busy={resource.busy||resource.loading}
  message={resource.loading?'A carregar entregas…':resource.message||message.text} uncertainRequest={uncertain?uncertain.type==='offer'?uncertain.command.requestId:uncertain.offerId:null} uncertainCancel={uncertain?.type==='cancel'} abandoned={abandoned}
  onAbandon={()=>setAbandoned(true)} onCheckReceipt={()=>void check()} onReload={()=>{setMessage('');resource.refresh();}} onOffer={input=>void offer(input)} onCancel={id=>void cancel(id)} onMore={()=>void more()}/>;
}
