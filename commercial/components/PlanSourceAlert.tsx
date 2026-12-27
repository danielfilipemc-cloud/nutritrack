'use client';
import {useEffect,useState} from 'react';
import {db} from '../lib/supabase';
import {NutritionPersistenceError} from '../lib/nutrition-persistence';
import {readPlanSourceWithdrawn} from '../lib/plan-source-alert';
type Scope={organizationId:string;clientId:string};
/** Safety warning beside any page that shows the plan. A change of `version` reads again without
 * hiding a warning already shown; a failed read is said, never taken as "all is well", and never weakens
 * a withdrawal already known. `unverified` means that the caller could not even list what to check.
 * `covered` means that another panel is showing the same withdrawal: this one stays silent but remembers it.
 * `decisions` changes when the student accepts or withdraws a plan: what was known was about the previous one. */
export default function PlanSourceAlert({scopes,userId,version,decisions=0,enabled=true,unverified=false,covered=false,hint,className='panel'}:{scopes:readonly Scope[];userId:string;version:number|string;decisions?:number;enabled?:boolean;unverified?:boolean;covered?:boolean;hint:string;className?:string}){
 const key=JSON.stringify([userId,scopes.map(s=>[s.organizationId,s.clientId]),decisions]);
 const [result,setResult]=useState<{key:string;state:'quiet'|'withdrawn'|'unknown'}|null>(null);
 useEffect(()=>{
  const client=db;if(!client||!enabled)return;const controller=new AbortController(),[user,list]=JSON.parse(key) as [string,[string,string][],number];
  void Promise.all(list.map(([organizationId,clientId])=>readPlanSourceWithdrawn(client,{organizationId,clientId,userId:user},controller.signal).then(w=>w?'withdrawn' as const:'quiet' as const)
   // Without access the plan itself is not shown either.
   .catch(e=>e instanceof NutritionPersistenceError&&e.kind==='denied'?'quiet' as const:'unknown' as const)))
   .then(all=>{if(controller.signal.aborted)return;const state=all.includes('withdrawn')?'withdrawn':all.includes('unknown')?'unknown':'quiet';
    setResult(old=>state==='unknown'&&old?.key===key&&old.state==='withdrawn'?old:{key,state});});
  return()=>controller.abort();
 },[key,version,enabled]);
 useEffect(()=>{if(covered)setResult(old=>old?.key===key&&old.state==='withdrawn'?old:{key,state:'withdrawn'});},[covered,key]);
 const known=result?.key===key?result.state:'quiet',state=known==='quiet'&&unverified?'unknown':known;
 if(covered||state==='quiet')return null;
 return <section className={className} aria-label="Aviso sobre o plano alimentar">{state==='withdrawn'
  ?<aside role="alert"><strong>Atenção: o profissional retirou um plano que aceitaste.</strong><p>Não continues a utilizar esse plano sem confirmar as instruções com o profissional. A tua cópia não foi apagada.{hint&&' '+hint}</p></aside>
  :<p role="status">Não foi possível confirmar se o profissional retirou o teu plano. Atualiza a página antes de o usares.</p>}</section>;
}
