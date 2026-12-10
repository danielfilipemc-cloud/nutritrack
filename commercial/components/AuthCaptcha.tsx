'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {captchaEnabled,captchaSiteKey,captchaTokenLifetime,createCaptchaTicket,validCaptchaSiteKey} from '../lib/auth-captcha';
type TurnstileApi={render:(container:HTMLElement,options:Record<string,unknown>)=>string;remove:(id:string)=>void};
type TurnstileWindow=Window&{turnstile?:TurnstileApi};
const scriptUrl='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading:Promise<TurnstileApi>|null=null;
function provider():Promise<TurnstileApi>{
 const w=window as TurnstileWindow;
 if(w.turnstile)return Promise.resolve(w.turnstile);
 if(loading)return loading;
 loading=new Promise<TurnstileApi>((resolve,reject)=>{
  const script=document.createElement('script');script.src=scriptUrl;script.async=true;script.defer=true;
  const finish=(api?:TurnstileApi)=>{clearTimeout(timer);script.onload=null;script.onerror=null;if(api)resolve(api);else{script.remove();reject(Error('Challenge unavailable'));}};
  const timer=setTimeout(()=>finish(),15000);
  script.onload=()=>finish(w.turnstile);script.onerror=()=>finish();
  document.head.append(script);
 }).catch(e=>{loading=null;throw e;});
 return loading;
}
export function useAuthCaptcha(active=true){
 const required=captchaEnabled&&active;
 const currentGeneration=useRef(0),ticket=useRef(createCaptchaTicket()),[ready,setReady]=useState(false),[generation,setGeneration]=useState(0);
 const invalidate=useCallback(()=>{ticket.current.clear();setReady(false);},[]);
 const reset=useCallback(()=>{currentGeneration.current++;invalidate();setGeneration(currentGeneration.current);},[invalidate]);
 const accept=useCallback((token:string,g:number)=>{if(g!==currentGeneration.current)return false;const valid=ticket.current.accept(token);setReady(valid);return valid;},[]);
 const invalidateGeneration=useCallback((g:number)=>{if(g===currentGeneration.current)invalidate();},[invalidate]);
 useEffect(()=>{if(!required){invalidate();return;}const clear=()=>reset();const visible=()=>{if(document.visibilityState==='hidden')clear();};window.addEventListener('pagehide',clear);document.addEventListener('visibilitychange',visible);return()=>{window.removeEventListener('pagehide',clear);document.removeEventListener('visibilitychange',visible);ticket.current.clear();};},[required,reset,invalidate]);
 function take():{ok:true;token?:string}|{ok:false}{
  if(!required)return {ok:true};
  const token=ticket.current.take();reset();return token===null?{ok:false}:{ok:true,token};
 }
 return {required,ready:!required||ready,take,reset,element:required?<Challenge key={generation} generation={generation} onToken={accept} onInvalid={invalidateGeneration} onRetry={reset}/>:null};
}
function Challenge({generation,onToken,onInvalid,onRetry}:{generation:number;onToken:(s:string,g:number)=>boolean;onInvalid:(g:number)=>void;onRetry:()=>void}){
 const container=useRef<HTMLDivElement>(null),[status,setStatus]=useState<'loading'|'waiting'|'verified'|'failed'|'expired'>('loading');
 useEffect(()=>{
  let alive=true,settled=false,api:TurnstileApi|undefined,id:string|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  const invalidate=(reason:'failed'|'expired')=>{if(alive){settled=true;clearTimeout(timer);onInvalid(generation);setStatus(reason);}};
  if(!validCaptchaSiteKey(captchaSiteKey)){invalidate('failed');return;}
  void provider().then(t=>{
   if(!alive||!container.current)return;api=t;setStatus('waiting');
   id=t.render(container.current,{sitekey:captchaSiteKey,language:'pt',theme:'auto',size:'flexible','response-field':false,
    callback:(value:string)=>{if(!alive||settled)return;settled=true;clearTimeout(timer);if(!onToken(value,generation)){invalidate('failed');return;}setStatus('verified');timer=setTimeout(()=>invalidate('expired'),captchaTokenLifetime);},
    'error-callback':()=>invalidate('failed'),'expired-callback':()=>invalidate('expired'),'timeout-callback':()=>invalidate('expired'),'unsupported-callback':()=>invalidate('failed'),
    retry:'never','refresh-expired':'never','refresh-timeout':'never'
   });
  }).catch(()=>invalidate('failed'));
  return()=>{alive=false;clearTimeout(timer);if(api&&id!==undefined)try{api.remove(id);}catch{/* provider cleanup */}};
 },[generation,onToken,onInvalid]);
 return <section aria-label="Verificação anti-bot" className="aura-auth-challenge"><div ref={container}/><p role="status">{status==='loading'?'A carregar verificação de segurança…':status==='waiting'?'Conclui a verificação de segurança.':status==='verified'?'Verificação concluída.':status==='expired'?'Verificação expirada. Repete o desafio.':'Não foi possível carregar a verificação. Tenta novamente.'}</p>{(status==='failed'||status==='expired')&&<button type="button" className="outline" onClick={onRetry}>Repetir verificação</button>}<small>Verificação de segurança fornecida por Cloudflare. <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noreferrer">Privacidade</a></small></section>;
}
