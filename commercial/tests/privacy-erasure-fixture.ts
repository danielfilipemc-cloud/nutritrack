// RN-03: disposable in-memory database with every selected module, and the structural facts of the erasure map.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {offerSqlBundle} from '../scripts/personal-offers-sources';
import {foundationFixture} from './foundation-fixture';
const read=(path:string)=>readFile(new URL('../'+path,import.meta.url),'utf8');
type Fk={name:string;target:string;deleteAction:string;definition:string};
export type Row={relation:string;account_dependent:boolean;client_dependent:boolean;columns:{name:string;type:string;hasOutgoingFk:boolean}[];outbound_fks:Fk[];triggers:{name:string;definition:string}[]};
/** uuid columns that identify a person's account. Every other uuid column must be listed in otherUuid. */
export const personColumns=['accepted_by','actor','actor_id','author_id','created_by','owner_id','personal_user_id','professional_id','recipient','recipient_user_id','recorded_by','requested_by','responsible_id','reviewer_id','sender_id','staff_id','student_id','student_user_id','subject_id','updated_by','user_id'];
export const otherUuid=['agreement_id','appointment_id','assessment_id','case_id','checkin_id','client_id','document_id','entity_id','execution_id','id','last_request','lead_id','link_id','meal_id','objective_id','offer_id','organization_id','photo_id','plan_id','request_id','reverses','service_id','source_id','source_link_id','supersedes_id','target_id','thread_id','water_id'];
/** In team_events target_id is the affected member; elsewhere it is a nutrition target. */
export const isPerson=(relation:string,column:string)=>personColumns.includes(column)||(relation==='app_private.team_events'&&column==='target_id');
export async function everyModule(){
 const f=await foundationFixture();
 try{
  await f.db.exec("create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz,aal text,factor_id uuid);create table auth.mfa_factors(user_id uuid,status text,factor_type text,id uuid default gen_random_uuid());alter table auth.users add column banned_until timestamptz;");
  const offers=await offerSqlBundle();for(const s of offers)await f.db.exec(s.sql);
  const release=JSON.parse(await read('docs/review/aura-release-inventory.json')).sources as {file:string;blobSha:string}[];
  for(const s of release.filter(s=>!offers.some(o=>o.name==='review/'+s.file))){
   const bytes=Buffer.from((await read('supabase/review/'+s.file)).replace(/\r\n/g,'\n'),'utf8');
   assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),s.blobSha,s.file);
   await f.db.exec(bytes.toString('utf8'));
  }
  return f;
 }catch(e){await f.db.close();throw e;}
}
const effect:Record<string,string>={'NO ACTION':'trava','RESTRICT':'trava','CASCADE':'cadeia','SET NULL':'limpa'};
/** What deleting the account (or client profile) row does to each column that points at it. */
export function facts(row:Row){
 const own=(column:string,target:string)=>{
  // Column lists come from pg_get_constraintdef, e.g. FOREIGN KEY (client_id, organization_id) REFERENCES ...
  const using=row.outbound_fks.filter(k=>k.definition.slice(0,k.definition.indexOf(')')).replace('FOREIGN KEY (','').split(', ').includes(column)),direct=using.filter(k=>k.target===target);
  const effects=(list:Fk[])=>[...new Set(list.map(k=>effect[k.deleteAction]))].sort().join('/');
  // An indirect column reacts to its parent row, with that key's own action.
  return direct.length?effects(direct):using.length?'indireta ('+effects(using)+')':'resta';
 };
 const cells=(columns:string[],target:string,reached:boolean)=>columns.map(c=>c+' '+own(c,target)).join('; ')||(reached?'por outra tabela':'—');
 const on=(when:string)=>row.triggers.some(t=>t.definition.includes(' '+when+' ')&&/DELETE/.test(t.definition));
 const uuid=row.columns.filter(c=>c.type==='uuid').map(c=>c.name);
 return {account:cells(uuid.filter(c=>isPerson(row.relation,c)),'auth.users',row.account_dependent),client:cells(uuid.filter(c=>c==='client_id'),'public.clients',row.client_dependent&&row.relation!=='public.clients'),
  guarded:on('BEFORE')?'recusa':on('AFTER')?'reage':'—'};
}
/** Any new, removed or retyped column of any table changes this value and asks for a new reading of the map. */
export const structureSha256=(rows:Row[])=>createHash('sha256').update(rows.flatMap(r=>r.columns.map(c=>r.relation+'.'+c.name+':'+c.type)).sort().join('\n')).digest('hex');
/** Everything that makes the map incomplete or wrong for this structure. */
export function mapProblems(rows:Row[],document:string){
 const map=mapRows(document,'Mapa completo por tabela'),byName=new Map(map.map(r=>[r[0],r])),problems:string[]=[];
 if(byName.size!==map.length)problems.push('repeated table');
 for(const name of byName.keys())if(!rows.some(r=>r.relation===name))problems.push('not installed '+name);
 for(const row of rows){
  const cells=byName.get(row.relation);if(!cells){problems.push('unclassified table '+row.relation);continue;}
  const [,domain,owner,account,client,guarded,note,risk]=cells,real=facts(row);
  if(account!==real.account||client!==real.client||guarded!==real.guarded)problems.push('outdated facts '+row.relation);
  if(!domain||!owner||!note||!['nenhum','baixo','médio','alto'].includes(risk))problems.push('incomplete row '+row.relation);
  for(const c of row.columns)if(c.type==='uuid'&&!personColumns.includes(c.name)&&!otherUuid.includes(c.name))problems.push('unclassified identifier '+row.relation+'.'+c.name);
 }
 if(!document.includes('`'+structureSha256(rows)+'`'))problems.push('columns changed since the map was read');
 return problems;
}
export const inventory=async(db:{query:(sql:string)=>Promise<{rows:unknown[]}>})=>(await db.query(await read('scripts/privacy-schema-inventory.sql'))).rows as Row[];
/** Tables that some SQL file of the repository creates, installed or not. */
export async function declaredTables(){
 const found=new Set<string>();
 for(const directory of ['supabase/','supabase/migrations/','supabase/prepared/','supabase/review/'])for(const name of (await readdir(new URL('../'+directory,import.meta.url))).filter(n=>n.endsWith('.sql')))
  for(const m of (await read(directory+name)).matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?"?(?:(public|app_private)"?\."?)?([a-z_0-9]+)/gi))found.add((m[1]||'public').toLowerCase()+'.'+m[2].toLowerCase());
 return found;
}
export const erasureDocument=()=>read('docs/AURA_PRIVACY_ERASURE_REVIEW.md');
/** Rows of the two tables of the map, keyed by relation. */
export function mapRows(document:string,heading:string){
 const section=document.split('\n## ').find(s=>s.startsWith(heading));assert.ok(section,heading);
 return section.split('\n').filter(l=>l.startsWith('| `')).map(l=>l.slice(2,-2).split(' | ').map(c=>c.replaceAll('`','').trim()));
}
