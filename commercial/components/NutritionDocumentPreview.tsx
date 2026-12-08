import type {DocumentVersion} from '../lib/nutrition-document-persistence';
import type {FrozenDish,PlanBody,RecipeBody} from '../lib/nutrition-document-command';
import type {NutritionItemV1} from '../lib/nutrition-command';
import {nutrientKeys,type CompositionV1} from '../lib/nutrition-contract';
import {declaredIngredients,compareMealOptions,plannedEstimate} from '../lib/nutrition-document-estimates';
const format=(n:number|null)=>n===null?'—':new Intl.NumberFormat('pt-PT',{maximumFractionDigits:2}).format(n);
const formatMass=(n:number)=>new Intl.NumberFormat('pt-PT',{maximumFractionDigits:3}).format(n);
const labels={calories:'Energia',protein:'Proteína',carbs:'Hidratos',fat:'Gordura'};
function Summary({estimate}:{estimate:ReturnType<typeof declaredIngredients>}){
 const totals=estimate.nutrients;
 return <><p>Composição declarada: {format(totals.calories)} kcal · proteína {format(totals.protein)} g · hidratos {format(totals.carbs)} g · gordura {format(totals.fat)} g. — significa desconhecido.</p>{estimate.requiresReview&&<p role="status">Composição a rever: existe pelo menos um ingrediente fora da verificação nominal de massa. Não interpretar estes totais como valores validados.</p>}</>;
}
function Foods({items}:{items:NutritionItemV1[]}){
 const estimate=declaredIngredients(items);
 return <><ul>{items.map((item,i)=><li key={i}>{item.label} · {formatMass(item.quantity.amount)} g</li>)}</ul><Summary estimate={estimate}/><p>Quantidade total dos ingredientes indicados: {formatMass(estimate.ingredientMassG)} g. Não representa necessariamente o peso final depois de cozinhar.</p></>;
}
function Dish({dish}:{dish:FrozenDish}){
 return dish.source==='manual'?<Foods items={dish.items}/>:<><p>{dish.snapshot.title} · receita versão {dish.revision} (composição congelada)</p><Foods items={dish.snapshot.items}/></>;
}
function Difference({values}:{values:CompositionV1['nutrients']}){
 return <p>Diferença para o prato principal: {nutrientKeys.map(k=>{const n=values[k];return labels[k]+' '+(n===null?'—':(n>0?'+':'')+format(n))+' '+(k==='calories'?'kcal':'g');}).join(' · ')}. Não confirma equivalência nutricional.</p>;
}
function Plan({body}:{body:PlanBody<FrozenDish>}){
 const estimate=plannedEstimate(body);
 return <><h4>Total das opções principais</h4><Summary estimate={estimate}/>{body.meals.map(meal=>{
  const comparison=compareMealOptions(meal);
  return <section key={meal.id}><h4>{meal.label}{meal.time?` · ${meal.time}`:''}</h4><Dish dish={meal.primary}/>{meal.alternatives.map((a,i)=><details key={a.id}><summary>Alternativa: {a.label}</summary><Dish dish={a.dish}/><Difference values={comparison.alternatives[i].difference}/></details>)}</section>;
 })}<p>Alternativas não são somadas ao prato principal. O documento não declara consumo.</p><p>Os valores estimados dependem do alimento, da parte edível e do estado de preparação. Não avaliam micronutrientes, alergénios nem adequação individual.</p></>;
}
export default function NutritionDocumentPreview({version}:{version:DocumentVersion}){
 return <details><summary>Consultar conteúdo da versão {version.revision}</summary>{version.body.notes&&<p>{version.body.notes}</p>}{version.kind==='recipe'?<Foods items={(version.body as RecipeBody).items}/>:<Plan body={version.body as PlanBody<FrozenDish>}/>}</details>;
}
