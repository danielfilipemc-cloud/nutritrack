import {trainingCatalogVersion,trainingExercise,type TrainingMode} from './training-catalog';
import {parseTrainingPlan,trainingSlots,type TrainingPlanV1,type TrainingScope,type TrainingExecutionV1} from './training-contract';
import {prepareTrainingWrite} from './training-write';
import type {TrainingActiveV1} from './training-read';
export type PositionDraft={id:string;exerciseId:string;mode:TrainingMode|'';counting:'total'|'per-side'|'';min:string;max:string;loadKg:string;rir:string};
export type BlockDraft={id:string;title:string;kind:'single'|'circuit';rounds:string;restSeconds:string;items:PositionDraft[]};
export type SessionDraft={id:string;title:string;blocks:BlockDraft[]};
export type PlanDraft={title:string;from:string;to:string;sessions:SessionDraft[]};
export const newPosition=(id:string):PositionDraft=>({id,exerciseId:'',mode:'',counting:'',min:'',max:'',loadKg:'',rir:''});
export const newBlock=(id:string,itemId:string):BlockDraft=>({id,title:'',kind:'single',rounds:'',restSeconds:'',items:[newPosition(itemId)]});
export const newSession=(id:string,blockId:string,itemId:string):SessionDraft=>({id,title:'',blocks:[newBlock(blockId,itemId)]});
export const newPlanDraft=(today:string):PlanDraft=>({title:'',from:today,to:'',sessions:[]});
const str=(n:number|null)=>n===null?'':String(n);
function numberField(s:string,optional=false,decimal=false):number|null{
 if(optional&&s.trim()==='')return null;
 if(!(decimal?/^\d+(?:[.,]\d{1,2})?$/:/^\d+$/).test(s.trim()))throw new RangeError('Introduz um número válido; deixa em branco apenas os campos opcionais.');
 const n=Number(s.trim().replace(',','.'));if(!Number.isFinite(n))throw new RangeError('Número inválido.');return n;
}
export function editTrainingPlan(raw:unknown):PlanDraft{
 const p=parseTrainingPlan(raw);return {title:p.title,from:p.from,to:p.to,sessions:p.sessions.map(s=>({id:s.id,title:s.title,blocks:s.blocks.map(b=>({id:b.id,title:b.title,kind:b.kind,rounds:str(b.rounds),restSeconds:str(b.restSeconds),items:b.items.map(i=>({id:i.id,exerciseId:i.exerciseId,mode:i.mode,counting:i.counting,min:str(i.target.min),max:str(i.target.max),loadKg:str(i.loadKg),rir:str(i.rir)}))}))}))};
}
export function draftTrainingPlan(draft:PlanDraft,scope:TrainingScope,planId:string,revision:number):TrainingPlanV1{
 return parseTrainingPlan({contractVersion:1,catalogVersion:trainingCatalogVersion,scope,planId,revision,title:draft.title,from:draft.from,to:draft.to,sessions:draft.sessions.map(s=>({id:s.id,title:s.title,blocks:s.blocks.map(b=>({id:b.id,title:b.title,kind:b.kind,rounds:numberField(b.rounds),restSeconds:numberField(b.restSeconds),items:b.items.map(i=>({id:i.id,exerciseId:i.exerciseId,mode:i.mode,counting:i.counting,target:{min:numberField(i.min),max:numberField(i.max)},loadKg:numberField(i.loadKg,true,true),rir:numberField(i.rir,true)}))}))}))});
}
export function changeExercise(i:PositionDraft,exerciseId:string):PositionDraft{
 if(exerciseId===i.exerciseId)return {...i};
 if(exerciseId==='')return newPosition(i.id);
 const e=trainingExercise(exerciseId);return {...newPosition(i.id),exerciseId,mode:e.modes.length===1?e.modes[0]:'',counting:e.sides.length===1?e.sides[0]:''};
}
export type ExecutionResultDraft={itemId:string;round:number;side:'total'|'left'|'right';status:'performed'|'skipped'|'not-recorded';amount:string;loadKg:string;rir:string};
export type ExecutionEditorDraft={publicationRevision:number;planRevision:number;sessionId:string;performedOn:string;outcome:'completed'|'partial';note:string;results:ExecutionResultDraft[]};
export function newTrainingExecution(active:TrainingActiveV1,sessionId:string,today:string):ExecutionEditorDraft{
 const p=parseTrainingPlan(active.plan),s=p.sessions.find(s=>s.id===sessionId);if(!s)throw new RangeError('Sessão indisponível.');
 return {publicationRevision:active.publicationRevision,planRevision:p.revision,sessionId,performedOn:today,outcome:'partial',note:'',results:trainingSlots(s).map(slot=>({...slot,status:'not-recorded',amount:'',loadKg:'',rir:''}))};
}
export function changeResultStatus(row:ExecutionResultDraft,status:ExecutionResultDraft['status']):ExecutionResultDraft{
 return status==='performed'?{...row,status}:{...row,status,amount:'',loadKg:'',rir:''};
}
export function executionTrainingCommand(draft:ExecutionEditorDraft,active:TrainingActiveV1,scope:TrainingScope,requestId:string,today:string){
 if(draft.publicationRevision!==active.publicationRevision||draft.planRevision!==active.plan.revision)throw new RangeError('O plano mudou. Conserva o rascunho e consulta a versão atual.');
 const body={contractVersion:1,scope,requestId,planId:active.plan.planId,planRevision:draft.planRevision,sessionId:draft.sessionId,performedOn:draft.performedOn,outcome:draft.outcome,note:draft.note.trim()||null,results:draft.results.map(r=>({...r,amount:numberField(r.amount,r.status!=='performed'),loadKg:numberField(r.loadKg,true,true),rir:numberField(r.rir,true)}))};
 const cmd=prepareTrainingWrite({requestId,planId:active.plan.planId,operation:'record',expected:active.publicationRevision,body},scope,today,{eventRevision:active.publicationRevision,plan:active.plan});
 if(cmd.operation!=='record')throw new Error('Invalid command');return cmd;
}
export function executionDraftProgress(draft:ExecutionEditorDraft){
 return {slots:draft.results.length,performed:draft.results.filter(r=>r.status==='performed').length,skipped:draft.results.filter(r=>r.status==='skipped').length,unrecorded:draft.results.filter(r=>r.status==='not-recorded').length};
}
export type ValidatedExecutionDraft=TrainingExecutionV1;
