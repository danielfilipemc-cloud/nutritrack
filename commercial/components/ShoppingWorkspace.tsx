'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {createAuthenticatedStudentOverviewPort} from '../lib/authenticated-student-overview-port';
import {loadShoppingPlan,initialShoppingChoices,shoppingRows,shoppingRemaining,shoppingText,continenteHandoff,shoppingCategories,formatShoppingGrams,defaultAdjustment,parsePantryStock,type ShoppingPlan,type ShoppingChoice,type ShoppingAdjustments,type ShoppingAdjustment,type ShoppingCategory} from '../lib/shopping-plan';
import type {StudentScope} from '../lib/authenticated-student-overview';
import {useDraftNavigation} from '../lib/use-draft-navigation';
type Guard={dirty:boolean;pending:boolean};
type Props={scope:StudentScope;userId:string;enabled:boolean;onGuardChange?:(g:Guard)=>void};
type Draft={source:string;days:number;choices:ShoppingChoice;adjustments:ShoppingAdjustments;dirty:boolean};
function fresh(plan:ShoppingPlan,days=1):Draft{return {source:JSON.stringify(plan),days,choices:initialShoppingChoices(plan,days),adjustments:{},dirty:false};}
export default function ShoppingWorkspace(p:Props){return <ScopedShopping key={p.userId+':'+p.scope.organizationId+':'+p.scope.clientId} {...p}/>;}
function ScopedShopping({scope,userId,enabled,onGuardChange}:Props){
 const [plan,setPlan]=useState<ShoppingPlan|null>(null),[draft,setDraft]=useState<Draft|null>(null),[status,setStatus]=useState<'loading'|'ready'|'denied'>('loading'),[revision,setRevision]=useState(0),[notice,setNotice]=useState(''),[onlyUnchecked,setOnlyUnchecked]=useState(false);
 const ctl=useRef<AbortController|null>(null),notify=useRef(onGuardChange),guard=useRef<Guard>({dirty:false,pending:false});notify.current=onGuardChange;
 guard.current={dirty:draft?.dirty??false,pending:false};
 useDraftNavigation(()=>guard.current,()=>{});
 useEffect(()=>{notify.current?.(guard.current);},[draft?.dirty]);
 useEffect(()=>()=>{ctl.current?.abort();notify.current?.({dirty:false,pending:false});},[]);
 const refresh=useCallback(()=>{ctl.current?.abort();setPlan(null);setStatus('loading');setRevision(n=>n+1);},[]);
 useEffect(()=>{
  if(!db)return;
  const sub=db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||session?.user.id&&session.user.id!==userId){setDraft(null);setOnlyUnchecked(false);}refresh();});
  const focus=()=>refresh(),visibility=()=>{if(document.visibilityState==='visible')refresh();},restore=(e:PageTransitionEvent)=>{if(e.persisted)refresh();};
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visibility);window.addEventListener('pageshow',restore);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pageshow',restore);};
 },[refresh,userId]);
 useEffect(()=>{
  const controller=new AbortController();ctl.current=controller;const {signal}=controller;setPlan(null);setStatus('loading');
  if(!enabled)return()=>controller.abort();
  void(async()=>{try{
   const client=db;if(!client)throw Error();
   const gate=createAuthenticatedStudentOverviewPort();
   const v=await loadShoppingPlan(gate,scope,userId,async s=>{const r=await nutritionRequest(s,x=>client.rpc('aura_student_nutrition_plan_read',{p_org:scope.organizationId,p_client:scope.clientId}).abortSignal(x));if(r.error)throw Error();return r.data;},signal);
   if(signal.aborted)return;
   setPlan(v);setDraft(old=>v.status!=='available'?null:old?.source===JSON.stringify(v)?old:fresh(v));setStatus('ready');
  }catch{if(!signal.aborted){setDraft(null);setStatus('denied');}}})();
  return()=>controller.abort();
 },[scope.organizationId,scope.clientId,userId,enabled,revision]);
 if(!enabled)return null;
 const current=plan&&draft&&draft.source===JSON.stringify(plan)&&status==='ready'&&plan.status==='available'?draft:null;
 const rows=plan&&current?shoppingRows(plan,current.days,current.choices):[];
 const adjustments=current?.adjustments??{};
 const invalidStock=rows.some(r=>{try{parsePantryStock(adjustments[r.key]?.stock??'');return false;}catch{return true;}});
 function reset(days:number){
  if(!plan||!current||days===current.days&& !current.dirty)return;
  if(current.dirty&&!window.confirm('Repor as opções principais e limpar as quantidades em casa, categorias e marcações?'))return;
  setDraft(fresh(plan,days));setOnlyUnchecked(false);setNotice('');
 }
 function changeCount(id:string,n:number){
  if(!plan||!current)return;
  const next={...current.choices,[id]:n};let nextRows;
  try{nextRows=shoppingRows(plan,current.days,next);}catch{setNotice('O total de opções da refeição não pode exceder os dias escolhidos.');return;}
  // Quantities may change; reset completion marks and retain stock/category only
  // for surviving exact ingredient identities.
  const surviving=Object.fromEntries(nextRows.filter(r=>Object.hasOwn(current.adjustments,r.key)).map(r=>[r.key,{...current.adjustments[r.key],checked:false}]));
  setDraft({...current,choices:next,adjustments:surviving,dirty:true});setNotice('');
 }
 function adjust(key:string,patch:Partial<ShoppingAdjustment>){
  if(!current)return;
  setDraft({...current,dirty:true,adjustments:{...current.adjustments,[key]:{...(current.adjustments[key]??defaultAdjustment()),...patch}}});
 }
 async function exportList(merchant=false){
  if(!plan||!current||invalidStock||!rows.length)return;
  if(merchant){try{const preview=continenteHandoff(rows,adjustments);if(!window.confirm('Confirma que as descrições não contêm dados pessoais ou clínicos. O ficheiro inclui só os ingredientes por adquirir, em gramas, para reveres antes de entregar ao ChatGPT/Continente. Não será enviado nem efetuada uma compra.\n\n'+preview))return;}catch{setNotice('Não existem linhas por adquirir para preparar.');return;}}
  // Re-read and reauthorize the plan before exporting; no stale export after withdrawal.
  const controller=new AbortController();ctl.current?.abort();ctl.current=controller;setPlan(null);setStatus('loading');
  try{
   const client=db;if(!client)throw Error();
   const freshPlan=await loadShoppingPlan(createAuthenticatedStudentOverviewPort(),scope,userId,async s=>{const r=await nutritionRequest(s,x=>client.rpc('aura_student_nutrition_plan_read',{p_org:scope.organizationId,p_client:scope.clientId}).abortSignal(x));if(r.error)throw Error();return r.data;},controller.signal);
   if(controller.signal.aborted)return;
   if(JSON.stringify(freshPlan)!==current.source){setPlan(freshPlan);setDraft(freshPlan.status==='available'?fresh(freshPlan):null);setStatus('ready');setNotice('O plano mudou. Revê a lista antes de exportar.');return;}
   const value=merchant?continenteHandoff(rows,adjustments):shoppingText(rows,adjustments,current.days,plan.revision),url=URL.createObjectURL(new Blob([value],{type:merchant?'application/json':'text/plain;charset=utf-8'})),link=document.createElement('a');
   link.href=url;link.download=merchant?'aura-continente.json':'aura-lista-compras.txt';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   setPlan(freshPlan);setStatus('ready');setNotice('Lista exportada. O ficheiro fica fora da área privada; guarda-o com cuidado.');
  }catch{if(!controller.signal.aborted){setDraft(null);setStatus('denied');setNotice('Não foi possível confirmar o plano. Não foi exportado nenhum ficheiro.');}}
 }
 return <section className="panel aura-shopping" aria-label="Lista de compras"><header><span className="eyebrow">AURA SHOPPING</span><h2>As minhas compras</h2><p>Organiza as quantidades do plano alimentar em função das opções que pretendes preparar. Não são registos de consumo nem uma recomendação de alteração ao plano.</p></header>
 <button type="button" className="outline" onClick={refresh}>Atualizar plano da lista</button><p role="status">{notice}</p>
 {status==='loading'?<p>A verificar o plano publicado…</p>:status==='denied'?<p role="alert">Lista indisponível. Confirma a sessão, o vínculo e o plano.</p>:plan?.status==='none'?<p>Não existe um plano alimentar disponibilizado.</p>:plan?.status==='withdrawn'?<p>O plano foi retirado. Não é apresentada uma lista antiga.</p>:current&&plan&&<>
 <p>Versão {plan.revision} · lista temporária enquanto manténs esta área aberta. Não é guardada no navegador nem enviada a supermercados.</p>
 <label>Período de compras<select aria-label="Período de compras" value={current.days} onChange={e=>reset(Number(e.target.value))}>{[1,2,3,4,5,6,7].map(n=><option key={n} value={n}>{n} {n===1?'dia':'dias'}</option>)}</select></label>
 <details open><summary>Escolher refeições e alternativas</summary><p>Indica quantas vezes preparas cada opção no período. O total por refeição não pode exceder {current.days}. Para trocar uma opção, reduz primeiro a frequência da anterior. Zero exclui uma opção; não significa que devas saltar refeições.</p>
 {plan.meals.map(m=><fieldset key={m.id}><legend>{m.label}</legend>{m.options.map(o=><label key={o.id}>{o.label} · {m.label}<select aria-label={m.label+' — '+o.label} value={current.choices[o.id]} onChange={e=>changeCount(o.id,Number(e.target.value))}>{Array.from({length:current.days+1},(_,i)=><option key={i} value={i}>{i} {i===1?'vez':'vezes'}</option>)}</select></label>)}<p>{m.options.reduce((s,o)=>s+current.choices[o.id],0)} de {current.days} preparações selecionadas</p></fieldset>)}
 <button type="button" className="outline" onClick={()=>reset(current.days)}>Repor opções principais</button></details>
 <p>As quantidades mantêm o estado indicado no plano. Não são automaticamente convertidas de cozinhado para cru, de gramas para embalagens ou para número de unidades. Ingredientes com descrições/composição diferentes mantêm-se separados. Confirma os pesos e o estado de preparação com o profissional.</p>
 <p>{rows.length} linhas · {rows.filter(r=>adjustments[r.key]?.checked).length} marcadas</p>
 <label><input type="checkbox" checked={onlyUnchecked} onChange={e=>setOnlyUnchecked(e.target.checked)}/> Mostrar apenas linhas por marcar</label>
 {!rows.length?<p>Não selecionaste nenhuma preparação.</p>:Object.entries(shoppingCategories).map(([category,label])=>{
  const group=rows.filter(r=>(adjustments[r.key]?.category??'unclassified')===category&&(!onlyUnchecked||!adjustments[r.key]?.checked));
  if(!group.length)return null;
  return <section key={category} aria-label={label} className="aura-shopping-group"><h3>{label}</h3>{group.map((row)=>{
   const a=adjustments[row.key]??defaultAdjustment();let remaining:number|null=null;try{remaining=shoppingRemaining(row,a.stock);}catch{/* invalid input is visible, export disabled */}
   const occurrence=row.ambiguousLabel?rows.filter(r=>r.label===row.label).findIndex(r=>r.key===row.key)+1:0;
   const name=row.label+(occurrence?' · registo '+occurrence:'');
   return <article key={row.key} className="aura-shopping-item" aria-label={name}><h4>{name}</h4>{row.ambiguousLabel&&<p>Descrição repetida com composição diferente. Confirma se se trata do mesmo alimento.</p>}
    <p>Planeado: {formatShoppingGrams(row.plannedMilliGrams)}</p><label>Em casa (g)<input aria-label={'Em casa — '+name} inputMode="decimal" maxLength={11} value={a.stock} aria-invalid={remaining===null} onChange={e=>adjust(row.key,{stock:e.target.value,checked:false})}/></label>
    {remaining===null?<p role="alert">Quantidade inválida. Usa gramas, até três casas decimais.</p>:<p><strong>A adquirir: {formatShoppingGrams(remaining)}</strong></p>}
    <label>Categoria<select aria-label={'Categoria — '+name} value={a.category} onChange={e=>adjust(row.key,{category:e.target.value as ShoppingCategory})}>{Object.entries(shoppingCategories).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label><input type="checkbox" checked={a.checked} onChange={e=>adjust(row.key,{checked:e.target.checked})}/> Marcar {name}</label>
   </article>;
  })}</section>;
 })}
 <button type="button" disabled={invalidStock||!rows.length} onClick={()=>void exportList()}>Exportar lista de compras</button><button type="button" className="outline" disabled={invalidStock||!rows.length} onClick={()=>void exportList(true)}>Preparar lista para Continente</button><p>Exportação local opcional. Para pesquisar produtos, entrega o ficheiro revisto ao ChatGPT com a ligação Continente. Não existe acesso direto ao carrinho a partir do AURA.</p>
 </>}
 </section>;
}
