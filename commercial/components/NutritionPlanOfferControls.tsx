'use client';
// Presentation only, mounted by the scoped offer panels behind NEXT_PUBLIC_AURA_PLAN_OFFERS.
// No direct DB access, new client, storage or implicit write.
import React from 'react';
import type {createNutritionPlanOfferPort} from '../lib/nutrition-plan-offer';
import type {DocumentVersion} from '../lib/nutrition-document-persistence';
import type {FrozenDish,PlanBody} from '../lib/nutrition-document-command';
import {planDeliveryBytes,planDeliveryLimit} from '../lib/nutrition-plan-handoff';
import type {PersonalPlanState} from '../lib/nutrition-personal-plan';
type Port=ReturnType<typeof createNutritionPlanOfferPort>;
type Recipient=Awaited<ReturnType<Port['recipient']>>;
type Offers=Awaited<ReturnType<Port['staffOffers']>>;
type Pending=Awaited<ReturnType<Port['pending']>>;
type Accepted=Awaited<ReturnType<Port['accepted']>>;
type OfferInput=Omit<Parameters<Port['offer']>[0],'requestId'>;
type DecisionInput=Omit<Parameters<Port['decide']>[0],'requestId'>;
type StatusProps={busy:boolean;uncertainRequest:string|null;onCheckReceipt:()=>void;onReload:()=>void;message:string;uncertainCancel?:boolean;abandoned?:boolean;onAbandon?:()=>void};
const date=(v:string)=>new Intl.DateTimeFormat('pt-PT',{dateStyle:'short',timeStyle:'short'}).format(new Date(v));
function Status({busy,uncertainRequest,onCheckReceipt,onReload,message,uncertainCancel,abandoned,onAbandon}:StatusProps){
 return <><p role="status">{message}</p>{uncertainRequest&&<aside role="alert"><p>Resultado por confirmar. Não inicies outro pedido nem interpretes a ausência de recibo como recusa.</p><p>Referência: <code>{uncertainRequest}</code></p><button type="button" disabled={busy} onClick={onCheckReceipt}>{uncertainCancel?'Verificar estado da entrega':'Consultar recibo'}</button>{onAbandon&&!abandoned&&<button type="button" className="outline" disabled={busy} onClick={()=>{if(window.confirm('Sair não cancela a operação no servidor. Guarda a referência e revê as entregas antes de repetir. Queres permitir a saída?'))onAbandon();}}>Permitir saída sem repetir</button>}{abandoned&&<p>Saída permitida. O pedido não foi cancelado e continua por confirmar nesta vista.</p>}</aside>}<button type="button" className="outline" disabled={busy||!!uncertainRequest} onClick={onReload}>Atualizar entregas</button></>;
}
function FrozenPortions({dish}:{dish:FrozenDish}){
 const items=dish.source==='manual'?dish.items:dish.snapshot.items;
 return <>{dish.source==='recipe'&&<><p>{dish.snapshot.title} · receita versão {dish.revision}</p>{dish.snapshot.notes&&<p>{dish.snapshot.notes}</p>}</>}<ul>{items.map((item,i)=><li key={i}>{item.label} · {item.quantity.amount} g</li>)}</ul></>;
}
function PlanPreview({body}:{body:PlanBody<FrozenDish>}){
 return <><h4>{body.title}</h4>{body.notes&&<p>{body.notes}</p>}{body.meals.map(m=><section key={m.id}><h5>{m.label}{m.time?' · '+m.time:''}</h5><FrozenPortions dish={m.primary}/>{m.alternatives.map(a=><details key={a.id}><summary>Alternativa: {a.label}</summary><FrozenPortions dish={a.dish}/></details>)}</section>)}<p>As alternativas não são somadas. O plano não regista consumo.</p></>;
}
export function NutritionStaffOfferControls(props:StatusProps&{
 publication:DocumentVersion|null;recipient:Recipient;offers:Offers;ready:boolean;
 onOffer:(input:OfferInput)=>void;onCancel:(offerId:string)=>void;onMore:()=>void
}){
 const {publication,recipient,offers,ready,busy,uncertainRequest,onOffer,onCancel,onMore}=props;
 const [confirmed,setConfirmed]=React.useState(''),[cancelConfirmed,setCancelConfirmed]=React.useState('');
 const source=publication?.kind==='plan'&&publication.status==='published'?publication:null,tooLarge=!!source&&planDeliveryBytes(source.body)>planDeliveryLimit;
 const confirmationKey=source&&recipient?JSON.stringify([source.documentId,source.revision,recipient.recipientId,recipient.linkedAt,recipient.clientName]):'';
 const blocked=!ready||busy||!!uncertainRequest;
 return <section className="panel" aria-label="Entrega de plano nutricional" aria-busy={busy}>
  <h3>Disponibilizar plano ao aluno</h3><p>A publicação é distinta da entrega. O aluno decide se aceita a cópia pessoal. A aceitação e os dados privados não são consultáveis aqui.</p>
  <Status {...props}/>
  {ready&&<>{source?<><p>Publicação selecionada: {source.body.title}, versão {source.revision}.</p><details><summary>Rever publicação exata</summary><PlanPreview body={source.body as PlanBody<FrozenDish>}/></details>
  {tooLarge?<p role="alert">Este plano é demasiado grande para ser entregue ao aluno. Encurta as notas ou reduz as alternativas, publica uma nova versão e escolhe-a de novo.</p>:!recipient?<p>Sem conta verificada neste acompanhamento.</p>:<fieldset disabled={blocked}><legend>Aluno associado</legend>
   <p><strong>{recipient.clientName}</strong> · vínculo desde {date(recipient.linkedAt)}.</p>
   <p>Uma nova disponibilização substitui entregas anteriores desta publicação, sem apagar cópias pessoais aceites.</p>
   <label><input type="checkbox" checked={!!confirmationKey&&confirmed===confirmationKey} onChange={e=>setConfirmed(e.target.checked?confirmationKey:'')}/> Confirmei o aluno associado e a versão do plano.</label>
   <button type="button" disabled={!recipient||!confirmationKey||confirmed!==confirmationKey} onClick={()=>{if(blocked||!source||!recipient||confirmed!==confirmationKey)return;setConfirmed('');onOffer({recipientId:recipient.recipientId,linkedAt:recipient.linkedAt,documentId:source.documentId,documentRevision:source.revision});}}>Disponibilizar versão</button>
  </fieldset>}</>:<p>Seleciona um plano publicado para disponibilizar.</p>}
  <h4>As minhas entregas</h4>{offers.offers.length===0&&<p>Sem entregas nesta página.</p>}{offers.offers.map(o=><article key={o.offerId}><p>{o.documentTitle} · versão {o.documentRevision} · {date(o.createdAt)}</p><p>{o.cancelled?'Cancelada':!o.sourceAvailable?'Publicação substituída ou retirada':'Publicação disponível'}. Este estado não informa se o aluno aceitou.</p>
   {!o.cancelled&&<fieldset disabled={blocked}><label><input type="checkbox" checked={cancelConfirmed===o.offerId} onChange={e=>setCancelConfirmed(e.target.checked?o.offerId:'')}/> Confirmo o cancelamento da disponibilização, sem apagar cópias pessoais aceites.</label><button type="button" disabled={cancelConfirmed!==o.offerId} onClick={()=>{if(blocked||cancelConfirmed!==o.offerId)return;setCancelConfirmed('');onCancel(o.offerId);}}>Cancelar entrega</button></fieldset>}</article>)}
  {offers.nextCursor&&<button type="button" disabled={blocked} onClick={onMore}>Carregar mais entregas</button>}</>}
 </section>;
}
export function NutritionStudentOfferControls(props:StatusProps&{
 pending:Pending;accepted:Accepted;current:PersonalPlanState|null;ready:boolean;draftOpen?:boolean;onDecision:(input:DecisionInput)=>void
}){
 const {pending,accepted,current,ready,busy,uncertainRequest,draftOpen,onDecision}=props;
 const [confirmed,setConfirmed]=React.useState('');
 const blocked=!ready||busy||!!uncertainRequest||!current||!!draftOpen;
 const acceptKey=pending&&current?JSON.stringify(['accept',pending.offerId,pending.sourceHash,current.revision]):'';
 const withdrawKey=accepted&&current&&accepted.isCurrent&&current.status==='available'&&current.revision===accepted.acceptedRevision?JSON.stringify(['withdraw',accepted.offerId,accepted.sourceHash,current.revision]):'';
 function decide(operation:'accept'|'withdraw'){
  const offer=operation==='accept'?pending:accepted,key=operation==='accept'?acceptKey:withdrawKey;
  if(blocked||!current||!offer||!key||confirmed!==key)return;
  setConfirmed('');onDecision({offerId:offer.offerId,sourceHash:offer.sourceHash,expectedRevision:current.revision,operation});
 }
 return <section className="panel" aria-label="Planos disponibilizados" aria-busy={busy}>
  <h3>Planos disponibilizados pelo profissional</h3><p>És tu que decides se aceitas. O profissional não recebe acesso ao teu diário, alterações ou feedback privado.</p>
  <Status {...props}/>
  {ready&&draftOpen&&(pending||withdrawKey)&&<p>Tens alterações ao plano ou feedback por guardar. Guarda ou descarta esse rascunho antes de aceitar ou retirar um plano. Se já não o conseguires ver, sai desta área e confirma que o descartas.</p>}
  {ready&&<>{pending?<article><p>Nova versão profissional {pending.documentRevision}.</p><PlanPreview body={pending.source}/>
   <p>{current?.revision? 'Aceitar cria uma nova versão do teu plano pessoal. As versões anteriores ficam no histórico.':'Aceitar cria o teu primeiro plano pessoal.'} Confirma os ingredientes, porções e notas antes de aceitar. A cópia pessoal conserva as receitas congeladas, incluindo os títulos, instruções e porções. Revê essas instruções antes de aceitar.</p>
   <fieldset disabled={blocked}><label><input type="checkbox" checked={!!acceptKey&&confirmed===acceptKey} onChange={e=>setConfirmed(e.target.checked?acceptKey:'')}/> Li esta versão e aceito criar uma nova versão do meu plano pessoal.</label><button type="button" disabled={!acceptKey||confirmed!==acceptKey} onClick={()=>decide('accept')}>Aceitar plano</button></fieldset></article>:<p>Sem novas entregas disponíveis.</p>}
   {accepted&&<article><h4>Última referência aceite</h4><p>Publicação {accepted.documentRevision} · versão pessoal aceite {accepted.acceptedRevision}.</p>{accepted.sourceState==='withdrawn'?<aside role="alert"><strong>Atenção: o profissional retirou a publicação original.</strong><p>Não continues a utilizar este plano sem confirmar as instruções com o profissional. A cópia pessoal não foi apagada. {accepted.isCurrent?'Podes retirar a tua cópia abaixo.':current?.status==='withdrawn'?'O teu plano pessoal já está retirado.':'Já tens uma versão posterior: revê-a com o profissional antes de continuar.'}</p></aside>:<p>{accepted.sourceState==='available'?'A publicação original continua disponível.':accepted.sourceState==='superseded'?'A publicação original foi substituída por outra versão.':accepted.sourceState==='authority_lost'?'O profissional deixou de ter autorização para esta entrega.':'A disponibilização original foi cancelada.'} {!accepted.sourceAvailable&&'A cópia pessoal não foi apagada.'}</p>}<p>{accepted.isCurrent?'A cópia aceite ainda é a versão corrente.':current?.status==='withdrawn'?'O teu plano pessoal está retirado; o histórico foi preservado.':'O teu plano já tem uma versão posterior.'}</p><details><summary>Consultar referência original</summary><PlanPreview body={accepted.source}/></details>
    {withdrawKey&&<fieldset disabled={blocked}><label><input type="checkbox" checked={confirmed===withdrawKey} onChange={e=>setConfirmed(e.target.checked?withdrawKey:'')}/> Confirmo a retirada desta cópia, mantendo o histórico.</label><button type="button" disabled={confirmed!==withdrawKey} onClick={()=>decide('withdraw')}>Retirar a minha cópia</button></fieldset>}
   </article>}</>}
 </section>;
}
