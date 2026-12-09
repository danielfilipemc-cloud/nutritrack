const {defineConfig,devices}=require('@playwright/test');
if(process.env.AURA_TRAINING_REHEARSAL!=='1'||process.env.AURA_E2E_LIVE==='1'||process.env.AURA_E2E_AUTH==='1')throw Error('Local training fixture only');
module.exports=defineConfig({testDir:'./labs/training',testMatch:'training-browser.spec.cjs',workers:1,retries:0,reporter:'list',use:{...devices['Desktop Chrome'],baseURL:'http://127.0.0.1:3198',trace:'off'},webServer:{command:'node --import tsx labs/training/server.ts',url:'http://127.0.0.1:3198/professional',reuseExistingServer:false,timeout:60000}});
