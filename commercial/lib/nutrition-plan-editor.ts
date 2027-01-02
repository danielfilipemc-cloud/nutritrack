import {foodDraft,foodItems,type FoodDraft} from './nutrition-editor';
import type {Dish,FrozenDish,RecipeBody,PlanBody} from './nutrition-document-command';
export type DishDraft={source:'manual'|'recipe';foods:FoodDraft[];recipeId:string;revision:string;snapshot?:RecipeBody};
export type MealDraft={id:string;label:string;time:string;primary:DishDraft;alternatives:{id:string;label:string;dish:DishDraft}[]};
export function dishDraft(dish?:Dish):DishDraft{return {source:dish?.source||'manual',foods:dish?.source==='manual'?dish.items.map(foodDraft):[foodDraft()],recipeId:dish?.source==='recipe'?dish.recipeId:'',revision:dish?.source==='recipe'?String(dish.revision):'',...(dish?.source==='recipe'&&'snapshot' in dish?{snapshot:structuredClone((dish as Extract<FrozenDish,{source:'recipe'}>).snapshot)}:{})};}
export function mealDraft(meal?:PlanBody['meals'][number]):MealDraft{return meal?{id:meal.id,label:meal.label,time:meal.time||'',primary:dishDraft(meal.primary),alternatives:meal.alternatives.map(a=>({...a,dish:dishDraft(a.dish)}))}:{id:crypto.randomUUID(),label:'',time:'',primary:dishDraft(),alternatives:[]};}
export function planBody(title:string,notes:string,meals:MealDraft[]):PlanBody{
 const dish=(d:DishDraft):Dish=>d.source==='manual'?{source:'manual',items:foodItems(d.foods)}:{source:'recipe',recipeId:d.recipeId,revision:Number(d.revision)};
 return {title,notes:notes||null,meals:meals.map(m=>({id:m.id,label:m.label,time:m.time||null,primary:dish(m.primary),alternatives:m.alternatives.map(a=>({id:a.id,label:a.label,dish:dish(a.dish)}))}))};
}

/** Personal editor retains exact recipe snapshots. New private dishes are manual. */
export function personalPlanBody(title:string,notes:string,meals:MealDraft[]):PlanBody<FrozenDish>{
 const dish=(d:DishDraft):FrozenDish=>{
  if(d.source==='manual')return {source:'manual',items:foodItems(d.foods)};
  if(!d.snapshot)throw new TypeError('Missing frozen recipe snapshot');
  return {source:'recipe',recipeId:d.recipeId,revision:Number(d.revision),snapshot:structuredClone(d.snapshot)};
 };
 return {title,notes:notes||null,meals:meals.map(m=>({id:m.id,label:m.label,time:m.time||null,primary:dish(m.primary),alternatives:m.alternatives.map(a=>({id:a.id,label:a.label,dish:dish(a.dish)}))}))};
}
