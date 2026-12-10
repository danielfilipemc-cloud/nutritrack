// Explicit, one-shot, local-only liveness probe. No credentials, account activity or hosted requests.
export function localLivenessOrigin(value:string|undefined,confirmation:string|undefined){
 if(!value||value!==confirmation)throw Error('Explicit local origin confirmation required');
 const u=new URL(value);
 if(u.origin!==value||u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Only exact IPv4 loopback origin with explicit port is allowed');
 return u.origin;
}
export async function checkLocalLiveness(origin:string,fetcher:typeof fetch=fetch){
 const checked=localLivenessOrigin(origin,origin),start=performance.now(),signal=AbortSignal.timeout(5000);
 let status:number|null=null;
 try{
  const r=await fetcher(checked+'/api/health',{method:'GET',redirect:'error',cache:'no-store',signal,headers:{accept:'application/json'}});status=r.status;
  const reader=r.body?.getReader();
  if(!reader)return {passed:false,status,latencyMs:Math.round(performance.now()-start),reason:'missing-body'};
  let size=0;const chunks:Uint8Array[]=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1024){await reader.cancel();return {passed:false,status,latencyMs:Math.round(performance.now()-start),reason:'unexpected-body'};}chunks.push(value);}}
  finally{reader.releaseLock();}
  const payload=new Uint8Array(size);let offset=0;for(const c of chunks){payload.set(c,offset);offset+=c.length;}
  let exact=false;try{const b=JSON.parse(new TextDecoder().decode(payload));exact=!!b&&typeof b==='object'&&!Array.isArray(b)&&Object.keys(b).length===1&&b.status==='ok';}catch{/* do not retain invalid response */}
  const passed=status===200&&exact&&r.headers.get('cache-control')?.toLowerCase().split(',').some(x=>x.trim()==='no-store')===true&&/^application\/json(?:;|$)/i.test(r.headers.get('content-type')??'');
  return {passed,status,latencyMs:Math.round(performance.now()-start),reason:passed?'liveness-only':'unexpected-response'};
 }catch{return {passed:false,status,latencyMs:Math.round(performance.now()-start),reason:signal.aborted?'deadline':'unavailable'};}
}
