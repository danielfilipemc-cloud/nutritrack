import {classifyResolved,diagnosticsEnabled,requestDiagnostics,type Outcome} from './request-diagnostics';
/** A deadline aborts the client request, never confirms cancellation on the server.
 * Each operation owns its timer; timing out does not dispose the scoped adapter. */
export const nutritionRequestTimeoutMs=8000;
export async function nutritionRequest<T>(scope:AbortSignal,operation:(signal:AbortSignal)=>PromiseLike<T>):Promise<T>{
 if(scope.aborted)throw new Error('Nutrition request scope disposed');
 const observe=diagnosticsEnabled()?requestDiagnostics.begin():null;
 const start=observe?performance.now():0;
 let outcome:Outcome='rejected';
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,abort:()=>void=()=>{};
 const interrupted=new Promise<never>((_,reject)=>{
  abort=()=>{outcome='cancelled';controller.abort();reject(new Error('Nutrition request scope disposed'));};
  scope.addEventListener('abort',abort,{once:true});
  timer=setTimeout(()=>{outcome='deadline';controller.abort();reject(new Error('Nutrition request deadline exceeded'));},nutritionRequestTimeoutMs);
 });
 try{
  const result=await Promise.race([operation(controller.signal),interrupted]);
  if(observe)try{outcome=classifyResolved(result);}catch{outcome='resolved';}
  return result;
 }finally{
  clearTimeout(timer);scope.removeEventListener('abort',abort);
  if(observe)try{observe(outcome,Math.max(0,performance.now()-start));}catch{/* no impact on request */}
 }
}
