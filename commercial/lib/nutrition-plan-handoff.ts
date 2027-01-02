// Candidate projection for reviewed assisted handoff; intentionally no RPC,
// authorization, publication, database write or link between personal/staff data.
// A future caller MUST read the exact active published revision in the authorized
// organization/client scope, confirm the recipient and review recipe metadata.
import {parseDocumentBody,type FrozenDish,type PlanBody} from './nutrition-document-command';
import {waterObject as object,waterId as uuid,waterRevision as revision} from './nutrition-water-command';

type ManualDish=Extract<FrozenDish,{source:'manual'}>;
export type RecipeReference={mealId:string;alternativeId:string|null;recipeId:string;revision:number;title:string;notes:string|null};
export type ReviewedPlanProjection={
 source:{documentId:string;revision:number};
 body:PlanBody<ManualDish>;
 recipeReferences:RecipeReference[];
};
export function projectPublishedPlanForReview(value:unknown,expected:{documentId:string;revision:number}):ReviewedPlanProjection{
 const source=object(value,['documentId','revision','kind','status','body']);
 const documentId=uuid(source.documentId),sourceRevision=revision(source.revision);
 if(documentId!==uuid(expected.documentId)||sourceRevision!==revision(expected.revision)||source.kind!=='plan'||source.status!=='published')throw new TypeError('Exact published plan revision required');
 const plan=parseDocumentBody('plan',source.body,true) as PlanBody<FrozenDish>;
 const recipeReferences:RecipeReference[]=[];
 function manual(dish:FrozenDish,mealId:string,alternativeId:string|null):ManualDish{
  if(dish.source==='manual')return {source:'manual',items:structuredClone(dish.items)};
  // Resolve only the embedded immutable snapshot, never the current recipe.
  // Titles and recipe-specific notes do not fit the private dish contract;
  // surface them to the reviewer rather than silently dropping their meaning.
  recipeReferences.push({mealId,alternativeId,recipeId:dish.recipeId,revision:dish.revision,title:dish.snapshot.title,notes:dish.snapshot.notes});
  return {source:'manual',items:structuredClone(dish.snapshot.items)};
 }
 const body:PlanBody<ManualDish>={title:plan.title,notes:plan.notes,meals:plan.meals.map(m=>({
  id:m.id,label:m.label,time:m.time,primary:manual(m.primary,m.id,null),
  alternatives:m.alternatives.map(a=>({id:a.id,label:a.label,dish:manual(a.dish,m.id,a.id)}))
 }))};
 return {source:{documentId,revision:sourceRevision},body,recipeReferences};
}

/** Size as the database measures a plan (jsonb text), so a plan that can never be delivered is said beforehand. */
export const planDeliveryLimit=65536;
export function planDeliveryBytes(body:unknown):number{
 const text=(v:unknown):string=>Array.isArray(v)?'['+v.map(text).join(', ')+']':v&&typeof v==='object'?'{'+Object.entries(v).map(([k,x])=>JSON.stringify(k)+': '+text(x)).join(', ')+'}':JSON.stringify(v);
 return new TextEncoder().encode(text(body)).byteLength;
}
/** V2 candidate: retain complete frozen recipes in the private copy. The old
 * projection is retained for the historical 20/22-source rehearsals only. */
export function projectFrozenPlanForReview(value:unknown,expected:{documentId:string;revision:number}):Omit<ReviewedPlanProjection,'body'>&{body:PlanBody<FrozenDish>}{
 const reviewed=projectPublishedPlanForReview(value,expected);
 const source=object(value,['documentId','revision','kind','status','body']);
 const body=parseDocumentBody('plan',source.body,true) as PlanBody<FrozenDish>;
 if(new TextEncoder().encode(JSON.stringify(body)).byteLength>65536)throw new RangeError('Plan too large');
 return {...reviewed,body};
}
