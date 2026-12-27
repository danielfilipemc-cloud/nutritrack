const {defineConfig}=require('@playwright/test');const base=require('./playwright.config.cjs');
if(process.env.AURA_E2E_AUTH!=='1'||process.env.AURA_E2E_LIVE==='1'||process.env.NEXT_PUBLIC_SUPABASE_URL!=='http://127.0.0.1:64321'||!process.env.AURA_EMAILS_FILE)throw Error('Dedicated synthetic email target required');
module.exports=defineConfig({...base,testIgnore:undefined,testMatch:['auth-email-templates-local.spec.cjs'],retries:0,workers:1,timeout:90000,use:{...base.use,baseURL:'http://127.0.0.1:3187',actionTimeout:15000,navigationTimeout:20000,trace:'off',screenshot:'off',video:'off'}});
