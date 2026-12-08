'use client';
import {mealDraftSummary,type MealFoodDraft} from '../lib/nutrition-meal-draft';
import {nutrientKeys} from '../lib/nutrition-contract';
const labels={calories:'Energia',protein:'Proteína',carbs:'Hidratos',fat:'Gordura'};
const format=(n:number)=>new Intl.NumberFormat('pt-PT',{maximumFractionDigits:2}).format(n);
export default function MealDraftSummary({items}:{items:MealFoodDraft[]}){
 const result=mealDraftSummary(items);
 return <section className="panel aura-nutrition-tools" aria-label="Resumo da refeição em rascunho">
 <h4>Resumo da refeição em rascunho</h4>
 <div aria-live="polite">
 {result.status==='empty'?<p>Adiciona os alimentos e quantidades da refeição.</p>:result.status==='incomplete'?<p>Completa ou corrige os alimentos e quantidades para calcular a refeição inteira.</p>:<div className="aura-nutrition-tools-metrics" role="group" aria-label="Composição estimada do rascunho">{nutrientKeys.map(k=><article key={k}><span>{labels[k]}</span><strong>{result.estimate.nutrients[k]===null?'—':format(result.estimate.nutrients[k]!)}</strong><small>{k==='calories'?'kcal':'g'}{result.estimate.missing[k]>0?' · composição desconhecida em '+result.estimate.missing[k]+' alimento(s)':''}</small></article>)}</div>}
 </div><p>Estimativa desta refeição, não do dia inteiro. Só conta no diário depois de guardares o registo.</p>
 </section>;
}
