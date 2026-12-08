'use client';
import {useState} from 'react';
import {foodDecimal} from '../lib/nutrition-editor';
import {previewFoods,previewMethods,preparationPreview,type PreviewResult} from '../labs/food-catalog/preparation-preview.mjs';
const format=(n:number|null)=>n===null?'—':new Intl.NumberFormat('pt-PT',{maximumFractionDigits:2}).format(n);
export default function NutritionPreparationPreview(){
 const [food,setFood]=useState(previewFoods[0].id),[method,setMethod]=useState(''),[grams,setGrams]=useState('100'),[accepted,setAccepted]=useState(false);
 const options=previewMethods(food),choice=options.find(m=>m.id===method);
 let result:PreviewResult|null=null,error='';
 if(method){try{const mass=foodDecimal(grams);if(mass===null)throw Error('Indica o peso edível cru.');result=preparationPreview({foodId:food,method,grams:mass,acceptGroupEstimate:accepted});}catch(e){error=e instanceof Error?e.message:'Revê os dados.';}}
 return <details><summary>Simular preparação de um ingrediente (experimental)</summary>
 <p>Consulta temporária de cinco micronutrientes de três alimentos USDA. Não guarda receitas, não altera planos nem regista consumo.</p>
 <label>Alimento<select value={food} onChange={e=>{setFood(Number(e.target.value));setMethod('');setAccepted(false);}}>{previewFoods.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</select></label>
 <label>Peso edível cru (g)<input inputMode="decimal" value={grams} maxLength={12} onChange={e=>setGrams(e.target.value)}/></label>
 <label>Método de preparação<select value={method} onChange={e=>{setMethod(e.target.value);setAccepted(false);}}><option value="">Selecionar método</option>{options.map(m=><option key={m.id} value={m.id}>{m.label}{m.supported?'':' — sem referência mapeada'}</option>)}</select></label>
 {choice?.supported&&<label><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/> Usar estimativa publicada para o grupo alimentar, não medição individual.</label>}
 {error&&<p role="alert">{error}</p>}
 {result&&<div aria-live="polite">
 {result.status==='unsupported'?<p>Não temos uma referência mapeada para esta combinação. Nenhum valor após confeção foi calculado.</p>:result.status==='confirmation-required'?<p>Confirma a aproximação por grupo alimentar para calcular a retenção.</p>:<p>Estimativa dos nutrientes provenientes deste ingrediente, na quantidade inicial indicada.</p>}
 <table><caption>Quantidade de nutrientes antes e após preparação</caption><thead><tr><th scope="col">Nutriente</th><th scope="col">Antes</th><th scope="col">Após</th></tr></thead><tbody>{result.metrics.map(m=><tr key={m.id}><th scope="row">{m.label}</th><td>{format(m.initial)} {m.initial===null?'':m.unit}</td><td>{format(m.retained)} {m.retained===null?'':m.unit}</td></tr>)}</tbody></table>
 <p>— significa desconhecido ou não calculado. Sem estimativa de calorias, macronutrientes, peso cozinhado ou composição de uma refeição completa. Não inclui água, sal, óleo ou outros ingredientes adicionados.</p>
 <details><summary>Origem e método</summary><p><a href={result.source.url} target="_blank" rel="noreferrer">USDA Foundation Foods · {result.source.foodId}</a> · {result.source.description}</p>{result.profile&&<><p><a href={result.profile.url} target="_blank" rel="noreferrer">USDA retenção · {result.profile.code} · página {result.profile.page}</a></p><ul>{result.metrics.map(m=><li key={m.id}>{m.label}: {m.factorPercent===null?'—':m.factorPercent+'%'}</li>)}</ul></>}</details>
 </div>}
 </details>;
}
