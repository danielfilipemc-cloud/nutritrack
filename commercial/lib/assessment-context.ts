import {measurement,validDate} from './validation';
import type {TrainingScope} from './training-contract';
import type {Objective} from './objectives';
export type AssessmentValues={weight_kg:number|null;height_cm:number|null;waist_cm:number|null};
export type AssessmentMetric=keyof AssessmentValues;
export type AssessmentRow=AssessmentValues&{id:string;organization_id:string;client_id:string;assessed_on:string;revision:number;superseded_at:string|null};
type Conditions='followed'|'different'|'unknown';
type Protocol={device:string;protocol:string;conditions:Conditions};
export type MeasurementMethod=Protocol&{method:'scale'|'stadiometer'|'waist-midpoint'|'waist-umbilicus'|'waist-other'};
export type ReportedComposition=Protocol&{method:'bia'|'dxa';bodyFatPct:number|null;fatMassKg:number|null;fatFreeMassKg:number|null;leanSoftTissueKg:number|null};
export type AssessmentContextV1={contractVersion:1;scope:TrainingScope;assessmentId:string;assessmentRevision:number;day:string;values:AssessmentValues;methods:Record<AssessmentMetric,MeasurementMethod|null>;composition:ReportedComposition|null;revision:number};
export type AssessmentContextCommand={requestId:string;expectedRevision:number;context:AssessmentContextV1};
const metrics=['weight_kg','height_cm','waist_cm'] as const;
const methodsByMetric={weight_kg:['scale'],height_cm:['stadiometer'],waist_cm:['waist-midpoint','waist-umbilicus','waist-other']} as const;
const fail=():never=>{throw new RangeError('Contexto de avaliação inválido ou desatualizado.');};
const obj=(x:unknown,keys:readonly string[])=>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))return fail();return x as Record<string,unknown>;};
const uuid=(x:unknown):string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000'?x:fail();
const integer=(x:unknown,min:number,max:number):number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max?x:fail();
const date=(x:unknown):string=>typeof x==='string'&&validDate(x)&&x>='2000-01-01'&&x<='2100-12-31'?x:fail();
const label=(x:unknown):string=>typeof x==='string'&&x.trim().length>=1&&x.trim().length<=100&&!/[\u0000-\u001f]/.test(x)?x.trim():fail();
function value(x:unknown,max:number,decimals:number){if(x===null)return null;if(typeof x!=='number'||!Number.isFinite(x))return fail();return measurement(String(x),max,decimals);}
function protocol(x:Record<string,unknown>):Protocol{if(x.conditions!=='followed'&&x.conditions!=='different'&&x.conditions!=='unknown')return fail();return {device:label(x.device),protocol:label(x.protocol),conditions:x.conditions};}
function parseValues(x:unknown):AssessmentValues{
 const v=obj(x,metrics),values={weight_kg:value(v.weight_kg,500,2),height_cm:value(v.height_cm,300,1),waist_cm:value(v.waist_cm,300,1)};
 if(Object.values(values).every(v=>v===null))return fail();return values;
}
function parseMethods(x:unknown,values:AssessmentValues){
 const m=obj(x,metrics),out:Record<AssessmentMetric,MeasurementMethod|null>={weight_kg:null,height_cm:null,waist_cm:null};
 for(const k of metrics){if(m[k]===null)continue;if(values[k]===null)return fail();const d=obj(m[k],['method','device','protocol','conditions']);if(typeof d.method!=='string'||!(methodsByMetric[k] as readonly string[]).includes(d.method))return fail();out[k]={...protocol(d),method:d.method as MeasurementMethod['method']};}
 return out;
}
function parseComposition(x:unknown):ReportedComposition|null{
 if(x===null)return null;const c=obj(x,['method','device','protocol','conditions','bodyFatPct','fatMassKg','fatFreeMassKg','leanSoftTissueKg']);
 if(c.method!=='bia'&&c.method!=='dxa')return fail();
 const result={...protocol(c),method:c.method,bodyFatPct:value(c.bodyFatPct,100,2),fatMassKg:value(c.fatMassKg,500,2),fatFreeMassKg:value(c.fatFreeMassKg,500,2),leanSoftTissueKg:value(c.leanSoftTissueKg,500,2)} satisfies ReportedComposition;
 if(result.bodyFatPct===100||Object.values([result.bodyFatPct,result.fatMassKg,result.fatFreeMassKg,result.leanSoftTissueKg]).every(v=>v===null)||result.method==='bia'&&result.leanSoftTissueKg!==null||result.method==='dxa'&&result.fatFreeMassKg!==null)return fail();
 // Separate reported metrics: never derive one from another or conflate DXA
 // lean soft tissue with fat-free mass or skeletal muscle. No universal error bound.
 return result;
}
export function parseAssessmentContext(raw:unknown,scope:TrainingScope,today:string):AssessmentContextV1{
 const r=obj(raw,['contractVersion','scope','assessmentId','assessmentRevision','day','values','methods','composition','revision']),s=obj(r.scope,['organizationId','clientId']);
 const day=date(r.day);if(r.contractVersion!==1||uuid(s.organizationId)!==scope.organizationId||uuid(s.clientId)!==scope.clientId||day>date(today))return fail();
 const values=parseValues(r.values),methods=parseMethods(r.methods,values),composition=parseComposition(r.composition);
 return {contractVersion:1,scope:{...scope},assessmentId:uuid(r.assessmentId),assessmentRevision:integer(r.assessmentRevision,1,1000000),day,values,methods,composition,revision:integer(r.revision,1,1000000)};
}
/** Compare to independently authorized CURRENT parent measurement. Parent
 * revision is exact at save; later visibility revisions do not change values.
 * A corrected/superseded row is never used as current evidence. */
