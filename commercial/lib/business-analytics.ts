import {nutritionRequest} from './nutrition-request';
import {validDate} from './validation';
import type {StudentModuleRpcClient} from './student-module-transports';
export type AnalyticsDays=30|90;
export type Cohort={total:number;new:number;contacted:number;proposal:number;won:number;lost:number;sources:Record<'referral'|'website'|'social'|'walk-in'|'other',number>;losses:Record<'price'|'timing'|'fit'|'no-response'|'withdrawn'|'other',number>};
export type Membership={activeClients:number;activeAgreements:number;starts:number;cancellations:number;eligibleRenewals:number;renewed:number};
export type Finance={assessedCents:number;receivedCents:number;outstandingCents:number;overdueCents:number;periodReceivedCents:number};
export type Bucket={from:string;to:string;leads:number;starts:number;cancellations:number;activeClients:number;receivedCents:number};
export type Analytics={organizationId:string;day:string;from:string;days:AnalyticsDays;cohort:Cohort;membership:Membership;finance:Finance;buckets:Bucket[]};
const exact=(x:unknown,k:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const count=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const day=(x:unknown):x is string=>typeof x==='string'&&validDate(x)&&x>='2000-01-01'&&x<='2100-12-31';
const fail=():never=>{throw Error('Indicadores comerciais indisponíveis.');};
const plus=(date:string,n:number)=>{const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
function counts(x:unknown,k:string[]):x is Record<string,number>{return exact(x,k)&&Object.values(x).every(count);}
function sum(v:number[]){const result=v.reduce((s,n)=>s+n,0);if(!count(result))return fail();return result;}
export function ratio(n:number,d:number):number|null{
 if(!count(n)||!count(d)||n>d)return fail();return d===0?null:n/d;
}
export function parseAnalytics(raw:unknown,org:string,days:AnalyticsDays):Analytics{
 if(!uuid(org)||![30,90].includes(days)||!exact(raw,['organizationId','day','from','days','cohort','membership','finance','buckets'])||raw.organizationId!==org||raw.days!==days||!day(raw.day)||!day(raw.from)||raw.from!==plus(raw.day,1-days))return fail();
 const c=raw.cohort,m=raw.membership,f=raw.finance;
 if(!exact(c,['total','new','contacted','proposal','won','lost','sources','losses'])||![c.total,c.new,c.contacted,c.proposal,c.won,c.lost].every(count)||!counts(c.sources,['referral','website','social','walk-in','other'])||!counts(c.losses,['price','timing','fit','no-response','withdrawn','other']))return fail();
 const cohort=c as Cohort;
 if(sum([cohort.new,cohort.contacted,cohort.proposal,cohort.won,cohort.lost])!==cohort.total||sum(Object.values(cohort.sources))!==cohort.total||sum(Object.values(cohort.losses))!==cohort.lost)return fail();
 if(!counts(m,['activeClients','activeAgreements','starts','cancellations','eligibleRenewals','renewed'])||m.activeClients>m.activeAgreements||m.renewed>m.eligibleRenewals)return fail();
 if(!counts(f,['assessedCents','receivedCents','outstandingCents','overdueCents','periodReceivedCents'])||f.assessedCents-f.receivedCents!==f.outstandingCents||f.overdueCents>f.outstandingCents||f.periodReceivedCents>f.receivedCents)return fail();
 if(!Array.isArray(raw.buckets)||raw.buckets.length!==Math.ceil(days/7))return fail();
 const from=raw.from,end=raw.day;
 const buckets:Bucket[]=raw.buckets.map((v,i)=>{
  if(!exact(v,['from','to','leads','starts','cancellations','activeClients','receivedCents'])||v.from!==plus(from,i*7)||v.to!==plus(from,Math.min(i*7+6,days-1))||![v.leads,v.starts,v.cancellations,v.activeClients,v.receivedCents].every(count))return fail();
  return v as Bucket;
 });
 if(sum(buckets.map(b=>b.leads))!==cohort.total||sum(buckets.map(b=>b.starts))!==m.starts||sum(buckets.map(b=>b.cancellations))!==m.cancellations||sum(buckets.map(b=>b.receivedCents))!==f.periodReceivedCents||buckets.at(-1)?.to!==end||buckets.at(-1)?.activeClients!==m.activeClients)return fail();
 return {organizationId:org,day:end,from,days,cohort,membership:m as Membership,finance:f as Finance,buckets};
}
export function createAnalyticsPort(client:StudentModuleRpcClient,org:string,userId:string){
 if(!uuid(org)||!uuid(userId))return fail();
 return {async read(days:AnalyticsDays,signal:AbortSignal){
  if(![30,90].includes(days))return fail();
  const r=await nutritionRequest(signal,s=>client.rpc('aura_analytics_business_v1',{o:org,u:userId,days}).abortSignal(s));
  if(signal.aborted||r.error)return fail();return parseAnalytics(r.data,org,days);
 }};
}
