import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {recipeSqlSources,sha256Lf} from '../scripts/personal-recipes-sources';
// The rehearsal writes this file only after a real local PASS. Never edit its hashes by hand.
test('frozen recipe browser evidence matches the executed runner, journey, SQL, UI and editor, without credentials',async()=>{
 const e=JSON.parse(await readFile(new URL('../docs/review/personal-recipes-browser-evidence.json',import.meta.url),'utf8'));
 assert.equal(e.scope,'synthetic-local-personal-recipes-browser');assert.equal(e.result,'PASS');assert.equal(e.apiUrl,'http://127.0.0.1:62321');assert.equal(e.checks.length,7);
 assert.deepEqual(Object.keys(e.sqlSha256),recipeSqlSources.map(([name])=>name));
 assert.equal(Object.keys(e.baselineSqlSha256).length,7);
 for(const required of ['scripts/personal-recipes-browser-local.ts','e2e/auth-personal-recipes-local.spec.cjs','components/PersonalMealPlan.tsx','components/PersonalPlanControls.tsx','components/NutritionPlanEditor.tsx','components/NutritionFoodEditor.tsx','lib/nutrition-contract.ts','lib/nutrition-plan-editor.ts','lib/nutrition-document-command.ts','lib/nutrition-personal-plan.ts'])assert.ok(e.filesSha256[required],required);
 for(const [path,digest] of [...Object.entries({...e.baselineSqlSha256,...e.sqlSha256}).map(([n,d])=>['supabase/'+n,d]),...Object.entries(e.filesSha256)] as [string,string][])assert.equal(sha256Lf(await readFile(new URL('../'+path,import.meta.url),'utf8')),digest,path);
 assert.ok(!/access_token|refresh_token|totp_secret|sb_secret_|eyJ|@example\.invalid/.test(JSON.stringify(e)));
});
