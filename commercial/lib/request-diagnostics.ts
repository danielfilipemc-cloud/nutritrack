// Fixed, in-memory per-tab counters. No payload, actor, route, timestamp, URL or identifier.
export const outcomes=['resolved','provider-error','rejected','deadline','cancelled'] as const;
export type Outcome=typeof outcomes[number];
export const latencyBounds=[100,250,500,1000,2000,4000,8000] as const;
const cap=1000000;
export type RequestDiagnostics={total:number;outcomes:Record<Outcome,number>;buckets:number[];saturated:boolean};
function empty():RequestDiagnostics{return {total:0,outcomes:{resolved:0,'provider-error':0,rejected:0,deadline:0,cancelled:0},buckets:Array(latencyBounds.length+1).fill(0),saturated:false};}
export function createRequestDiagnostics(){
 let snapshot=empty(),epoch=0;
 const listeners=new Set<()=>void>();
 const publish=()=>{for(const listener of listeners)try{listener();}catch{/* diagnostics must not interfere with operations */}};
 return {
  snapshot:()=>snapshot,
  subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};},
  reset(){epoch++;snapshot=empty();publish();},
  begin(){
   const generation=epoch;let recorded=false;
   return (outcome:Outcome,ms:number)=>{
    if(recorded)return;recorded=true;
    if(epoch!==generation||!outcomes.includes(outcome)||!Number.isFinite(ms)||ms<0)return;
    if(snapshot.total>=cap){if(!snapshot.saturated){snapshot={...snapshot,saturated:true};publish();}return;}
    const i=latencyBounds.findIndex(b=>ms<=b),buckets=[...snapshot.buckets];buckets[i<0?latencyBounds.length:i]++;
    snapshot={total:snapshot.total+1,outcomes:{...snapshot.outcomes,[outcome]:snapshot.outcomes[outcome]+1},buckets,saturated:false};publish();
   };
  }
 };
}
export function diagnosticsEnabled(){
 return process.env.NEXT_PUBLIC_AURA_OBSERVABILITY==='1'&&typeof window!=='undefined'&&['localhost','127.0.0.1','[::1]'].includes(window.location.hostname);
}
export const requestDiagnostics=createRequestDiagnostics();
export function classifyResolved(value:unknown):Outcome{
 // Only read the SDK envelope's error marker; never inspect or retain its contents.
 if(value!==null&&typeof value==='object'&&Object.hasOwn(value,'data')&&Object.hasOwn(value,'error')){
  const descriptor=Object.getOwnPropertyDescriptor(value,'error');
  if(descriptor&&'value' in descriptor&&descriptor.value!=null)return 'provider-error';
 }
 return 'resolved';
}
export function diagnosticSignals(s:RequestDiagnostics){
 const attempted=s.total-s.outcomes.cancelled,failures=s.outcomes['provider-error']+s.outcomes.rejected+s.outcomes.deadline;
 const slow=s.buckets.slice(5).reduce((a,b)=>a+b,0);
 return {attempted,failures,slow,review:attempted>=10&&(failures/attempted>=0.1||s.outcomes.deadline>=2)};
}