export function bindAssessmentContext(raw:unknown,parent:AssessmentRow,scope:TrainingScope,today:string,strictRevision=false){
 const r=parseAssessmentContext(raw,scope,today);
 if(parent.organization_id!==scope.organizationId||parent.client_id!==scope.clientId||parent.id!==r.assessmentId||parent.assessed_on!==r.day||parent.superseded_at!==null||!Number.isSafeInteger(parent.revision)||parent.revision<r.assessmentRevision||strictRevision&&parent.revision!==r.assessmentRevision||metrics.some(k=>parent[k]!==r.values[k]))return fail();
 return r;
}
export function prepareAssessmentContext(raw:unknown,parent:AssessmentRow,scope:TrainingScope,today:string):AssessmentContextCommand{
 const c=obj(raw,['requestId','expectedRevision','context']),expectedRevision=integer(c.expectedRevision,0,999999),context=bindAssessmentContext(c.context,parent,scope,today,true);
 if(context.revision!==expectedRevision+1)return fail();return {requestId:uuid(c.requestId),expectedRevision,context};
}
/** Descriptive arithmetic only, same assessment, never carried-forward height,
 * not BMI risk classification, body-fat estimate, or pediatric interpretation. */
export function assessmentIndices(values:AssessmentValues){
 const v=parseValues(values),height=v.height_cm===null?null:v.height_cm/100;
 return {bmi:v.weight_kg===null||height===null?null:Math.round(v.weight_kg/(height*height)*100)/100,waistHeightRatio:v.waist_cm===null||v.height_cm===null?null:Math.round(v.waist_cm/v.height_cm*1000)/1000};
}
export type CompositionMetric='bodyFatPct'|'fatMassKg'|'fatFreeMassKg'|'leanSoftTissueKg';
export type ComparableMetric=AssessmentMetric|CompositionMetric;
const sameProtocol=(a:Protocol&{method:string},b:Protocol&{method:string})=>a.method===b.method&&a.device===b.device&&a.protocol===b.protocol&&a.conditions==='followed'&&b.conditions==='followed';
export type CurrentAssessmentEvidence={context:AssessmentContextV1;parent:AssessmentRow};
export function assessmentComparison(earlier:CurrentAssessmentEvidence,later:CurrentAssessmentEvidence,metric:ComparableMetric,scope:TrainingScope,today:string){
 const a=bindAssessmentContext(earlier.context,earlier.parent,scope,today),b=bindAssessmentContext(later.context,later.parent,scope,today);
 if(a.assessmentId===b.assessmentId||a.day>=b.day)return {status:'not-distinct-days' as const,delta:null};
 const isAnthro=(metrics as readonly string[]).includes(metric),k=metric as AssessmentMetric,c=metric as CompositionMetric;
 if(!isAnthro&&!['bodyFatPct','fatMassKg','fatFreeMassKg','leanSoftTissueKg'].includes(c))return fail();
 const x=isAnthro?a.values[k]:a.composition?.[c]??null,y=isAnthro?b.values[k]:b.composition?.[c]??null;
 if(x===null||y===null)return {status:'missing-value' as const,delta:null};
 const ap=isAnthro?a.methods[k]:a.composition,bp=isAnthro?b.methods[k]:b.composition;
 if(!ap||!bp||!sameProtocol(ap,bp))return {status:'protocol-not-confirmed' as const,delta:null};
 return {status:'recorded-difference' as const,delta:Math.round((y-x)*100)/100,earlier:x,later:y,unit:metric==='bodyFatPct'?'percentage-points':metric==='height_cm'||metric==='waist_cm'?'cm':'kg'};
}
/** Review only; numerical target is explicitly entered by the professional for
 * this review, not inferred from free-text goals or saved as an objective. */
