import {addDays} from './care';
import {validDate} from './validation';
import {parseTrainingRead} from './training-read';
import {recoveryWindow} from './recovery-contract';
import {personalNutritionOverview} from './personal-overview';
import {parsePublishedAssessmentPage} from './personal-assessment-overview';
import type {TrainingScope} from './training-contract';

export type EvolutionPeriod=7|30|90;
export type EvolutionPoint={date:string;value:number};
const fail=():never=>{throw new RangeError('Dados de evolução inválidos ou incompletos.');};
export function evolutionRange(today:string,days:EvolutionPeriod){
 if(!validDate(today)||![7,30,90].includes(days))return fail();
 return {start:addDays(today,1-days),end:today,days};
}
const ordered=(points:EvolutionPoint[])=>points.sort((a,b)=>a.date.localeCompare(b.date));
const average=(points:EvolutionPoint[])=>points.length?Math.round(points.reduce((sum,p)=>sum+p.value,0)/points.length*100)/100:null;
export function evolutionTraining(raw:unknown,scope:TrainingScope,planId:string,today:string,days:EvolutionPeriod){
 const {start}=evolutionRange(today,days),model=parseTrainingRead(raw,'student',scope,planId,today);
 const entries=model.executions.filter(h=>model.active&&h.publicationRevision===model.active.publicationRevision&&h.execution.performedOn>=start);
 const perDay=new Map<string,{sessions:number;slots:number}>();
 for(const h of entries){
  const day=h.execution.performedOn,v=perDay.get(day)??{sessions:0,slots:0};
  v.sessions++;v.slots+=h.execution.results.filter(r=>r.status==='performed').length;perDay.set(day,v);
 }
 return {activePublication:model.active?.publicationRevision??null,limited:model.hasMore,recordedDays:perDay.size,
  sessions:entries.length,performedSlots:[...perDay.values()].reduce((s,v)=>s+v.slots,0),
  frequency:ordered([...perDay].map(([date,v])=>({date,value:v.sessions}))),
  volume:ordered([...perDay].map(([date,v])=>({date,value:v.slots})))};
}
export function recoverySegments(today:string,days:EvolutionPeriod){
 evolutionRange(today,days);
 const segments:{end:string;days:7|28}[]=[];let remaining:number=days,end=today;
 while(remaining>0){const size=remaining>7?28:7;segments.push({end,days:size});remaining-=size;end=addDays(end,-size);}
 return segments;
}
export function evolutionRecovery(raw:unknown[],scope:TrainingScope,today:string,days:EvolutionPeriod){
 const {start}=evolutionRange(today,days),segments=recoverySegments(today,days);
 if(!Array.isArray(raw)||raw.length!==segments.length)return fail();
 const entries=segments.flatMap((s,i)=>recoveryWindow(raw[i],scope,today,s.end,s.days).entries).filter(e=>e.body.day>=start);
 const sleep=ordered(entries.flatMap(({body:b})=>b.sleepMinutes===null?[]:[{date:b.day,value:b.sleepMinutes}]));
 const fatigue=[0,0,0,0,0],recovery=[0,0,0,0,0];
 for(const {body:b} of entries){if(b.fatigue!==null)fatigue[b.fatigue-1]++;if(b.recovery!==null)recovery[b.recovery-1]++;}
 return {recordedDays:entries.length,sleep,averageSleepMinutes:average(sleep),fatigue,recovery};
}
/** Each civil day must have an independently authorized, validated first diary
 * page, even when empty. Partial pages contribute no totals. No extrapolation. */
export function evolutionNutrition(raw:unknown,today:string,days:EvolutionPeriod){
 const {start}=evolutionRange(today,days);
 if(!Array.isArray(raw)||raw.length!==days)return fail();
 const energy:EvolutionPoint[]=[],protein:EvolutionPoint[]=[];let recordedDays=0,partialDays=0;
 for(let i=0;i<days;i++){
  const item=raw[i],date=addDays(start,i);
  if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).length!==2||item.day!==date||!Object.hasOwn(item,'page'))return fail();
  const summary=personalNutritionOverview(item.page,date);
  if(!summary.complete){partialDays++;continue;}
  if(summary.recordedMeals===0)continue;
  recordedDays++;
  if(summary.totals?.calories!=null)energy.push({date,value:summary.totals.calories});
  if(summary.totals?.protein!=null)protein.push({date,value:summary.totals.protein});
 }
 return {recordedDays,partialDays,energy,protein,averageEnergy:average(energy),averageProtein:average(protein)};
}
export function evolutionAssessment(raw:unknown,today:string,days:EvolutionPeriod){
 const {start}=evolutionRange(today,days),rows=parsePublishedAssessmentPage(raw,today);
 const boundary=rows.length===25?rows.at(-1)!.assessed_on:null;
 const byDay=new Map<string,typeof rows>();
 for(const r of rows.filter(r=>r.assessed_on>=start)){const list=byDay.get(r.assessed_on)??[];list.push(r);byDay.set(r.assessed_on,list);}
 const unique=[...byDay.values()].filter(r=>r.length===1&&r[0].assessed_on!==boundary).map(r=>r[0]);
 const series=(key:'weight_kg'|'height_cm'|'waist_cm')=>ordered(unique.flatMap(r=>r[key]===null?[]:[{date:r.assessed_on,value:r[key]!}]));
 return {loadedCount:rows.filter(r=>r.assessed_on>=start).length,limited:boundary!==null,
  omittedDays:byDay.size-unique.length,weight:series('weight_kg'),height:series('height_cm'),waist:series('waist_cm')};
}
