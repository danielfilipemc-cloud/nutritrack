import {nutritionRequest} from './nutrition-request';
import type {StudentModuleRpcClient} from './student-module-transports';
export const ownCategories={links:'Vínculos conservados',personalMeals:'Refeições pessoais',recoveryValues:'Recuperação — valores atuais',recoveryTombstones:'Recuperação — marcas de remoção',trainingPublications:'Publicações de treino destinadas à conta',trainingExecutions:'Sessões de treino registadas',trainingReviews:'Revisões de sessões',threads:'Conversas',messagesSent:'Mensagens enviadas',messagesReceived:'Mensagens recebidas',checkins:'Check-ins',photos:'Fotografias conservadas',photoTombstones:'Fotografias — marcas de remoção',photoShareAssociations:'Associações de partilha de fotografias',resultShareEvents:'Eventos de partilha de resultados',legacyConsentEvents:'Declarações de consentimento anteriores',legacyPrivacyRequests:'Pedidos anteriores de privacidade',assistedCases:'Pedidos assistidos'} as const;
export const linkedCategories={profiles:'Perfis de cliente',assessments:'Avaliações',assessmentVersions:'Versões complementares de avaliações',objectives:'Objetivos',agreements:'Adesões comerciais',financeObligations:'Valores a receber',financeEntries:'Movimentos financeiros',convertedCrmLeads:'Oportunidades convertidas'} as const;
export type ErasurePreview={format:'aura.erasure-preview.v1';organizationId:string;caseId:string;caseRevision:number;generatedAt:string;complete:false;executionAllowed:false;own:Record<keyof typeof ownCategories,number>;linkedCandidates:Record<keyof typeof linkedCategories,number>;staffMembership:boolean;legacyRetentionConfigured:boolean};
export type ConsentEvent={id:string;organizationId:string;purpose:'progress_photos'|'optional_notifications';documentVersion:string;accepted:boolean;recordedAt:string};
export type ConsentHistory={userId:string;historicalOnly:true;items:ConsentEvent[];nextCursor:string|null};
const exact=(x:unknown,k:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const count=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const stamp=(x:unknown):x is string=>typeof x==='string'&&x.length<=40&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(x)&&Number.isFinite(Date.parse(x));
const fail=():never=>{throw Error('Inventário de privacidade indisponível.');};
function counts(x:unknown,k:string[]):x is Record<string,number>{return exact(x,k)&&Object.values(x).every(count);}
export function parseErasurePreview(raw:unknown,org:string,cid:string,revision:number):ErasurePreview{
 if(!uuid(org)||!uuid(cid)||!count(revision)||revision<1||revision>201||!exact(raw,['format','organizationId','caseId','caseRevision','generatedAt','complete','executionAllowed','own','linkedCandidates','staffMembership','legacyRetentionConfigured'])||raw.format!=='aura.erasure-preview.v1'||raw.organizationId!==org||raw.caseId!==cid||raw.caseRevision!==revision||!stamp(raw.generatedAt)||raw.complete!==false||raw.executionAllowed!==false||typeof raw.staffMembership!=='boolean'||typeof raw.legacyRetentionConfigured!=='boolean'||!counts(raw.own,Object.keys(ownCategories))||!counts(raw.linkedCandidates,Object.keys(linkedCategories)))return fail();
 if(raw.own.photoShareAssociations>raw.own.photos||raw.own.trainingReviews>raw.own.trainingExecutions||raw.own.links>1||raw.linkedCandidates.profiles>raw.own.links||raw.linkedCandidates.financeObligations>raw.linkedCandidates.agreements||raw.linkedCandidates.convertedCrmLeads>raw.linkedCandidates.agreements||raw.own.assistedCases<1)return fail();
 return raw as ErasurePreview;
}
export function parseConsentHistory(raw:unknown,user:string,after:string|null):ConsentHistory{
 if(!uuid(user)||after!==null&&!uuid(after)||!exact(raw,['userId','historicalOnly','items','nextCursor'])||raw.userId!==user||raw.historicalOnly!==true||!Array.isArray(raw.items)||raw.items.length>25)return fail();
 let prev=after??'';const items:ConsentEvent[]=raw.items.map(x=>{
  if(!exact(x,['id','organizationId','purpose','documentVersion','accepted','recordedAt'])||!uuid(x.id)||x.id<=prev||!uuid(x.organizationId)||x.purpose!=='progress_photos'&&x.purpose!=='optional_notifications'||typeof x.documentVersion!=='string'||!x.documentVersion.trim()||x.documentVersion.length>80||typeof x.accepted!=='boolean'||!stamp(x.recordedAt))return fail();prev=x.id;return x as ConsentEvent;
 });
 if(raw.nextCursor!==null&&(!uuid(raw.nextCursor)||items.length!==25||raw.nextCursor!==items.at(-1)?.id))return fail();
 return {userId:user,historicalOnly:true,items,nextCursor:raw.nextCursor};
}
export function createDataLifecyclePort(client:StudentModuleRpcClient,user:string){
 if(!uuid(user))return fail();
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal){const r=await nutritionRequest(signal,s=>client.rpc(name,{u:user,...args}).abortSignal(s));if(signal.aborted||r.error)return fail();return r.data;}
 return {
 async preview(org:string,cid:string,revision:number,signal:AbortSignal){if(!uuid(org)||!uuid(cid)||!count(revision)||revision<1||revision>201)return fail();return parseErasurePreview(await call('aura_privacy_erasure_preview_v1',{o:org,cid,expected:revision},signal),org,cid,revision);},
 async consents(after:string|null,signal:AbortSignal){if(after!==null&&!uuid(after))return fail();return parseConsentHistory(await call('aura_privacy_consent_history_v1',{after_id:after},signal),user,after);}
 };
}
