import {validDate} from './validation';
import type {TrainingScope} from './training-contract';
export const recoveryVersion=1 as const;
export type RecoveryLevel='low'|'medium'|'high';
export type RecoveryAnswers={sleepMinutes:number|null;sleepQuality:'poor'|'fair'|'good'|null;fatigue:RecoveryLevel|null;soreness:RecoveryLevel|null;stress:RecoveryLevel|null};
export type RecoveryEntry={contractVersion:1;scope:TrainingScope;studentUserId:string;day:string;revision:number;sharedWith:string|null;answers:RecoveryAnswers};
export type RecoveryCommand={requestId:string;expectedRevision:number;entry:RecoveryEntry};
const fail=():never=>{throw new RangeError('Registo de recuperação inválido.');};
const obj=(x:unknown,keys:string[])=>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))return fail();return x as Record<string,unknown>;};
const uuid=(x:unknown):string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000'?x:fail();
const integer=(x:unknown,min:number,max:number):number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max?x:fail();
function choice<T extends string>(x:unknown,values:readonly T[]):T|null{if(x===null)return null;if(typeof x!=='string'||!values.includes(x as T))return fail();return x as T;}
const levels=['low','medium','high'] as const;
export const blankRecoveryAnswers=():RecoveryAnswers=>({sleepMinutes:null,sleepQuality:null,fatigue:null,soreness:null,stress:null});
/** An independently authorized self-report, not a medical questionnaire or
 * validated score. Null = no answer, zero minutes = explicitly no sleep. */
export function parseRecoveryEntry(raw:unknown,context:{scope:TrainingScope;studentUserId:string;today:string}):RecoveryEntry{
 const e=obj(raw,['contractVersion','scope','studentUserId','day','revision','sharedWith','answers']),s=obj(e.scope,['organizationId','clientId']);
 const scope={organizationId:uuid(s.organizationId),clientId:uuid(s.clientId)},studentUserId=uuid(e.studentUserId);
 if(e.contractVersion!==1||scope.organizationId!==context.scope.organizationId||scope.clientId!==context.scope.clientId||studentUserId!==context.studentUserId||
 typeof e.day!=='string'||!validDate(e.day)||!validDate(context.today)||e.day<'2000-01-01'||e.day>'2100-12-31'||e.day>context.today)return fail();
 const a=obj(e.answers,['sleepMinutes','sleepQuality','fatigue','soreness','stress']);
 const answers:RecoveryAnswers={sleepMinutes:a.sleepMinutes===null?null:integer(a.sleepMinutes,0,1440),sleepQuality:choice(a.sleepQuality,['poor','fair','good']),fatigue:choice(a.fatigue,levels),soreness:choice(a.soreness,levels),stress:choice(a.stress,levels)};
 const sharedWith=e.sharedWith===null?null:uuid(e.sharedWith);
 if(sharedWith===studentUserId||sharedWith!==null&&Object.values(answers).every(v=>v===null))return fail();
 return {contractVersion:1,scope,studentUserId,day:e.day,revision:integer(e.revision,1,1000000),sharedWith,answers};
}
export function parseRecoveryCommand(raw:unknown,context:Parameters<typeof parseRecoveryEntry>[1]):RecoveryCommand{
 const c=obj(raw,['requestId','expectedRevision','entry']),entry=parseRecoveryEntry(c.entry,context),expectedRevision=integer(c.expectedRevision,0,999999);
 if(entry.revision!==expectedRevision+1)return fail();
 return {requestId:uuid(c.requestId),expectedRevision,entry};
}
/** The host MUST first authorize the source independently. Refuse mismatched
 * identity/recipient even in otherwise valid JSON. */
export function parseRecoveryDay(raw:unknown,context:Parameters<typeof parseRecoveryEntry>[1]&{day:string;audience:'student'|'professional';actorId:string}):RecoveryEntry|null{
 if(raw===null)return null;
 const e=parseRecoveryEntry(raw,context);
 if(e.day!==context.day||context.audience==='student'&&context.actorId!==e.studentUserId||context.audience==='professional'&&e.sharedWith!==context.actorId||!['student','professional'].includes(context.audience))return fail();
 return e;
}
