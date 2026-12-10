// Browser-side single-consumption guard, not server CAPTCHA validation.
export const captchaEnabled=process.env.NEXT_PUBLIC_AURA_TURNSTILE==='1';
export const captchaSiteKey=process.env.NEXT_PUBLIC_AURA_TURNSTILE_SITE_KEY??'';
export const captchaTokenLifetime=240000;
export function validCaptchaSiteKey(x:unknown):x is string{return typeof x==='string'&&/^[A-Za-z0-9_-]{10,100}$/.test(x);}
export function createCaptchaTicket(clock:()=>number=()=>Date.now()){
 let token:string|null=null,issued=0;
 return {
  accept(value:unknown){token=null;issued=0;if(typeof value!=='string'||value.length<1||value.length>2048||/\s/.test(value))return false;token=value;issued=clock();return true;},
  clear(){token=null;issued=0;},
  take(){const value=token,age=clock()-issued;token=null;issued=0;return value!==null&&age>=0&&age<captchaTokenLifetime?value:null;},
  ready(){const age=clock()-issued;return token!==null&&age>=0&&age<captchaTokenLifetime;}
 };
}
