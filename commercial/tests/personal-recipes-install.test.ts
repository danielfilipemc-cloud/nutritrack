import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {personalFixture} from './nutrition-personal-fixture';import {id} from './foundation-fixture';import {deny} from './nutrition-db-fixture';
import {parsePersonalPlanExport,parsePersonalPlanState} from '../lib/nutrition-personal-plan';
import {recipeSqlBundle,recipePlan,recipeDish,manualDish} from '../scripts/personal-recipes-sources';
// In-memory proof of the exact order used by the local browser rehearsal, on top of its already prepared personal schema.
const scope={organizationId:id(10),clientId:id(100),userId:id(4)};
const plan=()=>recipePlan({manual:id(7100),frozen:id(7101),alternative:id(7102),recipe:id(7103),secondRecipe:id(7104)});
const manual=()=>({title:'Synthetic manual plan',notes:null,meals:[{id:id(7110),label:'Synthetic meal',time:null,primary:manualDish(),alternatives:[]}]});
async function fixture(names?:string[]){
 const f=await personalFixture();
 await f.db.exec(`reset role;alter table auth.sessions add column created_at timestamptz default now()-interval '1 day';alter table auth.sessions add column aal text default 'aal2';alter table auth.sessions add column factor_id uuid;alter table auth.mfa_factors add column id uuid default gen_random_uuid();alter table auth.users add column banned_until timestamptz;insert into auth.mfa_factors(user_id,status,factor_type) values('${id(4)}','verified','totp'),('${id(8)}','verified','totp');update auth.sessions s set factor_id=f.id from auth.mfa_factors f where f.user_id=s.user_id;insert into app_private.organization_security(organization_id,require_sensitive_aal2,revision,updated_by) values('${id(10)}',true,1,'${id(1)}');`);
 for(const n of ['20261113225825_nutrition_personal_targets','20261114003207_nutrition_personal_export','20261114234627_nutrition_personal_plan_reference','20261115004835_nutrition_personal_plan_changes','20261115235255_private_participant_daily_session','20261116154212_participant_thirty_day_sessions'])await f.db.exec('begin;'+await readFile(new URL('../supabase/prepared/'+n+'.sql',import.meta.url),'utf8')+'commit;');
 const bundle=(await recipeSqlBundle()).filter(s=>!names||names.includes(s.name));
 await f.db.exec('begin;'+bundle.map(s=>s.sql).join('\n')+'commit;');
 return f;
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
const publish=(f:Fixture,body:unknown)=>f.db.query('insert into app_private.nutrition_personal_plan_versions(organization_id,client_id,personal_user_id,revision,status,body,source_label,reason) values($1,$2,$3,1,$4,$5::jsonb,$6,$7)',[id(10),id(100),id(4),'available',JSON.stringify(body),'Synthetic reference','Synthetic assisted fixture']);
const login=(f:Fixture,n=4)=>f.asStudent(n,{aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)}]});
const rpc=async(f:Fixture,name:string,args:unknown[]=[])=>(await f.db.query<{x:any}>('select '+name+'($1,$2'+args.map((_,i)=>',$'+(i+3)).join('')+') x',[id(10),id(100),...args])).rows[0].x;
const revise=(f:Fixture,body:unknown,expectedRevision:number,request:number)=>rpc(f,'aura_student_nutrition_plan_change',[JSON.stringify({contractVersion:1,requestId:id(request),expectedRevision,operation:'revise',body,comment:'Synthetic private adjustment'})]);
test('frozen overlay alone is refused as an installation: even manual plans need the document helpers first',async()=>{
 const f=await fixture(['review/nutrition-personal-frozen-recipes-v2.sql']);
 try{await deny(publish(f,manual()),'42883');}finally{await f.db.close();}
});
test('declared order keeps manual plans working and preserves complete frozen recipes through own adjustments',async()=>{
 const f=await fixture();
 try{
  await publish(f,plan());await login(f);
  const read=async()=>parsePersonalPlanState(await rpc(f,'aura_student_nutrition_plan_read'),scope);
  assert.deepEqual((await read()).body,plan());
  const adjusted=plan();adjusted.meals[0].primary=manualDish(180);
  assert.equal((await revise(f,adjusted,1,7201)).planRevision,2);
  assert.deepEqual((await read()).body,adjusted);
  const attempts:[string,(b:any)=>void][]=[
   ['notes',b=>{b.meals[1].primary.snapshot.notes='Forged professional note';}],
   ['quantity',b=>{b.meals[1].primary.snapshot.items[0].quantity.amount=20;}],
   ['revision',b=>{b.meals[1].primary.revision=4;}],
   ['new recipe',b=>{b.meals[0].primary=recipeDish({recipe:id(7999)},'Invented recipe',1);}],
   ['missing snapshot',b=>{delete b.meals[1].primary.snapshot;}],
  ];
  for(const [i,[name,change]] of attempts.entries()){const forged=structuredClone(adjusted);change(forged);await assert.rejects(revise(f,forged,2,7300+i),(e:any)=>e.code==='22023',name);assert.equal((await read()).revision,2,name);}
  const removed=structuredClone(adjusted);removed.meals[0].alternatives=[];
  assert.equal((await revise(f,removed,2,7202)).planRevision,3);
  const restored=structuredClone(adjusted);await deny(revise(f,restored,3,7203),'22023');
  const exported=parsePersonalPlanExport(await rpc(f,'aura_student_nutrition_plan_export'),scope);
  assert.deepEqual(exported.versions.map(v=>v.body),[plan(),adjusted,removed]);
  await login(f,8);await deny(rpc(f,'aura_student_nutrition_plan_read'),'42501');
 }finally{await f.db.close();}
});
test('a manual-only plan can still be published and revised after the installation',async()=>{
 const f=await fixture();
 try{await publish(f,manual());await login(f);const next=manual();next.meals[0].primary=manualDish(90);assert.equal((await revise(f,next,1,7401)).planRevision,2);assert.deepEqual((await rpc(f,'aura_student_nutrition_plan_read')).body,next);}finally{await f.db.close();}
});
