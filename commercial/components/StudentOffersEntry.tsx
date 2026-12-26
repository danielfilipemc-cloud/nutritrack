'use client';
import {useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
import {db} from '../lib/supabase';
import {planAreaHash} from '../lib/student-plan-offers';
/** Link from the student's entry page to the deliveries. It does not say whether one is waiting. */
export default function StudentOffersEntry(){
 const entry=usePathname()==='/aluno',[userId,setUserId]=useState<string|null>(null),[linkedFor,setLinkedFor]=useState<string|null>(null),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(!db||!entry)return;
  const {data}=db.auth.onAuthStateChange((_event,session)=>setUserId(session?.user.id??null));
  return()=>data.subscription.unsubscribe();
 },[entry]);
 // Same moment at which the plan below is read again: recovers from a failed read, notices a removed link.
 useEffect(()=>{if(!entry)return;const focus=()=>setAttempt(n=>n+1);window.addEventListener('focus',focus);return()=>window.removeEventListener('focus',focus);},[entry]);
 useEffect(()=>{
  if(!db||!entry||!userId)return;let valid=true;
  void Promise.resolve(db.from('client_users').select('client_id').eq('user_id',userId).is('revoked_at',null).limit(1)).then(r=>{if(valid)setLinkedFor(!r.error&&r.data?.length?userId:null);}).catch(()=>{if(valid)setLinkedFor(null);});
  return()=>{valid=false;};
 },[entry,userId,attempt]);
 if(!entry||!userId||linkedFor!==userId)return null;
 return <nav className="shell" aria-label="Planos do profissional" style={{paddingBottom:0}}><a className="outline link" href={'/aluno/acompanhamento/conectado'+planAreaHash}>Ver planos enviados pelo profissional</a></nav>;
}
