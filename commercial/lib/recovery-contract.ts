import {validDate} from './validation';
import {addDays} from './care';
import type {TrainingScope} from './training-contract';
import type {TrainingReadV1} from './training-read';
import {trainingContextForDay} from './training-weekly';
export const recoveryScaleVersion='aura-recovery-2026-12-09-v1' as const;
export type Rating=1|2|3|4|5;
export const recoveryFields={
 sleepQuality:{label:'Qualidade do sono',anchors:['Muito má','Má','Razoável','Boa','Muito boa']},
 fatigue:{label:'Fadiga percebida',anchors:['Nenhuma','Ligeira','Moderada','Elevada','Muito elevada']},
 soreness:{label:'Desconforto muscular percebido',anchors:['Nenhum','Ligeiro','Moderado','Elevado','Muito elevado']},
 recovery:{label:'Sensação de recuperação',anchors:['Muito baixa','Baixa','Razoável','Boa','Muito boa']}
} as const;
export type RecoveryField=keyof typeof recoveryFields;
export type RecoveryDay={contractVersion:1;scaleVersion:typeof recoveryScaleVersion;scope:TrainingScope;day:string;sleepMinutes:number|null;napMinutes:number|null;sleepQuality:Rating|null;fatigue:Rating|null;soreness:Rating|null;recovery:Rating|null};
export type RecoveryEntry={revision:number;body:RecoveryDay};
const fail=():never=>{throw new RangeError('Revê a data e os valores do registo de recuperação.');};
const keys=['contractVersion','scaleVersion','scope','day','sleepMinutes','napMinutes','sleepQuality','fatigue','soreness','recovery'];
function object(raw:unknown,fields:string[]){if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==fields.length||fields.some(k=>!Object.hasOwn(raw,k)))return fail();return raw as Record<string,unknown>;}
const uuid=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const integer=(v:unknown,min:number,max:number)=>v===null?null:typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max?v:fail();
const rating=(v:unknown)=>integer(v,1,5) as Rating|null;
function day(v:unknown){if(typeof v!=='string'||!validDate(v)||v<'2000-01-01'||v>'2100-12-31')return fail();return v;}
/** Personal self-report. No clinical instrument, diagnosis, readiness score,
 * wearable estimate, or staff disclosure. Sleep belongs to the wake-up day;
 * naps to the civil day of report. These durations are not summed. */
export function parseRecoveryDay(raw:unknown,scope:TrainingScope,today:string):RecoveryDay{
 const r=object(raw,keys),s=object(r.scope,['organizationId','clientId']),date=day(r.day);
 if(r.contractVersion!==1||r.scaleVersion!==recoveryScaleVersion||!uuid(s.organizationId)||!uuid(s.clientId)||s.organizationId!==scope.organizationId||s.clientId!==scope.clientId||date>day(today))return fail();
 const body={contractVersion:1 as const,scaleVersion:recoveryScaleVersion,scope:{...scope},day:date,sleepMinutes:integer(r.sleepMinutes,0,1440),napMinutes:integer(r.napMinutes,0,1440),sleepQuality:rating(r.sleepQuality),fatigue:rating(r.fatigue),soreness:rating(r.soreness),recovery:rating(r.recovery)};
 if([body.sleepMinutes,body.napMinutes,body.sleepQuality,body.fatigue,body.soreness,body.recovery].every(v=>v===null))return fail();
 return body;
}
/** Input is a separately authorized projection of CURRENT own-day revisions.
 * A missing day is unknown, not zero. No averages of ordinal scales.
 * Sleep durations use independent denominators. */
export function recoveryWindow(raw:unknown,scope:TrainingScope,today:string,end:string,days:7|28){
 if(days!==7&&days!==28||day(end)>day(today))return fail();
 if(!Array.isArray(raw)||raw.length>days)return fail();
 const start=addDays(end,1-days),seen=new Set<string>();
 const entries=raw.map(x=>{const r=object(x,['revision','body']),revision=integer(r.revision,1,1000000),body=parseRecoveryDay(r.body,scope,today);if(revision===null||body.day<start||body.day>end||seen.has(body.day))return fail();seen.add(body.day);return {revision,body};});
 const duration=(key:'sleepMinutes'|'napMinutes')=>{const values=entries.flatMap(e=>e.body[key]===null?[]:[e.body[key]!]);return {reported:values.length,averageMinutes:values.length?Math.round(values.reduce((a,b)=>a+b,0)/values.length):null};};
 const distributions=Object.fromEntries((Object.keys(recoveryFields) as RecoveryField[]).map(key=>{const values=entries.flatMap(e=>e.body[key]===null?[]:[e.body[key]!]);return [key,{reported:values.length,counts:([1,2,3,4,5] as const).map(n=>values.filter(v=>v===n).length)}];})) as Record<RecoveryField,{reported:number;counts:number[]}>;
 return {start,end,days,reportedDays:entries.length,sleep:duration('sleepMinutes'),naps:duration('napMinutes'),distributions,entries:entries.sort((a,b)=>b.body.day.localeCompare(a.body.day))};
}
/** Optional personal context only. Both inputs must already be authorized
 * for the SAME authenticated subject by the future host. Does not grant access. */
export function recoveryTrainingContext(raw:unknown,training:TrainingReadV1,scope:TrainingScope,today:string){
 if(training.audience!=='student')throw new RangeError('Contexto pessoal necessário.');
 const recovery=parseRecoveryDay(raw,scope,today);
 return {recovery,training:trainingContextForDay(training,scope,today,recovery.day),interpretation:'descriptive-only' as const};
}
