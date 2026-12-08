import {parseNutritionCommandV1,type NutritionItemV1} from './nutrition-command';
import {parseCompositionV1,type CompositionV1} from './nutrition-contract';
import type {DocumentVersion} from './nutrition-document-persistence';
import type {Dish,FrozenDish,PlanBody,RecipeBody} from './nutrition-document-command';
export type FoodDraft={key:string;label:string;grams:string;calories:string;protein:string;carbs:string;fat:string};
const keys=['calories','protein','carbs','fat'] as const;
export function foodDraft(item?:NutritionItemV1):FoodDraft{
 return {key:crypto.randomUUID(),label:item?.label||'',grams:item?String(item.quantity.amount):'100',...Object.fromEntries(keys.map(k=>[k,item?.composition.nutrients[k]===null||!item?'':String(item.composition.nutrients[k])]))} as FoodDraft;
}
/** Parse a human-entered decimal. Blank means unknown, not zero. */
export function foodDecimal(value:string):number|null{
 const text=value.trim();
 if(!text)return null;
 if(!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(text))throw new RangeError('Indica valores decimais válidos, sem separadores de milhares.');
 const number=Number(text.replace(',','.'));
 if(!Number.isFinite(number))throw new RangeError('Valor numérico inválido.');
 return number;
}
/** New manual entries only. Never reinterpret or rewrite historical V1 snapshots.
 * Nominal mass plausibility, not a laboratory measurement or legal tolerance decision.
 * 1.5g allowance is the combined maximum upward rounding of three independently
 * rounded whole-gram declarations. EU guidance: https://food.ec.europa.eu/food-safety/labelling-and-nutrition/food-information-consumers-legislation/nutrition-labelling_en
 * Null is excluded from the known subtotal; the unknown nutrient stays null.
 */
export function validateManualComposition(input:unknown):CompositionV1{
 const composition=parseCompositionV1(input),n=composition.nutrients;
 const knownMilliGrams=[n.protein,n.carbs,n.fat].reduce<number>((sum,value)=>sum+(value===null?0:Math.round(value*1000)),0);
 if(knownMilliGrams>101500)throw new RangeError('Revê o rótulo: a soma conhecida de proteína, hidratos e gordura excede a massa de 100 g, mesmo admitindo arredondamento.');
 return composition;
}
type FoodInput=Omit<FoodDraft,'key'>&{key?:string};
export function foodItems(drafts:readonly FoodInput[]):NutritionItemV1[]{
 const items=drafts.map(d=>({label:d.label,source:'manual',quantity:{amount:foodDecimal(d.grams),unit:'g'},composition:validateManualComposition({contractVersion:1,basis:{amount:100,unit:'g'},nutrients:Object.fromEntries(keys.map(k=>[k,foodDecimal(d[k])]))})}));
 return parseNutritionCommandV1({contractVersion:1,requestId:'00000000-0000-0000-0000-000000000001',mealId:null,expectedRevision:0,consumedOn:'2000-01-01',mealKind:'other',operation:'save',items},'2000-01-01').items;
}
/** Remove resolved snapshots ONLY to restore editable references, never their revision. */
export function editableDocument(version:DocumentVersion):RecipeBody|PlanBody{
 if(version.kind==='recipe')return structuredClone(version.body as RecipeBody);
 const body=version.body as PlanBody<FrozenDish>;
 const dish=(d:FrozenDish):Dish=>d.source==='manual'?structuredClone(d):{source:'recipe',recipeId:d.recipeId,revision:d.revision};
 return {title:body.title,notes:body.notes,meals:body.meals.map(m=>({...m,primary:dish(m.primary),alternatives:m.alternatives.map(a=>({...a,dish:dish(a.dish)}))}))};
}
