import {db} from './supabase';
import {nutritionRequest} from './nutrition-request';
import type {StudentOverviewPort,StudentScope} from './authenticated-student-overview';

const parameters=(scope:StudentScope)=>({p_org:scope.organizationId,p_client:scope.clientId});
/** Existing shared publishable-key client only. Fixed own-account RPC names.
 * No service role, synthetic identity, direct assessment query or staff fallback. */
export function createAuthenticatedStudentOverviewPort():StudentOverviewPort{
 const client=db;if(!client)throw Error('Serviço indisponível.');
 return {
  async identity(signal){
   const r=await nutritionRequest(signal,()=>client.auth.getUser());
   if(r.error)throw Error('Sessão indisponível.');return r.data.user?.id??null;
  },
  async links(userId,signal){
   const r=await nutritionRequest(signal,s=>client.from('client_users').select('organization_id,client_id,user_id,revoked_at').eq('user_id',userId).is('revoked_at',null).order('organization_id').order('client_id').limit(101).abortSignal(s));
   if(r.error)throw Error('Acompanhamento indisponível.');return r.data;
  },
  async requirement(scope,signal){
   const r=await nutritionRequest(signal,s=>client.rpc('aura_student_session_requirement',parameters(scope)).abortSignal(s));
   if(r.error)throw Error('Sessão indisponível.');return r.data;
  },
  async nutrition(scope,day,signal){
   const r=await nutritionRequest(signal,s=>client.rpc('aura_student_nutrition_diary',{...parameters(scope),p_date:day,p_after:null}).abortSignal(s));
   if(r.error)throw Error('Nutrição indisponível.');return r.data;
  },
  async assessment(scope,signal){
   const r=await nutritionRequest(signal,s=>client.rpc('aura_student_assessments',{...parameters(scope),p_offset:0}).abortSignal(s));
   if(r.error)throw Error('Avaliações indisponíveis.');return r.data;
  }
 };
}
