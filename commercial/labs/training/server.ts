/** Disposable browser fixture only. Never a deployable service. */
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {personalFixture,personalCommand} from '../../tests/nutrition-personal-fixture';
import {foundationFixture,id} from '../../tests/foundation-fixture';
import {prepareTrainingWrite} from '../../lib/training-write';
import {parseTrainingRead} from '../../lib/training-read';
import {readFixtureNutritionRange} from './nutrition-range';
import type {EvolutionPeriod} from '../../lib/personal-evolution';
import {parseAssessmentParent,prepareAssessmentContext,parseAssessmentContextRead} from '../../lib/assessment-context';
import {parseRecoveryDay} from '../../lib/recovery-contract';
const require=createRequire(import.meta.url),tsxRequire=createRequire(require.resolve('tsx'));
const {build}=tsxRequire('esbuild') as {build:(options:Record<string,unknown>)=>Promise<{outputFiles:{text:string}[]}>};
const root=new URL('../../',import.meta.url),scope={organizationId:id(10),clientId:id(100)},planId=id(700),today='2026-12-09',port=3198;
async function main(){
 if(process.env.AURA_TRAINING_REHEARSAL!=='1'||process.env.AURA_E2E_LIVE==='1'||process.env.AURA_E2E_AUTH==='1')throw Error('Local synthetic fixture only');
 const js=(await build({entryPoints:[fileURLToPath(new URL('./browser.tsx',import.meta.url))],bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_AURA_EXERCISE_LIBRARY':'"0"'}})).outputFiles[0].text;
 const css=(await readFile(new URL('app/style.css',root),'utf8'))+'\n'+await readFile(new URL('app/training.css',root),'utf8');
 const db=(await foundationFixture()).db;
 await db.exec(await readFile(new URL('supabase/review/training-native-v1.sql',root),'utf8'));
 await db.exec(await readFile(new URL('supabase/review/recovery-personal-v1.sql',root),'utf8'));
 await db.exec(await readFile(new URL('supabase/review/assessment-context-v1.sql',root),'utf8'));
 await db.exec(`insert into public.client_users(organization_id,client_id,user_id) values('${id(10)}','${id(100)}','${id(4)}');
 insert into public.client_assignments values('${id(10)}','${id(100)}','${id(2)}');
 insert into app_private.training_capabilities_v1 values('${id(10)}','${id(2)}',true);
 insert into public.assessments(id,organization_id,client_id,recorded_by,assessed_on,weight_kg) values('${id(990)}','${id(10)}','${id(100)}','${id(2)}','${today}',80),('${id(991)}','${id(10)}','${id(100)}','${id(2)}','2026-12-01',82);
 insert into public.staff_capabilities values('${id(10)}','${id(2)}','assessments',true),('${id(10)}','${id(2)}','followup',false);
 insert into public.client_objectives(id,organization_id,client_id,title) values('${id(992)}','${id(10)}','${id(100)}','Objetivo fictício de acompanhamento');`);
 // Separate disposable database with fixed synthetic own-account session.
 // Reuse actual V1 diary RPCs; no privileged fallback or arbitrary actors.
 const nutrition=await personalFixture();
 const entry={...personalCommand(9700),consumedOn:today};
 const saveNutrition=async(command:unknown)=>(await nutrition.db.query<{value:{mealId:string;revision:number}}>('select aura_student_nutrition_meal_save($1,$2,$3::jsonb) value',[scope.organizationId,scope.clientId,JSON.stringify(command)])).rows[0].value;
 await saveNutrition(entry);
 const removed=await saveNutrition({...entry,requestId:id(9701)});
 await saveNutrition({...entry,requestId:id(9702),mealId:removed.mealId,expectedRevision:removed.revision,operation:'void',items:[]});
 // Publish only the older measurement through the established professional RPC.
 // The later unpublished row must never enter the student projection.
 await nutrition.grant(2,100,['profile','assessments']);
 await nutrition.asUser(2);
 const createAssessment=async(day:string,weight:number)=>(await nutrition.db.query<{value:string}>('select aura_assessment_create($1,$2,$3,$4,175,90) value',[scope.organizationId,scope.clientId,day,weight])).rows[0].value;
 const published=await createAssessment('2026-12-08',80);
 await createAssessment(today,79);
 await nutrition.db.query('select aura_assessment_share($1,$2,true,1)',[scope.organizationId,published]);
 await nutrition.asStudent();
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  const json=(status:number,body:unknown)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(body));};
  try{
   if(req.headers.host!=='127.0.0.1:'+port){json(403,{});return;}
   if(req.method==='GET'&&(req.url==='/professional'||req.url==='/student'||req.url==='/recovery'||req.url==='/overview'||req.url==='/evolution'||req.url==='/assessment/professional')){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'"});res.end('<!doctype html><html lang="pt"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Treino — ensaio local</title><link rel="stylesheet" href="/fixture.css"><main id="root"></main><script src="/fixture.js"></script></html>');return;}
   if(req.method==='GET'&&req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);return;}
   if(req.method==='GET'&&req.url==='/fixture.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css+'\nmain{max-width:900px;margin:auto;padding:12px}fieldset{min-width:0}input,select,textarea{max-width:100%;box-sizing:border-box}');return;}
   const assessment=/^\/fixture\/assessment\/(list|read|write)(?:\/(00000000-0000-0000-0000-00000000099[01]))?$/.exec(req.url??'');
   if(assessment){
    // Fixed local actor. No real Auth; this path must never be deployed.
    const actor=id(2),params=[scope.organizationId,scope.clientId,actor];
    const allowed=(await db.query<{ok:boolean}>('select app_private.assessment_context_allowed_v1($1,$2,$3,false) ok',params)).rows[0].ok;
    if(!allowed){json(403,{});return;}
    const parents=(await db.query('select id,organization_id,client_id,assessed_on::text,revision::int,superseded_at,weight_kg::float8,height_cm::float8,waist_cm::float8 from public.assessments where organization_id=$1 and client_id=$2 and superseded_at is null and id in ($3,$4) order by assessed_on',[scope.organizationId,scope.clientId,id(990),id(991)])).rows.map(r=>parseAssessmentParent(r,scope,today,(r as {id:string}).id));
    const get=async(assessmentId:string)=>{const parent=parents.find(p=>p.id===assessmentId);if(!parent)throw Error('Parent unavailable');const context=(await db.query<{value:unknown}>('select app_private.assessment_context_read_v1($1,$2,$3,$4) value',[...params,assessmentId])).rows[0].value;return parseAssessmentContextRead({parent,context},scope,today,assessmentId);};
    if(req.method==='GET'&&assessment[1]==='list'&&!assessment[2]){
     const followup=(await db.query<{ok:boolean}>("select exists(select 1 from public.staff_capabilities s join public.client_assignments a using(organization_id,user_id) join public.organization_members m using(organization_id,user_id) where s.organization_id=$1 and a.client_id=$2 and s.user_id=$3 and s.module='followup') ok",params)).rows[0].ok;
     const goals=followup?(await db.query('select id,organization_id,client_id,state,revision::int,title from public.client_objectives where organization_id=$1 and client_id=$2 and state=\'active\' order by id',[scope.organizationId,scope.clientId])).rows:undefined;
     const items=[];for(const p of parents)items.push(await get(p.id));json(200,{items,goals,hasMore:false});return;
    }
    const assessmentId=assessment[2];if(!assessmentId){json(404,{});return;}
    if(req.method==='GET'&&assessment[1]==='read'){json(200,await get(assessmentId));return;}
    if(req.method!=='POST'||assessment[1]!=='write'||req.headers.origin!=='http://127.0.0.1:'+port){json(403,{});return;}
    let body='';for await(const chunk of req){body+=chunk;if(body.length>16384){json(413,{});return;}}
    const current=await get(assessmentId),c=prepareAssessmentContext(JSON.parse(body),current.parent,scope,today);
    json(200,(await db.query<{value:unknown}>('select app_private.assessment_context_save_v1($1,$2,$3,$4,$5,$6,$7::jsonb) value',[...params,assessmentId,c.requestId,c.expectedRevision,JSON.stringify(c.context)])).rows[0].value);return;
   }
   const url=new URL(req.url??'/','http://127.0.0.1:'+port);
   if(url.pathname==='/fixture/assessment/published'){
    if(req.method!=='GET'||url.search){json(403,{});return;}
    const rows=(await nutrition.db.query('select id,assessed_on::text,weight_kg::float8,height_cm::float8,waist_cm::float8 from aura_student_assessments($1,$2,0)',[scope.organizationId,scope.clientId])).rows;
    json(200,rows);return;
   }
   if(url.pathname==='/fixture/nutrition/range'){
    const days=Number(url.searchParams.get('days'));
    if(req.method!=='GET'||![7,30,90].includes(days)||[...url.searchParams.keys()].length!==1){json(403,{});return;}
    // Fixed synthetic subject; use the tested single-day RPC for each date.
    const rows=await readFixtureNutritionRange(today,days as EvolutionPeriod,async day=>(await nutrition.db.query<{value:unknown}>('select aura_student_nutrition_diary($1,$2,$3,null) value',[scope.organizationId,scope.clientId,day])).rows[0].value);
    json(200,rows);return;
   }
   if(url.pathname==='/fixture/nutrition/day'){
    if(req.method!=='GET'||url.searchParams.get('day')!==today||[...url.searchParams.keys()].length!==1){json(403,{});return;}
    json(200,(await nutrition.db.query<{value:unknown}>('select aura_student_nutrition_diary($1,$2,$3,null) value',[scope.organizationId,scope.clientId,today])).rows[0].value);return;
   }
   if(url.pathname.startsWith('/fixture/recovery/')){
    // Fixed synthetic subject only. No real Auth, no public API, no actor accepted.
    const action=url.pathname.split('/').at(-1),day=url.searchParams.get('day'),actor=id(4),args=[scope.organizationId,scope.clientId,actor];
    if(action==='day'&&req.method==='GET'){json(200,(await db.query<{value:unknown}>('select app_private.recovery_read_day_v1($1,$2,$3,$4) value',[...args,day])).rows[0].value);return;}
    if(action==='window'&&req.method==='GET'){json(200,(await db.query<{value:unknown}>('select app_private.recovery_read_window_v1($1,$2,$3,$4,$5) value',[...args,day,Number(url.searchParams.get('days'))])).rows[0].value);return;}
    if(action!=='write'||req.method!=='POST'||req.headers.origin!=='http://127.0.0.1:'+port){json(403,{});return;}
    let body='';for await(const chunk of req){body+=chunk;if(body.length>16384){json(413,{});return;}}
    const c=JSON.parse(body);
    if(!c||Object.keys(c).sort().join(',')!=='body,day,expectedRevision,requestId'){json(400,{});return;}
    const valid=c.body===null?null:parseRecoveryDay(c.body,scope,today);
    if(valid&&valid.day!==c.day){json(400,{});return;}
    json(200,(await db.query<{value:unknown}>('select app_private.recovery_write_v1($1,$2,$3,$4,$5,$6,$7::jsonb) value',[...args,c.day,c.expectedRevision,c.requestId,valid===null?null:JSON.stringify(valid)])).rows[0].value);return;
   }
   const m=/^\/fixture\/(professional|student)\/(read|write)$/.exec(req.url??'');if(!m){json(404,{});return;}
   const student=m[1]==='student',actor=id(student?4:2);
   const read=async()=> (await db.query<{value:unknown}>('select app_private.training_read_v1($1,$2,$3,$4,$5) value',[scope.organizationId,scope.clientId,actor,planId,student])).rows[0].value;
   if(m[2]==='read'&&req.method==='GET'){json(200,await read());return;}
   if(m[2]!=='write'||req.method!=='POST'||req.headers.origin!=='http://127.0.0.1:'+port){json(403,{});return;}
   let body='';for await(const chunk of req){body+=chunk;if(body.length>524288){json(413,{});return;}}
   const projection=parseTrainingRead(await read(),student?'student':'professional',scope,planId,today);
   const raw=JSON.parse(body),c=prepareTrainingWrite(raw,scope,today,projection.active?{eventRevision:projection.active.publicationRevision,plan:projection.active.plan}:undefined);
   if(c.planId!==planId||student!==(c.operation==='record')){json(403,{});return;}
   const r=(await db.query<{value:unknown}>('select app_private.training_write_v1($1,$2,$3,$4,$5,$6,$7,$8::jsonb) value',[scope.organizationId,scope.clientId,actor,c.requestId,c.planId,c.operation,c.expected,JSON.stringify(c.body)])).rows[0].value;
   json(200,r);
  }catch{json(400,{error:'fixture command refused'});}
 });
 server.listen(port,'127.0.0.1');
 process.on('SIGTERM',()=>{server.close(()=>void Promise.allSettled([db.close(),nutrition.db.close()]).finally(()=>process.exit(0)));});
}
void main().catch(()=>{console.error('Local training rehearsal failed');process.exitCode=1;});