export function assessmentObjectiveReview(objective:Pick<Objective,'id'|'organization_id'|'client_id'|'state'|'revision'>,target:{objectiveId:string;objectiveRevision:number;metric:ComparableMetric;value:number;direction:'at-least'|'at-most'},earlier:CurrentAssessmentEvidence,later:CurrentAssessmentEvidence,scope:TrainingScope,today:string){
 if(objective.organization_id!==scope.organizationId||objective.client_id!==scope.clientId||objective.id!==target.objectiveId||objective.revision!==target.objectiveRevision||objective.state!=='active'||!['at-least','at-most'].includes(target.direction))return fail();
 const max=target.metric==='bodyFatPct'?100:target.metric==='height_cm'||target.metric==='waist_cm'?300:500;
 if(value(target.value,max,target.metric==='height_cm'||target.metric==='waist_cm'?1:2)===null)return fail();
 const comparison=assessmentComparison(earlier,later,target.metric,scope,today);
 if(comparison.status!=='recorded-difference')return {status:'insufficient-comparable-data' as const,comparison,objectiveId:objective.id,objectiveRevision:objective.revision};
 return {status:'review-only' as const,comparison,objectiveId:objective.id,objectiveRevision:objective.revision,targetValue:target.value,observedMeetsReference:target.direction==='at-least'?comparison.later>=target.value:comparison.later<=target.value};
}

/** Narrow, independently authorized current parent projection for the candidate
 * editor. No notes, author identity, demographics or source permissions. */
export function parseAssessmentParent(raw:unknown,scope:TrainingScope,today:string,assessmentId:string):AssessmentRow{
 const v=obj(raw,['id','organization_id','client_id','assessed_on','revision','superseded_at',...metrics]);
 const assessed_on=date(v.assessed_on);
 if(uuid(v.id)!==assessmentId||uuid(v.organization_id)!==scope.organizationId||uuid(v.client_id)!==scope.clientId||v.superseded_at!==null||assessed_on>date(today))return fail();
 const values=parseValues({weight_kg:v.weight_kg,height_cm:v.height_cm,waist_cm:v.waist_cm});
 return {id:assessmentId,organization_id:scope.organizationId,client_id:scope.clientId,assessed_on,revision:integer(v.revision,1,1000000),superseded_at:null,...values};
}
export function parseAssessmentContextRead(raw:unknown,scope:TrainingScope,today:string,assessmentId:string){
 const v=obj(raw,['parent','context']),parent=parseAssessmentParent(v.parent,scope,today,assessmentId);
 return {parent,context:v.context===null?null:bindAssessmentContext(v.context,parent,scope,today)};
}
