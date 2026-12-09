import {validDate} from './validation';
import type {TrainingScope} from './training-contract';
import {parseTrainingRead} from './training-read';
import {trainingContextForDay} from './training-weekly';
import {parseRecoveryDay} from './recovery-contract';
import type {EvolutionRecord} from './evolution';
export type CareContextIdentity={scope:TrainingScope;studentUserId:string;actorId:string;audience:'student'|'professional';today:string};
type AuthorizedSource={scope:TrainingScope;studentUserId:string;actorId:string;audience:CareContextIdentity['audience'];data:unknown};
type TrainingSource=AuthorizedSource&{planId:string};
const fail=():never=>{throw new RangeError('Contexto de acompanhamento inválido.');};
function checked(source:AuthorizedSource,identity:CareContextIdentity){
 if(source.scope.organizationId!==identity.scope.organizationId||source.scope.clientId!==identity.scope.clientId||source.studentUserId!==identity.studentUserId||source.actorId!==identity.actorId||source.audience!==identity.audience)return fail();
 return source.data;
}
function assessments(raw:unknown,day:string,scope:TrainingScope){
 if(!Array.isArray(raw)||raw.length>2000)return fail();
 const ids=new Set<string>(),values:Pick<EvolutionRecord,'assessed_on'|'weight_kg'|'height_cm'|'waist_cm'>[]=[];
 for(const a of raw){
  if(!a||typeof a!=='object'||typeof a.id!=='string'||ids.has(a.id)||typeof a.assessed_on!=='string'||!validDate(a.assessed_on)||!Object.hasOwn(a,'superseded_at'))return fail();
  if(Object.hasOwn(a,'organization_id')&&a.organization_id!==scope.organizationId||Object.hasOwn(a,'client_id')&&a.client_id!==scope.clientId)return fail();
  ids.add(a.id);if(a.superseded_at!==null||a.assessed_on!==day)continue;
  const valid=(n:unknown,max:number,places:number)=>n===null||typeof n==='number'&&Number.isFinite(n)&&n>0&&n<=max&&Number(n.toFixed(places))===n;
  if(!valid(a.weight_kg,500,2)||!valid(a.height_cm,300,1)||!valid(a.waist_cm,300,1)||[a.weight_kg,a.height_cm,a.waist_cm].every(x=>x===null))return fail();
  values.push({assessed_on:a.assessed_on,weight_kg:a.weight_kg,height_cm:a.height_cm,waist_cm:a.waist_cm});
 }
 return values;
}
/** Read-only composition of already authorized, independently loaded sources.
 * No permission inheritance, joins on guessed names, inference, interpolation,
 * causal claim, export or write. Host MUST bind actor/recipient/permissions
 * on each source and clear on identity or authorization changes. */
export function dailyCareContext(identity:CareContextIdentity,day:string,sources:{training?:TrainingSource;assessment?:AuthorizedSource&{more:boolean};recovery?:AuthorizedSource}){
 if(!validDate(day)||!validDate(identity.today)||day>identity.today||day<'2000-01-01'||day>'2100-12-31'||!['student','professional'].includes(identity.audience)||identity.audience==='student'&&identity.actorId!==identity.studentUserId)return fail();
 const model=sources.training?parseTrainingRead(checked(sources.training,identity),identity.audience,identity.scope,sources.training.planId,identity.today):null;
 // A professional projection may include records from old linked subjects.
 // Only the active publication is eligible, and its addressed user must match.
 if(model?.audience==='professional'&&model.active&&model.recipientUserId!==identity.studentUserId)return fail();
 const training=model?trainingContextForDay(model,identity.scope,identity.today,day):null;
 if(sources.assessment&&typeof sources.assessment.more!=='boolean')return fail();
 const measurement=sources.assessment?{records:assessments(checked(sources.assessment,identity),day,identity.scope),more:sources.assessment.more}:null;
 const recovery=sources.recovery?parseRecoveryDay(checked(sources.recovery,identity),{...identity,day}):null;
 return {day,training,assessment:measurement,recovery:recovery?{answers:{...recovery.answers}}:null,coverage:{training:sources.training?'loaded-records-only':'not-provided',assessment:sources.assessment?'authorized-window':'not-provided',recovery:sources.recovery?'current-authorized-day':'not-provided'} as const};
}
