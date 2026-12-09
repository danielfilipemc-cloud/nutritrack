import {measurement,validDate} from './validation';

type Values={weight_kg:number|null;height_cm:number|null;waist_cm:number|null};
type PublishedAssessment=Values&{id:string;assessed_on:string};
const fail=():never=>{throw new RangeError('Resposta de avaliações publicadas inválida.');};
const keys=['id','assessed_on','weight_kg','height_cm','waist_cm'] as const;
const value=(v:unknown,max:number,decimals:number)=>{
 if(v===null)return null;
 if(typeof v!=='number'||!Number.isFinite(v))return fail();
 return measurement(String(v),max,decimals);
};
/** Current published own-account RPC projection, not the internal assessment
 * context. Server must authorize subject and scope; rows carry no identity.
 * No comparison of undocumented protocols, clinical classification or estimates. */
export function parsePublishedAssessmentPage(raw:unknown,today:string){
 if(!validDate(today)||!Array.isArray(raw)||raw.length>25)return fail();
 const seen=new Set<string>();
 const rows:PublishedAssessment[]=raw.map(x=>{
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))return fail();
  const r=x as Record<string,unknown>,id=r.id,day=r.assessed_on;
  if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id)||seen.has(id)||typeof day!=='string'||!validDate(day)||day>today)return fail();
  seen.add(id);
  const values={weight_kg:value(r.weight_kg,500,2),height_cm:value(r.height_cm,300,1),waist_cm:value(r.waist_cm,300,1)};
  if(Object.values(values).every(v=>v===null))return fail();
  return {id,assessed_on:day,...values};
 });
 if(rows.some((r,i)=>i>0&&(r.assessed_on>rows[i-1].assessed_on||r.assessed_on===rows[i-1].assessed_on&&r.id>=rows[i-1].id)))return fail();
 return rows;
}
export function personalAssessmentOverview(raw:unknown,today:string){
 const rows=parsePublishedAssessmentPage(raw,today);
 const latestDay=rows[0]?.assessed_on??null,latest=rows.filter(r=>r.assessed_on===latestDay);
 const latestValues=latest.length===1?{weight_kg:latest[0].weight_kg,height_cm:latest[0].height_cm,waist_cm:latest[0].waist_cm}:null;
 // A full first page has unknown remaining coverage, even if it is the last.
 return {loadedCount:rows.length,mayHaveMore:rows.length===25,latestDay,multipleLatest:latest.length>1,latestValues};
}
