'use client';
import {useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
import {db} from '../lib/supabase';
import {planAreaHash,studentPlanOffersEnabled} from '../lib/student-plan-offers';
import PlanSourceAlert from './PlanSourceAlert';
type Scope={organizationId:string;clientId:string};
/** The warning about a withdrawn plan on the student's entry page, because that page also shows the plan, and
 * the link to the deliveries. With delivery off only the warning remains. The link does not say whether a delivery is waiting. */
export default function StudentOffersEntry(){
 const entry=usePathname()==='/aluno',[userId,setUserId]=useState<string|null>(null),[linked,setLinked]=useState<{userId:string;scopes:Scope[];failed:boolean}|null>(null),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(!db||!entry)return;
  const {data}=db.auth.onAuthStateChange((_event,session)=>setUserId(session?.user.id??null));
  return()=>data.subscription.unsubscribe();
 },[entry]);
 // Same moment at which the plan below is read again: recovers from a failed read, notices a removed link.
 useEffect(()=>{if(!entry)return;const focus=()=>setAttempt(n=>n+1);window.addEventListener('focus',focus);return()=>window.removeEventListener('focus',focus);},[entry]);
 useEffect(()=>{
  if(!db||!entry||!userId)return;let valid=true;
  // A failed read hides the link but keeps checking the links already known.
  const failed=()=>{if(valid)setLinked(old=>({userId,scopes:old?.userId===userId?old.scopes:[],failed:true}));};
  void Promise.resolve(db.from('client_users').select('organization_id,client_id').eq('user_id',userId).is('revoked_at',null)).then(r=>{if(r.error||!r.data)return failed();if(valid)setLinked(r.data.length?{userId,scopes:r.data.map(x=>({organizationId:String(x.organization_id),clientId:String(x.client_id)})),failed:false}:null);}).catch(failed);
  return()=>{valid=false;};
 },[entry,userId,attempt]);
 if(!entry||!userId||linked?.userId!==userId)return null;
 return <><PlanSourceAlert scopes={linked.scopes} userId={userId} version={attempt} unverified={linked.failed} hint={linked.failed||!studentPlanOffersEnabled?'':'Abre a ligação abaixo para o rever.'} className="shell"/>{studentPlanOffersEnabled&&!linked.failed&&<nav className="shell" aria-label="Planos do profissional" style={{paddingBottom:0}}><a className="outline link" href={'/aluno/acompanhamento/conectado'+planAreaHash}>Ver planos enviados pelo profissional</a></nav>}</>;
}
