import {parseRecoveryDay,recoveryScaleVersion,type RecoveryDay,type RecoveryField,type Rating} from './recovery-contract';
import type {TrainingScope} from './training-contract';
export type RecoveryDraft={day:string;sleepHours:string;sleepRemainder:string;napMinutes:string}&Record<RecoveryField,Rating|null>;
export const emptyRecoveryDraft=(day:string):RecoveryDraft=>({day,sleepHours:'',sleepRemainder:'',napMinutes:'',sleepQuality:null,fatigue:null,soreness:null,recovery:null});
const number=(s:string,max:number)=>{if(!/^\d+$/.test(s.trim()))throw new RangeError('Indica minutos ou horas inteiras.');const n=Number(s);if(!Number.isSafeInteger(n)||n>max)throw new RangeError('Duração fora dos limites.');return n;};
export function recoveryFromDraft(d:RecoveryDraft,scope:TrainingScope,today:string){
 const sleepMinutes=d.sleepHours.trim()===''&&d.sleepRemainder.trim()===''?null:(d.sleepHours.trim()===''?0:number(d.sleepHours,24))*60+(d.sleepRemainder.trim()===''?0:number(d.sleepRemainder,59));
 return parseRecoveryDay({contractVersion:1,scaleVersion:recoveryScaleVersion,scope,day:d.day,sleepMinutes,napMinutes:d.napMinutes.trim()===''?null:number(d.napMinutes,1440),sleepQuality:d.sleepQuality,fatigue:d.fatigue,soreness:d.soreness,recovery:d.recovery},scope,today);
}
export function editRecoveryDay(r:RecoveryDay):RecoveryDraft{
 return {day:r.day,sleepHours:r.sleepMinutes===null?'':String(Math.floor(r.sleepMinutes/60)),sleepRemainder:r.sleepMinutes===null?'':String(r.sleepMinutes%60),napMinutes:r.napMinutes===null?'':String(r.napMinutes),sleepQuality:r.sleepQuality,fatigue:r.fatigue,soreness:r.soreness,recovery:r.recovery};
}
