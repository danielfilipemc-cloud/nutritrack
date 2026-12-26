import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';
import {browserJourneys,localAuthBoundFiles,loginChecks,permissionChecks} from '../scripts/local-auth-evidence';import {migrationSource} from '../scripts/migration-bundle';
const read=(path:string)=>readFile(new URL('../'+path,import.meta.url),'utf8'),sha=(text:string)=>createHash('sha256').update(text).digest('hex');
// Written only by scripts/local-auth-evidence.ts after a real local PASS. Never edit its hashes by hand.
test('local Auth evidence matches the executed suites, login, security and recovery code, without credentials',async()=>{
 const text=await read('docs/review/local-auth-evidence.json'),e=JSON.parse(text);
 assert.equal(e.scope,'public-synthetic-local-auth');assert.equal(e.result,'PASS');assert.equal(e.apiUrl,'http://127.0.0.1:57321');assert.ok(Date.parse(e.completedAt)>Date.parse(e.startedAt));
 assert.deepEqual(e.checks.login,loginChecks);assert.deepEqual(e.checks.permissions,permissionChecks);assert.match(e.sourceCommit,/^[a-f0-9]{40}$/);assert.deepEqual(e.checks.browser,browserJourneys);
 assert.deepEqual(Object.keys(e.filesSha256),localAuthBoundFiles);
 for(const [path,digest] of Object.entries(e.filesSha256))assert.equal(sha((await read(path)).replace(/\r\n/g,'\n')),digest,'Repeat the local Auth run after changing '+path);
 assert.equal(Object.keys(e.migrationSha256).length,e.migrationCount);assert.equal(e.migrationCount,17);
 for(const [name,digest] of Object.entries(e.migrationSha256))assert.equal(sha(migrationSource(name,await read('supabase/'+name))),digest,name);
 assert.ok(!/@example\.invalid|eyJ|sb_secret|sb_publishable|access_token|refresh_token|totp_secret|[a-f0-9]{8}-[a-f0-9]{4}-/.test(text));
});
test('the local browser configuration still collects exactly the recorded journeys and skips none',async()=>{
 const config=await read('playwright.auth-local.config.cjs'),security=await read('e2e/auth-security-local.spec.cjs'),recovery=await read('e2e/auth-recovery-local.spec.cjs');
 assert.ok(config.includes("testMatch:['auth-security-local.spec.cjs','auth-recovery-local.spec.cjs']"));assert.ok(!/\.(skip|fixme|only)\(/.test(security+recovery));
 assert.equal((security+recovery).match(/\btest\('/g)?.length,2);assert.ok(security.includes(browserJourneys[2]));assert.ok(recovery.includes(browserJourneys[0])&&recovery.includes("for(const withMfa of [false,true])test("));
});
