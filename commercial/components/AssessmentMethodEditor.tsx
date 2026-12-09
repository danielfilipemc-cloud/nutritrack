'use client';
import {useState,type FormEvent} from 'react';
import {prepareAssessmentContext,type AssessmentContextV1,type AssessmentContextCommand,type AssessmentRow,type AssessmentMetric,type MeasurementMethod,type ReportedComposition} from '../lib/assessment-context';
import type {TrainingScope} from '../lib/training-contract';
import {measurement} from '../lib/validation';
const fields=[['weight_kg','Peso',['scale']],['height_cm','Altura',['stadiometer']],['waist_cm','Cintura',['waist-midpoint','waist-umbilicus','waist-other']]] as const;
const methodLabels={scale:'Balança',stadiometer:'Estadiómetro','waist-midpoint':'Ponto médio costela/crista ilíaca','waist-umbilicus':'Nível do umbigo','waist-other':'Outro local documentado'};
type MethodDraft={method:MeasurementMethod['method']|'';device:string;protocol:string;conditions:MeasurementMethod['conditions']};
type CompositionDraft={method:ReportedComposition['method']|'';device:string;protocol:string;conditions:ReportedComposition['conditions'];bodyFatPct:string;fatMassKg:string;fatFreeMassKg:string;leanSoftTissueKg:string};
export type AssessmentMethodDraft={methods:Record<AssessmentMetric,MethodDraft>;composition:CompositionDraft};
const blank=():MethodDraft=>({method:'',device:'',protocol:'',conditions:'unknown'});
const blankComposition=():CompositionDraft=>({method:'',device:'',protocol:'',conditions:'unknown',bodyFatPct:'',fatMassKg:'',fatFreeMassKg:'',leanSoftTissueKg:''});
export function assessmentMethodDraft(r:AssessmentContextV1|null):AssessmentMethodDraft{
 const m=r?.methods,c=r?.composition;
 return {methods:{weight_kg:m?.weight_kg?{...m.weight_kg}:blank(),height_cm:m?.height_cm?{...m.height_cm}:blank(),waist_cm:m?.waist_cm?{...m.waist_cm}:blank()},composition:c?{...c,bodyFatPct:String(c.bodyFatPct??''),fatMassKg:String(c.fatMassKg??''),fatFreeMassKg:String(c.fatFreeMassKg??''),leanSoftTissueKg:String(c.leanSoftTissueKg??'')}:blankComposition()};
}
function ProtocolFields({v,onChange}:{v:{device:string;protocol:string;conditions:MethodDraft['conditions']};onChange:(p:Partial<typeof v>)=>void}){
 return <><label>Equipamento (modelo ou código interno)<input required maxLength={100} value={v.device} onChange={e=>onChange({device:e.target.value})}/></label><label>Protocolo e versão<input required maxLength={100} value={v.protocol} onChange={e=>onChange({protocol:e.target.value})}/></label><label>Condições de medição<select aria-label="Condições de medição" value={v.conditions} onChange={e=>onChange({conditions:e.target.value as MethodDraft['conditions']})}><option value="unknown">Não confirmadas</option><option value="followed">Protocolo seguido (declaração)</option><option value="different">Condições diferentes</option></select></label></>;
}
/** Controlled review candidate, no browser SQL or automatic persistence.
 * Host must resolve exact current parent, authenticated capability and receipt. */
