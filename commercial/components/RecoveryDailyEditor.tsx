'use client';
import {useState,type FormEvent} from 'react';
import {blankRecoveryAnswers,parseRecoveryCommand,type RecoveryAnswers,type RecoveryCommand,type RecoveryEntry} from '../lib/recovery-contract';
import type {TrainingScope} from '../lib/training-contract';
type Draft={sleepMinutes:string;sleepQuality:RecoveryAnswers['sleepQuality'];fatigue:RecoveryAnswers['fatigue'];soreness:RecoveryAnswers['soreness'];stress:RecoveryAnswers['stress'];share:boolean};
export function recoveryDraft(entry:RecoveryEntry|null,recipientId?:string):Draft{
 const a=entry?.answers??blankRecoveryAnswers();
 return {...a,sleepMinutes:a.sleepMinutes===null?'':String(a.sleepMinutes),share:entry?.sharedWith!=null&&entry.sharedWith===recipientId};
}
type Props={scope:TrainingScope;studentUserId:string;day:string;today:string;revision:number;requestId:string;value:Draft;recipient?:{id:string;label:string};disabled?:boolean;onChange:(draft:Draft)=>void;onPrepare:(command:RecoveryCommand)=>void};
/** Controlled candidate form. Host owns authorization, stale revisions and
 * exact request replay. No storage, network, automatic sharing or score. */
export default function RecoveryDailyEditor(p:Props){
 const [error,setError]=useState('');
 const patch=(d:Partial<Draft>)=>{setError('');p.onChange({...p.value,...d});};
 const labels={fatigue:'Fadiga sentida',soreness:'Desconforto muscular',stress:'Stress sentido'} as const;
 function submit(e:FormEvent){e.preventDefault();if(p.disabled)return;try{
  const {sleepMinutes,share,...answers}=p.value;const t=sleepMinutes.trim();if(t!==''&&!/^\d+$/.test(t))throw new Error('Indica minutos inteiros ou deixa em branco.');
  if(share&&!p.recipient)throw new Error('Destinatário indisponível.');
  const c=parseRecoveryCommand({requestId:p.requestId,expectedRevision:p.revision,entry:{contractVersion:1,scope:p.scope,studentUserId:p.studentUserId,day:p.day,revision:p.revision+1,sharedWith:share?p.recipient!.id:null,answers:{...answers,sleepMinutes:t===''?null:Number(t)}}},{scope:p.scope,studentUserId:p.studentUserId,today:p.today});
  if(share&&!window.confirm('Partilhar estas respostas com '+p.recipient!.label+'?'))return;
  setError('');p.onPrepare(c);
 }catch(e){setError(e instanceof Error?e.message:'Revê as respostas.');}}
 return <form aria-label="Registo diário de recuperação" onSubmit={submit}><fieldset disabled={p.disabled}><legend>Como te sentes? · {p.day}</legend>
 <p>Todas as respostas são opcionais. Não é uma avaliação clínica e não determina se deves treinar.</p>
 <label>Sono estimado na última noite (minutos)<input inputMode="numeric" value={p.value.sleepMinutes} onChange={e=>patch({sleepMinutes:e.target.value})}/></label>
 <label>Qualidade do sono<select value={p.value.sleepQuality??''} onChange={e=>patch({sleepQuality:(e.target.value||null) as Draft['sleepQuality']})}><option value="">Não responder</option><option value="poor">Fraca</option><option value="fair">Razoável</option><option value="good">Boa</option></select></label>
 {(Object.keys(labels) as (keyof typeof labels)[]).map(k=><label key={k}>{labels[k]}<select value={p.value[k]??''} onChange={e=>patch({[k]:(e.target.value||null) as Draft[typeof k]})}><option value="">Não responder</option><option value="low">Baixo</option><option value="medium">Moderado</option><option value="high">Elevado</option></select></label>)}
 {p.recipient?<label><input type="checkbox" checked={p.value.share} onChange={e=>patch({share:e.target.checked})}/>Partilhar este dia com {p.recipient.label}</label>:<p>Não existe um destinatário de partilha disponível.</p>}
 <p>Por omissão, um novo registo é privado. Retirar a partilha numa nova revisão impede futuras consultas pelo profissional, mas não apaga informação que já tenha consultado.</p>
 {error&&<p role="alert">{error}</p>}<button>Validar registo</button></fieldset></form>;
}
