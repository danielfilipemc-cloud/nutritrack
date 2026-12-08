'use client';
import {useEffect,useRef,useState} from 'react';
import {db} from '../lib/supabase';
import {createPersonalPlanReader,type PersonalPlanScope,type PersonalPlanState} from '../lib/nutrition-personal-plan';
import {planChoiceDraft} from '../lib/nutrition-plan-draft';
import type {FoodDraft} from '../lib/nutrition-editor';
export default function PersonalPlanDraftCopy({scope,onCopy}:{scope:PersonalPlanScope;onCopy:(draft:FoodDraft[])=>void}){
 const [state,setState]=useState<PersonalPlanState|null>(null),[mealId,setMealId]=useState(''),[alternative,setAlternative]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const generation=useRef(0),working=useRef(false),reader=useRef<ReturnType<typeof createPersonalPlanReader>|null>(null),copy=useRef(onCopy);copy.current=onCopy;
 useEffect(()=>{const clear=()=>{generation.current++;reader.current?.dispose();reader.current=null;working.current=false;setBusy(false);setState(null);setMealId('');setAlternative('');setMessage('');};window.addEventListener('focus',clear);const sub=db?.auth.onAuthStateChange(clear);return()=>{generation.current++;reader.current?.dispose();window.removeEventListener('focus',clear);sub?.data.subscription.unsubscribe();};},[scope.organizationId,scope.clientId,scope.userId]);
 const meal=state?.body?.meals.find(m=>m.id===mealId);
 async function read(apply=false){
  if(!db||working.current)return;
  working.current=true;setBusy(true);setMessage('');const version=++generation.current;
  reader.current?.dispose();const repo=createPersonalPlanReader(db,scope);reader.current=repo;
  try{
   const next=await repo.read();if(version!==generation.current)return;
   if(apply&&state){const draft=planChoiceDraft(next,scope,{revision:state.revision,mealId,alternativeId:alternative||null});
    // A changed body under the same revision is invalid, not silently replaced.
    if(JSON.stringify(next.body)!==JSON.stringify(state.body))throw Error('O conteúdo do plano mudou. Volta a consultar.');
    copy.current(draft);return;
   }
   setState(next);setMealId('');setAlternative('');
   if(next.status!=='available')setMessage('Não existe um plano disponível para copiar.');
  }catch{if(version===generation.current){setState(null);setMealId('');setAlternative('');setMessage('Não foi possível confirmar a versão e o acesso ao plano. Consulta novamente; nada foi copiado.');}}
  finally{repo.dispose();if(reader.current===repo)reader.current=null;if(version===generation.current){working.current=false;setBusy(false);}}
 }
 return <details><summary>Usar uma refeição do meu plano como base</summary>
 <p>Copia apenas uma opção para um novo rascunho. Confirma o dia, tipo de refeição e as quantidades realmente consumidas antes de guardar. Não é uma ligação permanente ao plano.</p>
 <button type="button" className="outline" disabled={busy} onClick={()=>void read()}>Consultar plano para copiar</button>
 {message&&<p role="status">{message}</p>}
 {state?.status==='available'&&state.body&&<><p>{state.body.title} · versão {state.revision}</p>
 <label>Refeição do plano<select value={mealId} disabled={busy} onChange={e=>{setMealId(e.target.value);setAlternative('');}}><option value="">Escolher refeição</option>{state.body.meals.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
 {meal&&<label>Opção a copiar<select value={alternative} disabled={busy} onChange={e=>setAlternative(e.target.value)}><option value="">Opção principal</option>{meal.alternatives.map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</select></label>}
 <button type="button" className="outline" disabled={busy||!meal} onClick={()=>void read(true)}>Copiar para rascunho</button></>}
 </details>;
}
