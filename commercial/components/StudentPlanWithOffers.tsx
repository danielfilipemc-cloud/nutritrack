'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {StudentScope} from '../lib/authenticated-student-overview';
import {combineGuards,type ConnectedGuard} from '../lib/connected-student-context';
import NutritionStudentOfferPanel from './NutritionStudentOfferPanel';
import PersonalMealPlan from './PersonalMealPlan';
const clean:ConnectedGuard={dirty:false,pending:false};
/** Places the deliveries above the unchanged personal plan. Both report unsaved work;
 * neither report may erase the other's. The withdrawal warning lives in the page around this one, so that
 * it survives a change of area: `onWarning` says when the panel already shows it, `onPlanChange` when to check again. */
export default function StudentPlanWithOffers({scope,userId,active,onGuardChange,onWarning,onPlanChange}:{scope:StudentScope;userId:string;active:boolean;onGuardChange:(guard:ConnectedGuard)=>void;onWarning:(shown:boolean)=>void;onPlanChange:(decided:boolean)=>void}){
 const guards=useRef({offer:clean,plan:clean});
 const [draftOpen,setDraftOpen]=useState(false),[deciding,setDeciding]=useState<'no'|'waiting'|'left'>('no'),[planVersion,setPlanVersion]=useState(0),[reading,setReading]=useState(true);
 // Pausing the plan for one render makes it read again without unmounting, so a draft survives.
 useEffect(()=>{if(!reading)setReading(true);},[reading]);
 const decided=useCallback(()=>{setReading(false);onPlanChange(true);},[onPlanChange]),denied=useCallback(()=>{setReading(false);onPlanChange(false);},[onPlanChange]);
 const report=useCallback((part:'offer'|'plan',dirty:boolean,pending:boolean)=>{
  const before=guards.current[part],open=dirty||pending;guards.current[part]={dirty,pending};
  onGuardChange(combineGuards(guards.current.offer,guards.current.plan));
  // Unconfirmed but free to leave: the student chose to go without an answer.
  if(part==='offer'){setDeciding(pending?'waiting':dirty?'left':'no');return;}
  setDraftOpen(open);
  // A finished write may have changed the plan even when other text is still unsaved.
  if(before.pending&&!pending||(before.dirty||before.pending)&&!open){setPlanVersion(n=>n+1);onPlanChange(false);}
 },[onGuardChange,onPlanChange]);
 return <>
  <NutritionStudentOfferPanel {...scope} userId={userId} active={active} planVersion={planVersion} draftOpen={draftOpen} onDecided={decided} onDenied={denied} onStateChange={(dirty,pending)=>report('offer',dirty,pending)} onWarning={onWarning} onReload={()=>onPlanChange(false)}/>
  {deciding==='waiting'&&<p>Os ajustes ao plano ficam bloqueados até o pedido acima estar confirmado.</p>}
  {deciding==='left'&&<p>O pedido acima ficou por confirmar, por isso o plano continua bloqueado nesta vista. Para o desbloquear, sai desta área, confirma a saída e volta a abrir Plano alimentar: vês então o estado atual do plano.</p>}
  <fieldset disabled={deciding!=='no'} aria-label="Plano pessoal" style={{border:0,margin:0,padding:0,minWidth:0}}>
   <PersonalMealPlan org={scope.organizationId} clientId={scope.clientId} userId={userId} active={active&&reading} onDirtyChange={(dirty,pending=false)=>report('plan',dirty,pending)}/>
  </fieldset>
 </>;
}
