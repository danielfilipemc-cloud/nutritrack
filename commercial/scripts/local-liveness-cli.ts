import {localLivenessOrigin,checkLocalLiveness} from './local-liveness';
async function main(){const origin=localLivenessOrigin(process.env.AURA_LIVENESS_LOCAL_ORIGIN,process.env.AURA_LIVENESS_LOCAL_CONFIRM);const result=await checkLocalLiveness(origin);console.log(JSON.stringify({scope:'local-liveness-only',...result}));if(!result.passed)process.exitCode=1;}
void main().catch(()=>{console.error('Local liveness probe blocked or failed. No target, credentials or body printed.');process.exitCode=1;});
