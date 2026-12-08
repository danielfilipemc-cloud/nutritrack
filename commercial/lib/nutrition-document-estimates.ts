import {nutritionTotals,nutrientKeys,type CompositionV1} from './nutrition-contract';
import type {NutritionItemV1} from './nutrition-command';
import type {FrozenDish,PlanBody,RecipeBody} from './nutrition-document-command';
import {validateManualComposition} from './nutrition-editor';

type Nutrients=CompositionV1['nutrients'];
export const frozenDishItems=(dish:FrozenDish):readonly NutritionItemV1[]=>dish.source==='manual'?dish.items:dish.snapshot.items;
/** Declared ingredient mass and estimated nutrient sums, NOT final cooked weight.
 * No assumed yield, retention, edible fraction, density or serving count.
 * Historical compositions remain readable; a failed nominal-mass check is visible.
 */
export function declaredIngredients(items:readonly NutritionItemV1[]){
 const totals=nutritionTotals(items.map(({composition,quantity})=>({composition,quantity})));
 const ingredientMassG=items.reduce((sum,item)=>sum+Math.round(item.quantity.amount*1000),0)/1000;
 const requiresReview=items.some(item=>{try{validateManualComposition(item.composition);return false;}catch{return true;}});
 return {ingredientMassG,nutrients:totals.nutrients,missing:totals.missing,requiresReview};
}
export function recipeEstimate(recipe:RecipeBody){return declaredIngredients(recipe.items);}
/** Alternative minus main. Difference between rounded displayed estimates,
 * never a recommendation, equivalence score or allergy/safety assessment.
 */
export function nutrientDifference(alternative:Nutrients,primary:Nutrients):Nutrients{
 return Object.fromEntries(nutrientKeys.map(k=>[k,alternative[k]===null||primary[k]===null?null:(Math.round(alternative[k]!*100)-Math.round(primary[k]!*100))/100])) as Nutrients;
}
/** Select exactly one dish per meal. Reject stale or foreign selection identities;
 * callers must reset when changing plan revision. Does not declare consumption.
 */
export function plannedEstimate(plan:PlanBody<FrozenDish>,choices:Readonly<Record<string,string>>={}){
 for(const [mealId,alternativeId] of Object.entries(choices)){
  const meal=plan.meals.find(m=>m.id===mealId);
  if(!meal||!meal.alternatives.some(a=>a.id===alternativeId))throw new RangeError('Opção não pertence a esta versão do plano.');
 }
 const selected=plan.meals.map(m=>({mealId:m.id,dish:Object.hasOwn(choices,m.id)?m.alternatives.find(a=>a.id===choices[m.id])!.dish:m.primary}));
 // Aggregate all ingredient portions directly; do not sum rounded meal subtotals.
 return declaredIngredients(selected.flatMap(m=>frozenDishItems(m.dish)));
}
export function compareMealOptions(meal:PlanBody<FrozenDish>['meals'][number]){
 const primary=declaredIngredients(frozenDishItems(meal.primary));
 return {primary,alternatives:meal.alternatives.map(a=>{
  const estimate=declaredIngredients(frozenDishItems(a.dish));
  return {id:a.id,label:a.label,estimate,difference:nutrientDifference(estimate.nutrients,primary.nutrients)};
 })};
}
