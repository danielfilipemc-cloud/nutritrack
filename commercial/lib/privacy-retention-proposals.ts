import {nutritionRequest} from './nutrition-request';
import {validReference} from './privacy-cases';
import type {StudentModuleRpcClient} from './student-module-transports';
export const categories={identity:'Conta e vínculos',nutrition:'Nutrição',training:'Treino',recovery:'Recuperação',assessments:'Avaliações e objetivos',communications:'Mensagens e check-ins',photos:'Fotografias',commercial:'Registos comerciais e financeiros','privacy-audit':'Privacidade e auditoria'} as const;
export const anchors={'record-created':'Criação do registo','end-of-service':'Fim do acompanhamento','request-closed':'Encerramento do pedido','last-update':'Última alteração'} as const;
export type Category=keyof typeof categories;
export type Anchor=keyof typeof anchors;
export type ProposalBody={mode:'time-limited';days:number;anchor:Anchor;reference:string}|{mode:'manual-review';days:null;anchor:null;reference:string};
export type RetentionProposal=ProposalBody&{category:Category;revision:number;recordedAt:string};
export type RetentionProposals={organizationId:string;effective:false;items:RetentionProposal[]};
export type RetentionCommand={category:Category;requestId:string;expected:number;body:ProposalBody};
const exact=(x:unknown,k:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const count=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const key=<T extends object>(x:unknown,o:T):x is keyof T=>typeof x==='string'&&Object.hasOwn(o,x);
const stamp=(x:unknown):x is string=>typeof x==='string'&&x.length<=40&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(x)&&Number.isFinite(Date.parse(x));
const fail=():never=>{throw Error('Propostas de conservação indisponíveis.');};
export function validProposalBody(x:unknown):x is ProposalBody{
 return exact(x,['mode','days','anchor','reference'])&&validReference(x.reference)&&((x.mode==='time-limited'&&count(x.days,1,36500)&&key(x.anchor,anchors))||(x.mode==='manual-review'&&x.days===null&&x.anchor===null));
}
export function parseRetentionProposals(raw:unknown,org:string):RetentionProposals{
 if(!uuid(org)||!exact(raw,['organizationId','effective','items'])||raw.organizationId!==org||raw.effective!==false||!Array.isArray(raw.items)||raw.items.length>Object.keys(categories).length)return fail();
 let prev='';const items:RetentionProposal[]=raw.items.map(x=>{
  if(!exact(x,['category','revision','mode','days','anchor','reference','recordedAt'])||!key(x.category,categories)||x.category<=prev||!count(x.revision,1,200)||!stamp(x.recordedAt)||!validProposalBody({mode:x.mode,days:x.days,anchor:x.anchor,reference:x.reference}))return fail();
  prev=x.category;return x as RetentionProposal;
 });return {organizationId:org,effective:false,items};
}
export function createRetentionPort(client:StudentModuleRpcClient,user:string,org:string){
 if(!uuid(user)||!uuid(org))return fail();
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal){const r=await nutritionRequest(signal,s=>client.rpc(name,{u:user,o:org,...args}).abortSignal(s));if(signal.aborted||r.error)return fail();return r.data;}
 return {
 async read(signal:AbortSignal){return parseRetentionProposals(await call('aura_privacy_retention_proposals_read_v1',{},signal),org);},
 async save(c:RetentionCommand,signal:AbortSignal){
  if(!key(c.category,categories)||!uuid(c.requestId)||!count(c.expected,0,199)||!validProposalBody(c.body))return fail();
  const r=await call('aura_privacy_retention_proposal_save_v1',{cat:c.category,rid:c.requestId,expected:c.expected,b:c.body},signal);
  if(!exact(r,['category','requestId','revision','replayed'])||r.category!==c.category||r.requestId!==c.requestId||r.revision!==c.expected+1||typeof r.replayed!=='boolean')return fail();return r;
 }
 };
}
