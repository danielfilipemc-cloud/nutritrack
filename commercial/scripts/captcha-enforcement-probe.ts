// Optional genuine GoTrue negative probe, ONLY against explicitly confirmed disposable local Auth.
// No credentials read from disk, no account creation, signup, reset email or privileged API call.
export function localCaptchaProbeTarget(raw:string|undefined,confirmation:string|undefined){
 if(!raw||confirmation!==raw)throw Error('Explicit disposable local Auth origin confirmation required');
 const u=new URL(raw);
 if(u.origin!==raw||u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Only exact IPv4 loopback HTTP origin with explicit port is allowed');
 return u.origin;
}
export async function probeCaptchaEnforcement(origin:string,key:string,fetcher:typeof fetch=fetch){
 const checked=localCaptchaProbeTarget(origin,origin);
 if(!/^sb_publishable_[A-Za-z0-9_-]{8,256}$/.test(key)&&!/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key))throw Error('Public API key required');
 if(key.startsWith('eyJ')){
  const claims=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8'));
  if(claims.role!=='anon')throw Error('Legacy anon key required');
 }
 const email='captcha-probe-'+crypto.randomUUID()+'@example.invalid',password=crypto.randomUUID();
 const results:{case:string;status:number;rejectedByCaptcha:boolean}[]=[];
 for(const test of [{name:'missing',body:{}},{name:'invalid',body:{gotrue_meta_security:{captcha_token:'aura-intentionally-invalid-synthetic-token'}}}]){
  const r=await fetcher(checked+'/auth/v1/token?grant_type=password',{method:'POST',redirect:'error',headers:{apikey:key,'content-type':'application/json'},body:JSON.stringify({email,password,...test.body}),signal:AbortSignal.timeout(15000)});
  const raw=await r.json().catch(()=>null);
  const rejected=r.status>=400&&r.status<500&&raw!==null&&raw.code==='captcha_failed';
  results.push({case:test.name,status:r.status,rejectedByCaptcha:rejected});
 }
 return {scope:'disposable-local-negative-login-probe',passed:results.every(x=>x.rejectedByCaptcha),results};
}
