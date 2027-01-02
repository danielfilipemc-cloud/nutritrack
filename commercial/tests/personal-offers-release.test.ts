import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {offerSqlBundle,offerSqlSources} from '../scripts/personal-offers-sources';import {sha256Lf} from '../scripts/personal-recipes-sources';
import {createHash} from 'node:crypto';import {migrationSource} from '../scripts/migration-bundle';
test('offer rehearsal installs the 24 reviewed sources of the in-memory rehearsal, then the three lock order corrections and the withdrawn source warning',async()=>{
 assert.equal((await offerSqlBundle()).length,28);assert.equal(new Set(offerSqlSources.map(([n])=>n)).size,28);
 const reviewed=await readFile(new URL('./b2b-installation.test.ts',import.meta.url),'utf8')+await readFile(new URL('../docs/review/aura-release-inventory.json',import.meta.url),'utf8');
 assert.equal(offerSqlSources[24][0],'review/nutrition-personal-plan-lock-order-v3.sql');assert.equal(offerSqlSources[25][0],'review/nutrition-daily-meal-lock-order-v1.sql');
 assert.equal(offerSqlSources[26][0],'review/nutrition-daily-targets-lock-order-v1.sql');assert.equal(offerSqlSources[27][0],'review/nutrition-plan-source-alert-v1.sql');
 for(const [name,blob] of offerSqlSources.slice(0,24))assert.ok(reviewed.includes(blob),name);
});
// The rehearsal writes this file only after a real local PASS. Never edit its hashes by hand.
test('offer evidence matches the executed runner, journey, SQL and transport, without credentials',async()=>{
 const e=JSON.parse(await readFile(new URL('../docs/review/personal-offers-evidence.json',import.meta.url),'utf8'));
 assert.equal(e.scope,'synthetic-local-personal-offers');assert.equal(e.result,'PASS');assert.equal(e.apiUrl,'http://127.0.0.1:63321');assert.equal(e.migrationCount,19);assert.equal(e.checks.length,21);assert.match(e.packageLockSha256,/^[a-f0-9]{64}$/);
 assert.deepEqual(Object.keys(e.sqlSha256),offerSqlSources.map(([name])=>name));
 assert.equal(Object.keys(e.migrationSha256).length,19);assert.ok(Number.isFinite(Date.parse(e.completedAt)));
 for(const [name,digest] of Object.entries(e.migrationSha256))assert.equal(createHash('sha256').update(migrationSource(name,await readFile(new URL('../supabase/'+name,import.meta.url),'utf8'))).digest('hex'),digest,name);
 for(const required of ['scripts/personal-offers-local.ts','scripts/personal-offers-safety.ts','scripts/start-local-validation-wsl.sh','e2e/auth-personal-offers-local.spec.cjs','lib/nutrition-plan-offer.ts','components/PersonalMealPlan.tsx','components/NutritionStaffOfferPanel.tsx','components/NutritionStudentOfferPanel.tsx','components/StudentPlanWithOffers.tsx','components/NutritionPlanOfferControls.tsx','components/NutritionDocumentsWorkspace.tsx','components/ConnectedStudentWorkspace.tsx','app/aluno/layout.tsx','components/StudentOffersEntry.tsx','components/PlanSourceAlert.tsx','components/StudentToday.tsx','lib/plan-source-alert.ts','lib/student-plan-offers.ts','supabase/review/nutrition-plan-offer-pause-v1.sql','supabase/review/nutrition-plan-offer-resume-v1.sql'])assert.ok(e.filesSha256[required],required);
 for(const [path,digest] of [...Object.entries(e.sqlSha256).map(([n,d])=>['supabase/'+n,d]),...Object.entries(e.filesSha256)] as [string,string][])assert.equal(sha256Lf(await readFile(new URL('../'+path,import.meta.url),'utf8')),digest,path);
 assert.ok(!/access_token|refresh_token|totp_secret|sb_secret_|eyJ|@example\.invalid/.test(JSON.stringify(e)));
});
