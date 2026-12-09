import {trainingCatalogVersion,trainingExercise,type TrainingMode} from './training-catalog';
import {validDate} from './validation';
export type TrainingScope={organizationId:string;clientId:string};
export type TrainingPosition={id:string;exerciseId:string;mode:TrainingMode;counting:'total'|'per-side';target:{min:number;max:number};loadKg:number|null;rir:number|null};
export type TrainingBlockV1={id:string;title:string;kind:'single'|'circuit';rounds:number;restSeconds:number;items:TrainingPosition[]};
export type TrainingSessionV1={id:string;title:string;blocks:TrainingBlockV1[]};
export type TrainingPlanV1={contractVersion:1;catalogVersion:typeof trainingCatalogVersion;scope:TrainingScope;planId:string;revision:number;title:string;from:string;to:string;sessions:TrainingSessionV1[]};
type Slot={itemId:string;round:number;side:'total'|'left'|'right'};
type Result=Slot&{status:'performed'|'skipped'|'not-recorded';amount:number|null;loadKg:number|null;rir:number|null};
export type TrainingExecutionV1={contractVersion:1;scope:TrainingScope;requestId:string;planId:string;planRevision:number;sessionId:string;performedOn:string;outcome:'completed'|'partial';note:string|null;results:Result[]};
function fail(message:string):never{throw new RangeError(message);}
function object(v:unknown,keys:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))return fail('Campos do treino inválidos.');return v as Record<string,unknown>;}
const uuid=(v:unknown):string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v)&&v!=='00000000-0000-0000-0000-000000000000'?v:fail('Identificador inválido.');
const integer=(v:unknown,min:number,max:number):number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max?v:fail('Valor fora dos limites técnicos.');
const kg=(v:unknown):number|null=>v===null?null:typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1000&&Number(v.toFixed(2))===v?v:fail('Carga inválida.');
const rir=(v:unknown):number|null=>v===null?null:integer(v,0,10);
const text=(v:unknown,min:number,max:number):string=>typeof v==='string'&&v.trim().length>=min&&v.trim().length<=max?v.trim():fail('Texto inválido.');
const date=(v:unknown):string=>typeof v==='string'&&validDate(v)&&v>='2000-01-01'&&v<='2100-12-31'?v:fail('Data inválida.');
function list(v:unknown,min:number,max:number):unknown[]{if(!Array.isArray(v)||v.length<min||v.length>max)return fail('Quantidade de elementos inválida.');return v;}
function scope(v:unknown):TrainingScope{const s=object(v,['organizationId','clientId']);return {organizationId:uuid(s.organizationId),clientId:uuid(s.clientId)};}
const same=(a:TrainingScope,b:TrainingScope)=>a.organizationId===b.organizationId&&a.clientId===b.clientId;
function unique(ids:Set<string>,v:unknown){const id=uuid(v);if(ids.has(id))return fail('Identificador repetido no plano.');ids.add(id);return id;}
/** Parse an explicit versioned plan; no exercise suggestions or automatic prescription. */
export function parseTrainingPlan(raw:unknown):TrainingPlanV1{
 const p=object(raw,['contractVersion','catalogVersion','scope','planId','revision','title','from','to','sessions']);
 if(p.contractVersion!==1||p.catalogVersion!==trainingCatalogVersion)return fail('Versão de treino não suportada.');
 const from=date(p.from),to=date(p.to);if(from>to)return fail('Período do plano inválido.');
 const ids=new Set<string>();let positions=0,slots=0;
 const sessions=list(p.sessions,1,6).map(rawSession=>{
  const s=object(rawSession,['id','title','blocks']),id=unique(ids,s.id);
  const blocks=list(s.blocks,1,8).map(rawBlock=>{
   const b=object(rawBlock,['id','title','kind','rounds','restSeconds','items']),blockId=unique(ids,b.id);
   if(b.kind!=='single'&&b.kind!=='circuit')return fail('Formato de bloco inválido.');
   const kind=b.kind,rounds=integer(b.rounds,1,12),restSeconds=integer(b.restSeconds,0,3600);
   const items=list(b.items,kind==='single'?1:2,kind==='single'?1:6).map(rawItem=>{
    const i=object(rawItem,['id','exerciseId','mode','counting','target','loadKg','rir']),itemId=unique(ids,i.id);
    if(typeof i.exerciseId!=='string')return fail('Exercício inválido.');
    const exercise=trainingExercise(i.exerciseId);
    if(i.mode!=='reps'&&i.mode!=='seconds'||!exercise.modes.includes(i.mode))return fail('Unidade incompatível com o exercício.');
    if(i.counting!=='total'&&i.counting!=='per-side'||!exercise.sides.includes(i.counting))return fail('Contagem incompatível com o exercício.');
    const target=object(i.target,['min','max']),limit=i.mode==='reps'?1000:3600,min=integer(target.min,1,limit),max=integer(target.max,min,limit),loadKg=kg(i.loadKg),reserve=rir(i.rir);
    if(exercise.load==='unquantified'&&loadKg!==null||i.mode==='seconds'&&reserve!==null)return fail('Carga ou RIR incompatível com o protocolo.');
    positions++;slots+=rounds*(i.counting==='per-side'?2:1);
    return {id:itemId,exerciseId:exercise.id,mode:i.mode,counting:i.counting,target:{min,max},loadKg,rir:reserve} satisfies TrainingPosition;
   });return {id:blockId,title:text(b.title,1,80),kind,rounds,restSeconds,items} satisfies TrainingBlockV1;
  });return {id,title:text(s.title,1,80),blocks};
 });
 if(positions>80||slots>960)return fail('Plano excede os limites técnicos.');
 return {contractVersion:1,catalogVersion:trainingCatalogVersion,scope:scope(p.scope),planId:uuid(p.planId),revision:integer(p.revision,1,1000000),title:text(p.title,2,120),from,to,sessions};
}
export function trainingSlots(session:TrainingSessionV1):Slot[]{
 return session.blocks.flatMap(b=>Array.from({length:b.rounds},(_,r)=>b.items.flatMap(i=>(i.counting==='per-side'?['left','right'] as const:['total'] as const).map(side=>({itemId:i.id,round:r+1,side})))).flat());
}
const slotKey=(s:Slot)=>s.itemId+':'+s.round+':'+s.side;
/** Must be supplied the exact trusted active published snapshot by the future
 * authorized writer. Client values are never evidence of active publication. */
