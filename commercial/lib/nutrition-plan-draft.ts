import {frozenDishItems} from './nutrition-document-estimates';
import {parsePersonalPlanState,type PersonalPlanScope} from './nutrition-personal-plan';
import {validateManualComposition,type FoodDraft} from './nutrition-editor';
import type {NutritionItemV1} from './nutrition-command';
export type PlanDraftChoice={revision:number;mealId:string;alternativeId:string|null};
/** Copy an explicit choice from the student's exact loaded plan version.
 * Never writes a diary entry, infers meal kind/day or scales declared quantities.
 * The caller must re-read the authorized plan before copying; V1 diary entries
 * are independent manual snapshots, not persistent references to a plan. */
export function planChoiceDraft(raw:unknown,scope:PersonalPlanScope,choice:PlanDraftChoice):FoodDraft[]{
 const state=parsePersonalPlanState(raw,scope);
 if(state.status!=='available'||!state.body||state.revision!==choice.revision)throw new RangeError('O plano mudou ou já não está disponível. Volta a consultá-lo.');
 const meal=state.body.meals.find(m=>m.id===choice.mealId);
 if(!meal)throw new RangeError('Refeição já não disponível.');
 const dish=choice.alternativeId===null?meal.primary:meal.alternatives.find(a=>a.id===choice.alternativeId)?.dish;
 if(!dish)throw new RangeError('Opção indisponível neste contrato.');
 return frozenDishItems(dish).map((item: NutritionItemV1,i)=>{
  const n=validateManualComposition(item.composition).nutrients;
  return {key:meal.id+':'+i,label:item.label,grams:String(item.quantity.amount),calories:n.calories===null?'':String(n.calories),protein:n.protein===null?'':String(n.protein),carbs:n.carbs===null?'':String(n.carbs),fat:n.fat===null?'':String(n.fat)};
 });
}
