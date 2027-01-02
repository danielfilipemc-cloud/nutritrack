// RN-03: the map must cover every table, and the rehearsal shows what deleting an account does today.
// In-memory database with invented people only. Every deletion is attempted inside a transaction and rolled back.
import test from 'node:test';
import assert from 'node:assert/strict';
import {id} from './foundation-fixture';
import {declaredTables,erasureDocument,everyModule,facts,inventory,isPerson,mapProblems,mapRows} from './privacy-erasure-fixture';
const later='Tabelas do repositório ainda não instaladas';

test('RN-03 map classifies every installed table and matches the real structure',async()=>{
 const f=await everyModule();
 try{
  const rows=await inventory(f.db),document=await erasureDocument();
  assert.equal(rows.length,81);assert.deepEqual(mapProblems(rows,document),[],'Read AURA_PRIVACY_ERASURE_REVIEW.md again');
  // Real changes must be reported: a new table, a new text column, a removed protection and a silently altered row.
  const after=async(sql:string)=>{await f.db.exec('begin;');try{await f.db.exec(sql);return mapProblems(await inventory(f.db),document);}finally{await f.db.exec('rollback;');}};
  const changed='columns changed since the map was read';
  assert.deepEqual(await after('create table app_private.synthetic_new_store(holder_id uuid);'),['unclassified table app_private.synthetic_new_store',changed]);
  assert.deepEqual(await after('alter table app_private.team_events add column contact_email text;'),[changed]);
  assert.deepEqual(await after('alter table app_private.team_events add column holder_id uuid;'),['unclassified identifier app_private.team_events.holder_id',changed]);
  assert.deepEqual(await after('drop trigger student_share_immutable on app_private.student_share_events_v1;'),['outdated facts app_private.student_share_events_v1']);
  assert.deepEqual(mapProblems(rows,document.replace('actor_id resta; target_id resta','actor_id resta')),['outdated facts app_private.team_events']);
  // Tables that exist only in repository SQL are listed apart.
  const pending=mapRows(document,later).map(r=>r[0]),installed=new Set(rows.map(r=>r.relation));
  assert.deepEqual(pending.sort(),[...await declaredTables()].filter(t=>!installed.has(t)).sort());
 }finally{await f.db.close();}
});

