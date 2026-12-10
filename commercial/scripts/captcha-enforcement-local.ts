import {localCaptchaProbeTarget,probeCaptchaEnforcement} from './captcha-enforcement-probe';
async function main(){
 const origin=localCaptchaProbeTarget(process.env.AURA_CAPTCHA_LOCAL_ORIGIN,process.env.AURA_CAPTCHA_LOCAL_CONFIRM);
 const key=process.env.AURA_CAPTCHA_LOCAL_ANON_KEY;if(!key)throw Error('Public key missing');
 const result=await probeCaptchaEnforcement(origin,key);console.log(JSON.stringify(result,null,2));if(!result.passed)process.exitCode=1;
}
void main().catch(()=>{console.error('Local CAPTCHA enforcement probe blocked or failed. No credentials or response body printed.');process.exitCode=1;});
