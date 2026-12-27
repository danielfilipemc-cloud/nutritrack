import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {emailBoundFiles,emailTexts} from '../scripts/email-templates-sources';import {sha256Lf} from '../scripts/personal-recipes-sources';
const read=(path:string)=>readFile(new URL('../'+path,import.meta.url),'utf8');
test('Portuguese emails use only the confirmation link and match their approved subjects',async()=>{
 const config=await read('supabase/email-templates/config.toml');
 for(const [name,text] of Object.entries(emailTexts)){
  const html=await read('supabase/email-templates/'+name+'.html');assert.deepEqual(html.match(/\{\{.*?\}\}/g),['{{ .ConfirmationURL }}']);assert.ok(!/<img|<script|<link|url\(|https?:/i.test(html));
  const at=config.indexOf(`[auth.email.template.${name}]`);assert.ok(at>0);assert.ok(config.slice(at).split('\n')[1]===`subject = "${text.subject}"`||config.slice(at).split('\r\n')[1]===`subject = "${text.subject}"`);
 }
});
// Written only by a real local PASS. Never edit its hashes by hand.
test('email evidence matches the executed templates, journey and pages, without private data',async()=>{
 const text=await read('docs/review/email-templates-evidence.json'),e=JSON.parse(text);
 assert.equal(e.scope,'synthetic-local-email-templates');assert.equal(e.result,'PASS');assert.equal(e.apiUrl,'http://127.0.0.1:64321');assert.equal(e.checks.length,4);assert.ok(Number.isFinite(Date.parse(e.completedAt)));
 assert.deepEqual(Object.keys(e.filesSha256),[...emailBoundFiles]);for(const [path,digest] of Object.entries(e.filesSha256))assert.equal(sha256Lf(await read(path)),digest,path);
 assert.ok(!/access_token|token_hash|sb_secret_|eyJ|@example\.invalid/.test(text));
});
