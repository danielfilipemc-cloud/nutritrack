import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAnalytics,ratio,createAnalyticsPort,type Analytics,type AnalyticsDays} from '../lib/business-analytics';
import {id} from './foundation-fixture';
const org=id(10),owner=id(1),day='2026-12-10',signal=()=>new AbortController().signal;
function plus(date:string,n:number){const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function page(days:AnalyticsDays=30):Analytics{
 const from=plus(day,1-days);
 const buckets=Array.from({length:Math.ceil(days/7)},(_,i)=>({from:plus(from,i*7),to:plus(from,Math.min(i*7+6,days-1)),leads:i===0?2:0,starts:i===0?3:0,cancellations:i===0?1:0,activeClients:1,receivedCents:i===0?2000:0}));
 return {organizationId:org,day,from,days,cohort:{total:2,new:0,contacted:0,proposal:0,won:1,lost:1,sources:{referral:1,website:1,social:0,'walk-in':0,other:0},losses:{price:1,timing:0,fit:0,'no-response':0,withdrawn:0,other:0}},membership:{activeClients:1,activeAgreements:2,starts:3,cancellations:1,eligibleRenewals:2,renewed:1},finance:{assessedCents:4900,receivedCents:3000,outstandingCents:1900,overdueCents:1900,periodReceivedCents:2000},buckets};
}
test('Analytics ratios require explicit valid denominators, with zero base not zero performance',()=>{
 assert.equal(ratio(0,0),null);assert.equal(ratio(0,4),0);assert.equal(ratio(1,2),0.5);assert.equal(ratio(3,3),1);
 for(const [a,b] of [[2,1],[-1,1],[1.5,2],[1,0],[NaN,2]])assert.throws(()=>ratio(a,b));
});
test('Analytics verifies inclusive periods, exact scope and reconciles every breakdown and interval',()=>{
 const p=page();assert.deepEqual(parseAnalytics(p,org,30),p);assert.deepEqual(parseAnalytics(page(90),org,90),page(90));
 for(const bad of [{...p,organizationId:id(20)},{...p,from:plus(p.from,1)},{...p,buckets:p.buckets.slice(1)},{...p,buckets:[{...p.buckets[0],to:plus(p.buckets[0].to,1)},...p.buckets.slice(1)]},{...p,buckets:[{...p.buckets[0],receivedCents:2001},...p.buckets.slice(1)]},{...p,cohort:{...p.cohort,total:3}},{...p,cohort:{...p.cohort,sources:{...p.cohort.sources,website:2}}},{...p,cohort:{...p.cohort,losses:{...p.cohort.losses,price:0}}},{...p,membership:{...p.membership,activeClients:3}},{...p,membership:{...p.membership,renewed:3}},{...p,finance:{...p.finance,outstandingCents:1901}},{...p,finance:{...p.finance,overdueCents:2000}},{...p,buckets:p.buckets.map(b=>({...b,clientId:id(100)}))}])assert.throws(()=>parseAnalytics(bad,org,30));
 assert.throws(()=>parseAnalytics(p,org,90));
});
test('Analytics port is read-only and binds exact establishment, actor and period; aborted or foreign responses fail',async()=>{
 const calls:unknown[]=[];let data:unknown=page();const p=createAnalyticsPort({rpc(name,args){calls.push([name,args]);return {async abortSignal(){return {data,error:null};}};}},org,owner);
 assert.deepEqual(await p.read(30,signal()),page());assert.deepEqual(calls[0],['aura_analytics_business_v1',{o:org,u:owner,days:30}]);
 data=page(90);assert.deepEqual(await p.read(90,signal()),page(90));data={...page(),organizationId:id(20)};await assert.rejects(p.read(30,signal()));
 const ctl=new AbortController();ctl.abort();await assert.rejects(p.read(30,ctl.signal));
});