export default function AssessmentMethodEditor(p:{parent:AssessmentRow;scope:TrainingScope;today:string;expectedRevision:number;requestId:string;value:AssessmentMethodDraft;disabled?:boolean;onChange:(v:AssessmentMethodDraft)=>void;onPrepare:(v:AssessmentContextCommand)=>void}){
 const [error,setError]=useState(''),v=p.value,c=v.composition;
 const set=(x:AssessmentMethodDraft)=>{setError('');p.onChange(x);};
 function submit(e:FormEvent){e.preventDefault();if(p.disabled)return;try{
  const methods=Object.fromEntries(fields.map(([k])=>[k,v.methods[k].method?{...v.methods[k]}:null]));
  const composition=c.method?{...c,bodyFatPct:measurement(c.bodyFatPct,100,2),fatMassKg:measurement(c.fatMassKg,500,2),fatFreeMassKg:measurement(c.fatFreeMassKg,500,2),leanSoftTissueKg:measurement(c.leanSoftTissueKg,500,2)}:null;
  const {weight_kg,height_cm,waist_cm}=p.parent;
  p.onPrepare(prepareAssessmentContext({requestId:p.requestId,expectedRevision:p.expectedRevision,context:{contractVersion:1,scope:p.scope,assessmentId:p.parent.id,assessmentRevision:p.parent.revision,day:p.parent.assessed_on,values:{weight_kg,height_cm,waist_cm},methods,composition,revision:p.expectedRevision+1}},p.parent,p.scope,p.today));setError('');
 }catch(e){setError(e instanceof Error?e.message:'Revê o contexto.');}}
 return <form aria-label="Contexto da avaliação" onSubmit={submit}><fieldset disabled={p.disabled}><legend>Método e condições · {p.parent.assessed_on}</legend><p>Documenta apenas o que foi realmente feito. Não inventes método para medições antigas.</p>
 {fields.filter(([k])=>p.parent[k]!==null).map(([k,label,options])=>{const m=v.methods[k];const patch=(d:Partial<MethodDraft>)=>set({...v,methods:{...v.methods,[k]:{...m,...d}}});return <fieldset key={k} aria-label={'Medição: '+label}><legend>{label}</legend><label>Método<select aria-label={'Método de '+label.toLowerCase()} value={m.method} onChange={e=>{if(m.method&&m.method!==e.target.value&&!window.confirm('Limpar as condições do método anterior?'))return;set({...v,methods:{...v.methods,[k]:{...blank(),method:e.target.value as MethodDraft['method']}}});}}><option value="">Não documentado</option>{options.map(x=><option key={x} value={x}>{methodLabels[x]}</option>)}</select></label>{m.method&&<ProtocolFields v={m} onChange={patch}/>}</fieldset>;})}
 <fieldset aria-label="Composição corporal · resultado de relatório existente"><legend>Composição corporal · resultado de relatório existente</legend><p>Introduz apenas valores efetivamente reportados. Não calculamos percentagem de gordura a partir de peso, IMC ou cintura, nem prescrevemos exames.</p><label>Método do relatório<select aria-label="Método do relatório" value={c.method} onChange={e=>{if(c.method&&c.method!==e.target.value&&!window.confirm('Mudar método limpa os valores anteriores. Continuar?'))return;set({...v,composition:{...blankComposition(),method:e.target.value as CompositionDraft['method']}});}}><option value="">Não disponível</option><option value="bia">Bioimpedância (BIA)</option><option value="dxa">DXA</option></select></label>
 {c.method&&<><ProtocolFields v={c} onChange={d=>set({...v,composition:{...c,...d}})}/>
 {([['bodyFatPct','Gordura corporal reportada (%)'],['fatMassKg','Massa gorda reportada (kg)'],...(c.method==='bia'?[['fatFreeMassKg','Massa isenta de gordura reportada (kg)']]:[['leanSoftTissueKg','Massa magra de tecidos moles reportada (kg)']])] as [keyof CompositionDraft,string][]).map(([k,label])=><label key={k}>{label}<input inputMode="decimal" value={c[k]} onChange={e=>set({...v,composition:{...c,[k]:e.target.value}})}/></label>)}
 <p>Os resultados dependem do equipamento e protocolo. Massa magra não é uma medição direta de músculo.</p></>}</fieldset>
 {error&&<p role="alert">{error}</p>}<button>Validar contexto</button><p>Validar não guarda nem partilha a avaliação.</p></fieldset></form>;
}
