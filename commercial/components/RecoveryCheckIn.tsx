'use client';
import {useState,type FormEvent} from 'react';
import {recoveryFields,type RecoveryDay,type RecoveryField,type Rating} from '../lib/recovery-contract';
import {recoveryFromDraft,type RecoveryDraft} from '../lib/recovery-editor';
import type {TrainingScope} from '../lib/training-contract';
/** Controlled component. No real route, storage, sharing or network. */
export default function RecoveryCheckIn({value,scope,today,onChange,onPrepare,disabled=false,fixedDay=false}:{value:RecoveryDraft;scope:TrainingScope;today:string;onChange:(d:RecoveryDraft)=>void;onPrepare:(d:RecoveryDay)=>void;disabled?:boolean;fixedDay?:boolean}){
 const [error,setError]=useState('');
 const patch=(p:Partial<RecoveryDraft>)=>{setError('');onChange({...value,...p});};
 function submit(e:FormEvent){e.preventDefault();if(disabled)return;try{const body=recoveryFromDraft(value,scope,today);setError('');onPrepare(body);}catch(e){setError(e instanceof Error?e.message:'Revê o registo.');}}
 return <form aria-label="Registo pessoal de recuperação" onSubmit={submit}><fieldset disabled={disabled}><legend>Como te sentes hoje?</legend>
 <p>Registo opcional e pessoal. Não mede a recuperação fisiológica nem decide se deves treinar. Podes deixar qualquer campo vazio.</p>
 {fixedDay?<p>Dia do registo: {value.day}</p>:<label>Dia do registo<input type="date" required max={today} value={value.day} onChange={e=>patch({day:e.target.value})}/></label>}
 <fieldset><legend>Sono principal — noite que terminou neste dia</legend><p>Estima o tempo que dormiste, não o tempo na cama.</p><div className="columns"><label>Horas<input inputMode="numeric" value={value.sleepHours} onChange={e=>patch({sleepHours:e.target.value})}/></label><label>Minutos adicionais<input inputMode="numeric" value={value.sleepRemainder} onChange={e=>patch({sleepRemainder:e.target.value})}/></label></div></fieldset>
 <label>Sestas neste dia (minutos), opcional<input inputMode="numeric" value={value.napMinutes} onChange={e=>patch({napMinutes:e.target.value})}/></label>
 {(Object.keys(recoveryFields) as RecoveryField[]).map(key=><label key={key}>{recoveryFields[key].label}<select value={value[key]??''} onChange={e=>patch({[key]:e.target.value===''?null:Number(e.target.value) as Rating})}><option value="">Não indicar</option>{recoveryFields[key].anchors.map((a,i)=><option key={i} value={i+1}>{a}</option>)}</select></label>)}
 <p>Vazio significa desconhecido; zero minutos significa que não dormiste ou não fizeste sesta, conforme o campo.</p>
 <p>Se tiveres sintomas persistentes, intensos ou preocupantes, procura orientação de um profissional de saúde. Este registo não substitui uma avaliação.</p>
 {error&&<p role="alert">{error}</p>}<button>Validar registo</button><p>O registo só é guardado após confirmação explícita, se a opção estiver disponível.</p></fieldset></form>;
}