test('RN-03 rehearsal: what blocks deleting an account today and what would stay behind',async()=>{
 const f=await everyModule(),{db}=f,A=id(10),B=id(20),pupil=id(4),dual=id(2),light=id(8),now='2026-01-05T10:00:00Z';
 const q=async(sql:string,args:unknown[]=[])=>(await db.query(sql,args)).rows as any[];
 try{
  const rows=await inventory(db);
  // pupil: only a student. dual: professional in A and student in B. light: a student who barely used the account.
  await q('insert into public.client_users(organization_id,client_id,user_id,linked_at) values($1,$2,$3,$7),($4,$5,$6,$7),($1,$8,$9,$7)',[A,id(100),pupil,B,id(200),dual,now,id(101),light]);
  const meal=async(meal:string,org:string,client:string,owner:string|null,author:string)=>{
   await db.exec('begin;');
   await q('insert into public.nutrition_meals(id,organization_id,client_id,current_revision,created_by,personal_user_id) values($1,$2,$3,1,$4,$5)',[meal,org,client,author,owner]);
   await q("insert into public.nutrition_meal_versions(meal_id,organization_id,client_id,revision,consumed_on,meal_kind,recorded_by) values($1,$2,$3,1,'2026-01-05','lunch',$4)",[meal,org,client,author]);
   await db.exec('commit;');
  };
  await meal(id(7001),A,id(100),pupil,pupil);await meal(id(7002),A,id(100),null,dual);await meal(id(7003),B,id(200),dual,dual);
  await q("insert into app_private.recovery_days_v1(organization_id,client_id,personal_user_id,reported_on,revision,last_request) values($1,$2,$3,'2026-01-05',1,$4),($5,$6,$7,'2026-01-05',1,$8)",[A,id(100),pupil,id(7101),B,id(200),dual,id(7102)]);
  await q('insert into public.assessments(organization_id,client_id,recorded_by,weight_kg) values($1,$2,$3,70)',[A,id(100),dual]);
  await q("insert into app_private.student_share_events_v1(organization_id,client_id,kind,source_id,revision,source_revision,recipient,linked_at,fields,active,actor,request_id,digest) values($1,$2,'goal',$3,1,1,$4,$5,'{title}',true,$6,$7,$8)",[A,id(100),id(7201),dual,now,pupil,id(7202),'0'.repeat(64)]);
  await q("insert into app_private.connect_threads_v1(id,organization_id,client_id,student_id,staff_id,linked_at,label) values($1,$2,$3,$4,$5,$6,'Synthetic thread')",[id(7301),A,id(100),pupil,dual,now]);
  await q("insert into app_private.connect_messages_v1(thread_id,seq,request_id,sender_id,sender_role,topic,body) values($1,1,$2,$3,'student','general','Synthetic message')",[id(7301),id(7302),pupil]);
  for(const [person,org,client] of [[pupil,A,id(100)],[dual,B,id(200)],[light,A,id(101)]]){
   await q("insert into app_private.consent_records(organization_id,client_id,actor_id,purpose,document_version,accepted) values($1,$2,$3,'progress_photos','synthetic-v1',true)",[org,client,person]);
   await q("insert into app_private.privacy_requests(organization_id,client_id,requested_by,kind) values($1,$2,$3,'erasure')",[org,client,person]);
   await q("insert into app_private.foundation_events(organization_id,client_id,actor_id,subject_id,action) values($1,$2,$3,$3,'synthetic')",[org,client,person]);
  }
  await q("insert into app_private.progress_photos_v1(id,owner_id,organization_id,client_id,linked_at,captured_on,pose,jpeg,revision) values($1,$2,$3,$4,$5,'2026-01-05','front','\\xffd8ffd9',1)",[id(7401),light,A,id(101),now]);
  await q("insert into app_private.organization_invitations(organization_id,email,role,token_hash,accepted_by) values($1,'secondstudent@example.invalid','coach',$2,$3)",[A,'1'.repeat(64),light]);

  const quote=(relation:string)=>relation.split('.').map(p=>'"'+p+'"').join('.');
  /** Every stored reference to a person: identifiers in any table and column. */
  const references=async(person:string)=>{
   const found:Record<string,number>={};
   for(const r of rows)for(const c of r.columns.filter(c=>c.type==='uuid'&&isPerson(r.relation,c.name))){const n=(await q(`select count(*)::int n from ${quote(r.relation)} where "${c.name}"=$1`,[person]))[0].n;if(n)found[r.relation.split('.')[1]+'.'+c.name]=n;}
   return found;
  };
  /** References whose own foreign key refuses the deletion of the account. */
  const blockers=async(person:string)=>{
   const all=await references(person);
   return Object.keys(all).filter(k=>{const [table,column]=k.split('.'),r=rows.find(r=>r.relation.endsWith('.'+table))!;return facts(r).account.split('; ').some(x=>x===column+' trava');}).sort();
  };
  const snapshot=async()=>{const out:Record<string,string>={};for(const r of rows)out[r.relation]=(await q(`select md5(coalesce(string_agg(t::text,'|' order by t::text),'')) h from ${quote(r.relation)} t`))[0].h;return {...out,accounts:(await q("select string_agg(id::text,',' order by id) h from auth.users"))[0].h};};
  const code=async(run:()=>Promise<unknown>)=>{await db.exec('savepoint probe;');try{await run();return 'ok';}catch(e){return String((e as {code?:string}).code);}finally{await db.exec('rollback to savepoint probe;');}};
  const before=await snapshot();

  for(const [person,expected] of [
   [pupil,['connect_messages_v1.sender_id','connect_threads_v1.student_id','nutrition_meal_versions.recorded_by','nutrition_meals.created_by','nutrition_meals.personal_user_id','recovery_days_v1.personal_user_id','student_share_events_v1.actor']],
   [dual,['assessments.recorded_by','connect_threads_v1.staff_id','nutrition_meal_versions.recorded_by','nutrition_meals.created_by','nutrition_meals.personal_user_id','recovery_days_v1.personal_user_id','student_share_events_v1.recipient']]
  ] as [string,string[]][]){
   assert.deepEqual(await blockers(person),expected);
   await db.exec('begin;');
   try{
    assert.equal(await code(()=>q('delete from auth.users where id=$1',[person])),'23503');
    // Protected history refuses deletion even to the database owner; ordinary rows do not.
    assert.equal(await code(()=>q('delete from public.nutrition_meal_versions where recorded_by=$1',[person])),'55000');
    assert.equal(await code(()=>q('delete from app_private.student_share_events_v1 where $1 in (actor,recipient)',[person])),'55000');
    assert.equal(await code(()=>q('delete from app_private.recovery_days_v1 where personal_user_id=$1',[person])),'ok');
   }finally{await db.exec('rollback;');}
  }
  // The professional's account also holds records whose subject is somebody else.
  assert.equal((await q('select count(*)::int n from public.nutrition_meals where created_by=$1 and personal_user_id is distinct from $1 and client_id=$2',[dual,id(100)]))[0].n,1);

  // Nothing blocks the light account: the deletion succeeds, silently leaving identifiers, the e-mail and the profile.
  assert.deepEqual(await blockers(light),[]);
  await db.exec('begin;');
  try{
   assert.equal((await db.query('delete from auth.users where id=$1',[light])).affectedRows,1);await db.exec('set constraints all immediate;');
   assert.deepEqual(await references(light),{'consent_records.actor_id':1,'foundation_events.actor_id':1,'foundation_events.subject_id':1,'privacy_requests.requested_by':1});
   assert.equal((await q('select count(*)::int n from app_private.progress_photos_v1'))[0].n,0);
   assert.deepEqual(await q('select email,accepted_by from app_private.organization_invitations'),[{email:'secondstudent@example.invalid',accepted_by:null}]);
   assert.deepEqual(await q('select full_name from public.clients where id=$1',[id(101)]),[{full_name:'Synthetic pupil A2'}]);
  }finally{await db.exec('rollback;');}

  // Known gap: the only owner of an establishment can disappear, leaving it without an owner.
  await db.exec('begin;');
  try{
   assert.equal((await db.query('delete from auth.users where id=$1',[id(5)])).affectedRows,1);await db.exec('set constraints all immediate;');
   assert.equal((await q("select count(*)::int n from public.organization_members where organization_id=$1 and role='owner'",[B]))[0].n,0);
   assert.equal((await q('select count(*)::int n from public.organizations where id=$1',[B]))[0].n,1);
  }finally{await db.exec('rollback;');}
  assert.deepEqual(await snapshot(),before,'every probe is undone');
 }finally{await db.close();}
});
