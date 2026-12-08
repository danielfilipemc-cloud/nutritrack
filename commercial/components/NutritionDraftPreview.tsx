'use client';
import {useState} from 'react';
import {recipeDraftEstimate,equalDeclaredShare,draftPlanEstimate,type DraftEstimate} from '../lib/nutrition-draft-preview';
import type {FoodDraft} from '../lib/nutrition-editor';
import type {MealDraft} from '../lib/nutrition-plan-editor';
import type {DocumentVersion} from '../lib/nutrition-document-persistence';
import type {CompositionV1} from '../lib/nutrition-contract';
const labels={calories:'Energia',protein:'Proteína',carbs:'Hidratos',fat:'Gordura'};
const fmt=(n:number)=>new Intl.NumberFormat('pt-PT',{maximumFractionDigits:2}).format(n);
function Values({values,difference=false}:{values:CompositionV1['nutrients'];difference?:boolean}){
 return <p>{(Object.keys(labels) as (keyof typeof labels)[]).map(k=>labels[k]+': '+(values[k]===null?'—':(difference&&values[k]!>0?'+':'')+fmt(values[k]!)+' '+(k==='calories'?'kcal':'g'))).join(' · ')}</p>;
}
function Result({value}:{value:DraftEstimate}){
 return value.status==='ready'?<Values values={value.estimate.nutrients}/>:<p>{value.reason}</p>;
}
export function RecipeDraftPreview({foods}:{foods:FoodDraft[]}){
 const [portions,setPortions]=useState('1'),result=recipeDraftEstimate(foods);
 const count=/^\d+$/.test(portions)?Number(portions):0,valid=count>=1&&count<=100;
 return <section aria-label="Pré-visualização da receita" className="panel"><h3>Resumo do rascunho</h3>
 <div aria-live="polite"><Result value={result}/>{result.status==='ready'&&<p>Ingredientes indicados: {fmt(result.estimate.ingredientMassG)} g.</p>}</div>
 <details><summary>Simular porções iguais dos ingredientes</summary>
 <label>Porções iguais (simulação)<input type="number" min="1" max="100" step="1" value={portions} onChange={e=>setPortions(e.target.value)}/></label>
 {!valid?<p>Indica entre 1 e 100 porções.</p>:result.status==='ready'&&<div aria-live="polite"><p>Quantidade declarada por porção:</p><Values values={equalDeclaredShare(result,count)}/></div>}
 <p>Divisão hipotética dos ingredientes. Não calcula peso final, retenção ou composição após cozinhar.</p></details>
 <p>— significa desconhecido. Simulação não guardada; não declara consumo.</p></section>;
}
export function PlanDraftPreview({meals,recipes}:{meals:MealDraft[];recipes:DocumentVersion[]}){
 const [choices,setChoices]=useState<Record<string,string>>({});
 let result:ReturnType<typeof draftPlanEstimate>|null=null;
 try{result=draftPlanEstimate(meals,recipes,choices);}catch{/* invalid draft; no partial totals */}
 return <section aria-label="Pré-visualização do plano" className="panel"><h3>Resumo do rascunho</h3>
 {!result?<p>Revê os limites e a identidade das refeições.</p>:<>
 <div aria-live="polite"><h4>Opções principais</h4><Result value={result.primary}/></div>
 <details><summary>Comparar alternativas e simular uma escolha</summary>
 {result.meals.map((m,i)=><fieldset key={m.id}><legend>{m.label||'Refeição '+(i+1)}</legend>
 <label>Opção simulada<select value={choices[m.id]??''} onChange={e=>{const value=e.target.value;setChoices(old=>{const next={...old};if(value)next[m.id]=value;else delete next[m.id];return next;});}}><option value="">Prato principal</option>{choices[m.id]&&!m.alternatives.some(a=>a.id===choices[m.id])&&<option value={choices[m.id]}>Alternativa removida — revê a escolha</option>}{m.alternatives.map((a,j)=><option key={a.id} value={a.id}>{a.label||'Alternativa '+(j+1)}</option>)}</select></label>
 <Result value={m.selected}/>{m.alternatives.map((a,j)=><details key={a.id}><summary>{a.label||'Alternativa '+(j+1)} — detalhe</summary><Result value={a.result}/>{a.difference&&<><p>Diferença para o principal:</p><Values difference values={a.difference}/></>}</details>)}</fieldset>)}
 <button type="button" className="outline" onClick={()=>setChoices({})}>Repor opções principais</button>
 <div aria-live="polite"><h4>Total da seleção simulada</h4><Result value={result.selected}/></div></details></>}
 <p>Uma opção por refeição. A seleção não muda o plano e não declara consumo. — significa desconhecido. Receitas são estimadas apenas a partir da versão publicada carregada; a disponibilidade é confirmada pelo servidor ao guardar.</p></section>;
}
