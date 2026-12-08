const {defineConfig}=require('@playwright/test');const base=require('./playwright.personal-local.config.cjs');
if(process.env.AURA_PERSONAL_COPY_REHEARSAL!=='1'||process.env.NEXT_PUBLIC_AURA_RECIPE_PREVIEW!=='1')throw Error('Explicit local copy rehearsal required');
module.exports=defineConfig({...base,testMatch:['auth-personal-copy-local.spec.cjs'],retries:0,workers:1,timeout:120000});
