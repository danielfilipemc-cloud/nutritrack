import {loadEnvConfig} from '@next/env';
import {checkPublicEnvironment,inspectBuild} from './infrastructure-preflight';
async function main(){
 const mode=process.argv[2];if(mode!=='--prebuild'&&mode!=='--postbuild')throw Error('INVALID_MODE');
 // Same production env-file precedence as Next. Suppress library output;
 // never load .env.admin.local, print values, or query a hosted service.
 loadEnvConfig(process.cwd(),false,{info:()=>{},error:()=>{}});
 const issues=checkPublicEnvironment(process.env);
 if(issues.length){console.error(JSON.stringify({status:'blocked',issues}));process.exitCode=1;return;}
 if(mode==='--postbuild'){
  const r=await inspectBuild(process.cwd(),process.env);
  if(r.findings.length){console.error(JSON.stringify({status:'blocked',files:r.files,bytes:r.bytes,issues:r.findings}));process.exitCode=1;return;}
  console.log(JSON.stringify({status:'passed',scope:'bounded-public-artifact-scan',files:r.files,bytes:r.bytes}));
 }else console.log(JSON.stringify({status:'passed',scope:'public-build-configuration'}));
}
void main().catch(()=>{console.error('Infrastructure preflight failed. Check local configuration and scan limits; no credentials printed.');process.exitCode=1;});
