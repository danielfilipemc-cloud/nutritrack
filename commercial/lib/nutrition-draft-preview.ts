import {foodItems,type FoodDraft} from './nutrition-editor';
import type {DishDraft,MealDraft} from './nutrition-plan-editor';
import type {DocumentVersion} from './nutrition-document-persistence';
import type {NutritionItemV1} from './nutrition-command';
import {parseRecipeBody,type RecipeBody} from './nutrition-document-command';
import {declaredIngredients,nutrientDifference} from './nutrition-document-estimates';
import {nutrientKeys,type CompositionV1} from './nutrition-contract';

type Estimate=ReturnType<typeof declaredIngredients>;
type Ready={status:'ready';items:NutritionItemV1[];estimate:Estimate};
type Blocked={status:'incomplete';reason:string};
export type DraftEstimate=Ready|Blocked;
const blocked=(reason:string):Blocked=>({status:'incomplete',reason});
function estimate(items:NutritionItemV1[]):DraftEstimate{
 const result=declaredIngredients(items);
 return result.requiresReview?blocked('Composição a rever antes de calcular.'): {status:'ready',items,estimate:result};
}
export function recipeDraftEstimate(foods:readonly FoodDraft[]):DraftEstimate{
 if(foods.length<1||foods.length>8)return blocked('Indica entre um e oito ingredientes.');
 try{return estimate(foodItems(foods));}catch{return blocked('Completa os nomes, quantidades e composições válidas dos ingredientes.');}
}
/** Divide original declared amounts, not already rounded displayed subtotals.
 * This is a hypothetical equal allocation of inputs, NOT cooked yield/retention. */
export function equalDeclaredShare(result:Ready,count:number):CompositionV1['nutrients']{
 if(!Number.isInteger(count)||count<1||count>100)throw new RangeError('Indica entre 1 e 100 porções iguais.');
 return Object.fromEntries(nutrientKeys.map(k=>{
  if(result.items.some(i=>i.composition.nutrients[k]===null))return [k,null];
  // Three-decimal V1 nutrient and mass values give exact 1e-8 numerators.
  const numerator=result.items.reduce((s,i)=>s+Math.round(i.composition.nutrients[k]!*1000)*Math.round(i.quantity.amount*1000),0);
  if(!Number.isSafeInteger(numerator))throw new RangeError('Quantidade fora dos limites.');
  return [k,Math.floor((numerator+500000*count)/(1000000*count))/100];
 })) as CompositionV1['nutrients'];
}
export function resolveDraftDish(dish:DishDraft,recipes:readonly DocumentVersion[]):DraftEstimate{
 if(dish.source==='manual')return recipeDraftEstimate(dish.foods);
 if(!dish.recipeId||!/^\d+$/.test(dish.revision)||Number(dish.revision)<2)return blocked('Seleciona uma receita publicada e a sua versão.');
 // No fallback to a different version or to an older snapshot. Loaded list
 // is not a guarantee of current server availability; server checks on save.
 const found=recipes.filter(r=>r.documentId===dish.recipeId);
 if(found.length!==1||found[0].revision!==Number(dish.revision)||found[0].kind!=='recipe'||found[0].status!=='published')return blocked('Versão publicada não disponível na lista carregada. Atualiza ou carrega mais receitas; não foi substituída.');
 try{return estimate(parseRecipeBody(found[0].body as RecipeBody).items);}catch{return blocked('Composição da receita publicada inválida.');}
}
function total(results:DraftEstimate[]):DraftEstimate{
 if(!results.length)return blocked('Adiciona uma refeição.');
 if(results.some(r=>r.status==='incomplete'))return blocked('Total indisponível: pelo menos um prato selecionado precisa de revisão.');
 return estimate(results.flatMap(r=>r.status==='ready'?r.items:[]));
}
export function draftPlanEstimate(meals:readonly MealDraft[],recipes:readonly DocumentVersion[],choices:Readonly<Record<string,string>>={}){
 const ids=meals.flatMap(m=>[m.id,...m.alternatives.map(a=>a.id)]);
 if(meals.length<1||meals.length>12||meals.some(m=>m.alternatives.length>3)||new Set(ids).size!==ids.length)throw new RangeError('Identidades ou limites do plano inválidos.');
 const details=meals.map(meal=>{
  const primary=resolveDraftDish(meal.primary,recipes);
  const alternatives=meal.alternatives.map(a=>{
   const result=resolveDraftDish(a.dish,recipes);
   return {id:a.id,label:a.label,result,difference:primary.status==='ready'&&result.status==='ready'?nutrientDifference(result.estimate.nutrients,primary.estimate.nutrients):null};
  });
  const selected=Object.hasOwn(choices,meal.id)?alternatives.find(a=>a.id===choices[meal.id])?.result??blocked('Alternativa já não pertence à refeição. Seleciona outra opção.'):primary;
  return {id:meal.id,label:meal.label,primary,alternatives,selected};
 });
 const stale=Object.keys(choices).some(id=>!meals.some(m=>m.id===id));
 return {primary:total(details.map(m=>m.primary)),selected:stale?blocked('A seleção inclui uma refeição removida. Repõe as opções principais.'):total(details.map(m=>m.selected)),meals:details};
}