export function parseTrainingExecution(raw:unknown,published:unknown,authorizedScope:TrainingScope,today:string):TrainingExecutionV1{
 const plan=parseTrainingPlan(published),v=object(raw,['contractVersion','scope','requestId','planId','planRevision','sessionId','performedOn','outcome','note','results']);
 const s=scope(v.scope),day=date(v.performedOn),session=plan.sessions.find(x=>x.id===v.sessionId);
 if(v.contractVersion!==1||!same(s,authorizedScope)||!same(plan.scope,authorizedScope)||v.planId!==plan.planId||v.planRevision!==plan.revision||!session||day<plan.from||day>plan.to||day>date(today))return fail('Plano, sessão, data ou âmbito inválido.');
 if(v.outcome!=='completed'&&v.outcome!=='partial')return fail('Estado inválido.');
 const expected=trainingSlots(session),provided=list(v.results,expected.length,expected.length),items=new Map(session.blocks.flatMap(b=>b.items.map(i=>[i.id,i] as const))),seen=new Map<string,Result>();
 for(const rawResult of provided){
  const r=object(rawResult,['itemId','round','side','status','amount','loadKg','rir']),itemId=uuid(r.itemId),i=items.get(itemId);
  if(!i||r.side!=='total'&&r.side!=='left'&&r.side!=='right'||r.status!=='performed'&&r.status!=='skipped'&&r.status!=='not-recorded')return fail('Resultado inválido.');
  const slot={itemId,round:integer(r.round,1,12),side:r.side} satisfies Slot,key=slotKey(slot);
  if(seen.has(key)||!expected.some(e=>slotKey(e)===key))return fail('Série ou lado repetido ou inválido.');
  const amount=r.status==='performed'?integer(r.amount,1,i.mode==='reps'?1000:3600):null,loadKg=kg(r.loadKg),reserve=rir(r.rir);
  if(r.status!=='performed'&&(r.amount!==null||loadKg!==null||reserve!==null)||trainingExercise(i.exerciseId).load==='unquantified'&&loadKg!==null||i.mode==='seconds'&&reserve!==null)return fail('Resultado incompatível com o protocolo.');
  seen.set(key,{...slot,status:r.status,amount,loadKg,rir:reserve});
 }
 const results=expected.map(e=>seen.get(slotKey(e))!);
 if(v.outcome==='completed'&&results.some(r=>r.status!=='performed'))return fail('Existem séries por realizar ou confirmar.');
 return {contractVersion:1,scope:s,requestId:uuid(v.requestId),planId:plan.planId,planRevision:plan.revision,sessionId:session.id,performedOn:day,outcome:v.outcome,note:v.note===null?null:text(v.note,1,500),results};
}
/** Descriptive counts by position, never a score, muscle stimulus, work or calorie estimate.
 * Per-side records stay separate; sum external kg × reps only for total-counted,
 * repetition-based quantified positions with ALL performed loads known. */
export function summarizeTraining(raw:unknown,published:unknown,authorizedScope:TrainingScope,today:string){
 const plan=parseTrainingPlan(published),execution=parseTrainingExecution(raw,plan,authorizedScope,today),session=plan.sessions.find(s=>s.id===execution.sessionId)!;
 return session.blocks.flatMap(b=>b.items.map(i=>{
  const rows=execution.results.filter(r=>r.itemId===i.id),performed=rows.filter(r=>r.status==='performed');
  const amount=(side:Slot['side'])=>{const selected=performed.filter(r=>r.side===side);return selected.length?selected.reduce((sum,r)=>sum+r.amount!,0):null;};
  const known=performed.length>0&&performed.every(r=>r.loadKg!==null)&&i.mode==='reps'&&i.counting==='total'&&trainingExercise(i.exerciseId).load==='external-total-kg';
  return {itemId:i.id,exerciseId:i.exerciseId,mode:i.mode,counting:i.counting,plannedSlots:rows.length,performedSlots:performed.length,skippedSlots:rows.filter(r=>r.status==='skipped').length,unrecordedSlots:rows.filter(r=>r.status==='not-recorded').length,total:i.counting==='total'?amount('total'):null,left:i.counting==='per-side'?amount('left'):null,right:i.counting==='per-side'?amount('right'):null,recordedExternalKgReps:known?performed.reduce((sum,r)=>sum+Math.round(r.loadKg!*100)*r.amount!,0)/100:null};
 }));
}
