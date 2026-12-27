import {NutritionPersistenceError,type NutritionRpcClient} from './nutrition-persistence';
import {nutritionRequest} from './nutrition-request';
import {waterId as uuid,waterObject as object} from './nutrition-water-command';
import type {PersonalPlanScope} from './nutrition-personal-plan';
/** Whether the professional withdrew the publication behind the plan the student is using.
 * Same access rule as reading that plan, so the warning is available wherever the plan is. */
export async function readPlanSourceWithdrawn(client:NutritionRpcClient,scope:PersonalPlanScope,signal:AbortSignal):Promise<boolean>{
 const org=uuid(scope.organizationId),pupil=uuid(scope.clientId),user=uuid(scope.userId);let r;
 try{r=await nutritionRequest(signal,s=>client.rpc('aura_student_plan_source_alert_v1',{p_org:org,p_client:pupil}).abortSignal(s));}
 catch{throw new NutritionPersistenceError(signal.aborted?'stale':'unavailable');}
 if(signal.aborted)throw new NutritionPersistenceError('stale');
 if(r.error)throw new NutritionPersistenceError(['42501','PT403'].includes(r.error.code||'')?'denied':'unavailable');
 try{
  const v=object(r.data,['scope','sourceWithdrawn']),s=object(v.scope,['organizationId','clientId','userId']);
  if(uuid(s.organizationId)!==org||uuid(s.clientId)!==pupil||uuid(s.userId)!==user||typeof v.sourceWithdrawn!=='boolean')throw new TypeError('Invalid alert');
  return v.sourceWithdrawn;
 }catch{throw new NutritionPersistenceError('invalid-response');}
}
