import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {inviteBoundFiles} from '../scripts/student-invite-sources';import {sha256Lf} from '../scripts/personal-recipes-sources';
// The rehearsal writes this file only after a real local PASS. Never edit its hashes by hand.
test('invitation evidence matches the executed runner, journey, pages and migrations, without credentials',async()=>{
 const text=await readFile(new URL('../docs/review/student-invite-evidence.json',import.meta.url),'utf8'),e=JSON.parse(text);
 assert.equal(e.scope,'synthetic-local-student-invite');assert.equal(e.result,'PASS');assert.equal(e.apiUrl,'http://127.0.0.1:63321');assert.equal(e.checks.length,4);assert.ok(Number.isFinite(Date.parse(e.completedAt)));
 assert.deepEqual(Object.keys(e.filesSha256),[...inviteBoundFiles]);
 for(const [path,digest] of Object.entries(e.filesSha256))assert.equal(sha256Lf(await readFile(new URL('../'+path,import.meta.url),'utf8')),digest,path);
 for(const name of ['same-tab-link','other-account-signed-in','existing-email-sign-up','confirmation-already-used']){assert.equal(typeof e.observations[name].confirmed,'boolean');assert.ok(e.observations[name].problem);assert.ok(e.observations[name].seen);}
 assert.ok(!/access_token|refresh_token|token_hash|sb_secret_|eyJ|@example\.invalid|#[0-9a-f]{64}/.test(text));
});
