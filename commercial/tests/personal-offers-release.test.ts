import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {offerSqlBundle,offerSqlSources} from '../scripts/personal-offers-sources';import {sha256Lf} from '../scripts/personal-recipes-sources';
test('offer rehearsal installs exactly the 24 reviewed sources of the in-memory rehearsal',async()=>{
 assert.equal((await offerSqlBundle()).length,24);assert.equal(new Set(offerSqlSources.map(([n])=>n)).size,24);
 const reviewed=await readFile(new URL('./b2b-installation.test.ts',import.meta.url),'utf8')+await readFile(new URL('../docs/review/aura-release-inventory.json',import.meta.url),'utf8');
 for(const [name,blob] of offerSqlSources)assert.ok(reviewed.includes(blob),name);
});
// The rehearsal writes this file only after a real local PASS. Never edit its hashes by hand.
test('offer evidence matches the executed runner, journey, SQL and transport, without credentials',async()=>{
 const e=JSON.parse(await readFile(new URL('../docs/review/personal-offers-evidence.json',import.meta.url),'utf8'));
 assert.equal(e.scope,'synthetic-local-personal-offers');assert.equal(e.result,'PASS');assert.equal(e.apiUrl,'http://127.0.0.1:63321');assert.equal(e.migrationCount,19);assert.equal(e.checks.length,11);
 assert.deepEqual(Object.keys(e.sqlSha256),offerSqlSources.map(([name])=>name));
 for(const required of ['scripts/personal-offers-local.ts','scripts/personal-offers-safety.ts','scripts/start-local-validation-wsl.sh','e2e/auth-personal-offers-local.spec.cjs','lib/nutrition-plan-offer.ts','components/PersonalMealPlan.tsx'])assert.ok(e.filesSha256[required],required);
 for(const [path,digest] of [...Object.entries(e.sqlSha256).map(([n,d])=>['supabase/'+n,d]),...Object.entries(e.filesSha256)] as [string,string][])assert.equal(sha256Lf(await readFile(new URL('../'+path,import.meta.url),'utf8')),digest,path);
 assert.ok(!/access_token|refresh_token|totp_secret|sb_secret_|eyJ|@example\.invalid/.test(JSON.stringify(e)));
});
