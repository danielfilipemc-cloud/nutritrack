import {foodItems,type FoodDraft} from './nutrition-editor';
import {nutritionTotals,nutrientKeys} from './nutrition-contract';
export type MealFoodDraft=Omit<FoodDraft,'key'>;
export function isPristineMealFood(item:MealFoodDraft):boolean{
 return item.label===''&&item.grams==='100'&&nutrientKeys.every(k=>item[k]==='');
}
/** Only the exact untouched initial placeholder may be replaced. Preserve every
 * other input, even when it is incomplete. Never merge by label or infer amounts. */
export function appendMealFood(items:readonly MealFoodDraft[],next:MealFoodDraft):MealFoodDraft[]{
 if(items.length===1&&isPristineMealFood(items[0]))return [{...next}];
 if(items.length>=50)throw new RangeError('Limite de alimentos nesta refeição.');
 return [...items,{...next}];
}
/** Same parser and arithmetic as saving a manual V1 meal. No partial total if
 * any line is invalid; unknown nutrients in a valid line remain unknown. */
export function mealDraftSummary(items:readonly MealFoodDraft[]){
 if(items.length===1&&isPristineMealFood(items[0]))return {status:'empty' as const};
 try{
  const parsed=foodItems(items);
  return {status:'ready' as const,estimate:nutritionTotals(parsed.map(({composition,quantity})=>({composition,quantity})))};
 }catch{return {status:'incomplete' as const};}
}
