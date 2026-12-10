import {nutritionRequest} from './nutrition-request';
import {validDate} from './validation';
import {parseBusinessPage,type BusinessPage,type Period} from './business-management';
import type {StudentModuleRpcClient} from './student-module-transports';
export const stages={new:'Novo',contacted:'Contactado',proposal:'Proposta',won:'Ganho',lost:'Perdido'} as const;
export const sources={referral:'Recomendação',website:'Website',social:'Redes sociais','walk-in':'Presencial',other:'Outro'} as const;
export const channels={email:'Email',phone:'Telefone','in-person':'Presencial',other:'Outro'} as const;
export const losses={price:'Preço',timing:'Momento',fit:'Serviço não adequado','no-response':'Sem resposta',withdrawn:'Desistência',other:'Outro'} as const;
export const operations={create:'Criado',edit:'Contacto atualizado',contact:'Contacto registado',proposal:'Proposta registada',schedule:'Seguimento atualizado',stop:'Contacto suspenso',win:'Conversão confirmada',lose:'Oportunidade encerrada',erase:'Dados de contacto retirados'} as const;
export type Stage=keyof typeof stages;export type Channel=keyof typeof channels;export type Source=keyof typeof sources;export type Loss=keyof typeof losses;export type Operation=keyof typeof operations;export type Filter='all'|'due'|Stage;
export type Proposal={serviceId:string;name:string;serviceRevision:number;priceCents:number;months:Period};
export type Lead={id:string;name:string;stage:Stage;source:Source;followupOn:string|null;stopped:boolean;revision:number;erased:false;createdAt:string;closedAt:string|null;proposal:Proposal|null;lossReason:Loss|null;agreementId:string|null;contact:{channel:Channel;value:string|null}|null};
export type CrmPage={business:BusinessPage;items:Lead[];nextCursor:string|null;selected:Lead|null;events:{seq:number;operation:Operation;recordedAt:string}[];summary:Record<Stage|'due',number>};
export type CrmCommand={id:string;requestId:string;expected:number;op:Operation;body:unknown};
const exact=(x:unknown,k:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const count=(x:unknown,min=0,max=Number.MAX_SAFE_INTEGER):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const day=(x:unknown):x is string=>typeof x==='string'&&validDate(x)&&x>='2000-01-01'&&x<='2100-12-31';
const stamp=(x:unknown):x is string=>typeof x==='string'&&x.length<=40&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(x)&&Number.isFinite(Date.parse(x));
const key=<T extends object>(x:unknown,o:T):x is keyof T=>typeof x==='string'&&Object.hasOwn(o,x);
const label=(x:unknown,max=100):x is string=>typeof x==='string'&&x.length>=2&&x.length<=max&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
const fail=():never=>{throw Error('CRM indisponível.');};
export function validContact(channel:unknown,value:unknown){return channel==='email'?typeof value==='string'&&value.length<=160&&/^[^\s@]+@[^\s@]+[.][^\s@]+$/.test(value):channel==='phone'?typeof value==='string'&&value.length>=5&&value.length<=32&&/^[+0-9 ()-]+$/.test(value)&&value.replace(/[^0-9]/g,'').length>=5:(channel==='in-person'||channel==='other')&&value===null;}
function parseLead(x:unknown,detail:boolean):Lead{
 if(!exact(x,['id','name','stage','source','followupOn','stopped','revision','erased','createdAt','closedAt','proposal','lossReason','agreementId','contact'])||!uuid(x.id)||!label(x.name)||!key(x.stage,stages)||!key(x.source,sources)||x.followupOn!==null&&!day(x.followupOn)||typeof x.stopped!=='boolean'||!count(x.revision,1,201)||x.erased!==false||!stamp(x.createdAt))return fail();
 const closed=x.stage==='won'||x.stage==='lost';
 if(closed?!stamp(x.closedAt)||Date.parse(x.closedAt)<Date.parse(x.createdAt):x.closedAt!==null)return fail();
 if((closed||x.stopped)&&x.followupOn!==null||(x.stage==='won'?!uuid(x.agreementId):x.agreementId!==null)||(x.stage==='lost'?!key(x.lossReason,losses):x.lossReason!==null))return fail();
 if(x.proposal!==null){const p=x.proposal;if(!exact(p,['serviceId','name','serviceRevision','priceCents','months'])||!uuid(p.serviceId)||!label(p.name)||!count(p.serviceRevision,1,1000000)||!count(p.priceCents,0,9999999)||typeof p.months!=='number'||![1,3,6,12].includes(p.months)||x.stage==='new'||x.stage==='contacted')return fail();}
 else if(x.stage==='proposal'||x.stage==='won')return fail();
 if(detail){if(!exact(x.contact,['channel','value'])||!key(x.contact.channel,channels)||!validContact(x.contact.channel,x.contact.value))return fail();}
 else if(x.contact!==null)return fail();
 return x as Lead;
}
export function parseCrmPage(raw:unknown,org:string,after:string|null,selected:string|null,client:string|null,afterClient:string|null):CrmPage{
 if(!exact(raw,['business','items','nextCursor','selected','events','summary'])||!Array.isArray(raw.items)||raw.items.length>25||!Array.isArray(raw.events)||raw.events.length>201)return fail();
 const business=parseBusinessPage(raw.business,org,client,afterClient);let previous=after??'';
 const items=raw.items.map(x=>{const v=parseLead(x,false);if(v.id<=previous)return fail();previous=v.id;return v;});
 if(raw.nextCursor!==null&&(!uuid(raw.nextCursor)||items.length!==25||raw.nextCursor!==items.at(-1)?.id))return fail();
 const detail=raw.selected===null?null:parseLead(raw.selected,true);
 if((detail?.id??null)!==selected||raw.events.length!==(detail?.revision??0))return fail();
 const events=raw.events.map((x,i)=>{if(!exact(x,['seq','operation','recordedAt'])||x.seq!==i+1||!key(x.operation,operations)||!stamp(x.recordedAt)||i===0&&x.operation!=='create'||i>0&&x.operation==='create'||x.operation==='erase')return fail();return x as CrmPage['events'][number];});
 const summary=raw.summary;if(!exact(summary,['new','contacted','proposal','won','lost','due'])||Object.values(summary).some(x=>!count(x))||Number(summary.due)>Number(summary.new)+Number(summary.contacted)+Number(summary.proposal))return fail();
 return {business,items,nextCursor:raw.nextCursor,selected:detail,events,summary:summary as CrmPage['summary']};
}
export function matchesProposal(p:Proposal,a:BusinessPage['agreements'][number]){return !a.cancelled&&a.serviceId===p.serviceId&&a.serviceName===p.name&&a.priceCents===p.priceCents&&a.months===p.months;}
export function createCrmPort(client:StudentModuleRpcClient,org:string,userId:string){
 if(!uuid(org)||!uuid(userId))return fail();
 async function call(name:string,args:Record<string,unknown>,signal:AbortSignal){const r=await nutritionRequest(signal,s=>client.rpc(name,{o:org,u:userId,...args}).abortSignal(s));if(signal.aborted||r.error)return fail();return r.data;}
 return {
 async read(search:string,filter:Filter,after:string|null,selected:string|null,clientSearch:string,clientId:string|null,afterClient:string|null,signal:AbortSignal){
 if(search.length>100||clientSearch.length>160||/[\x00-\x1f\x7f]/.test(search+clientSearch)||filter!=='all'&&filter!=='due'&&!key(filter,stages)||[after,selected,clientId,afterClient].some(x=>x!==null&&!uuid(x)))return fail();
 return parseCrmPage(await call('aura_crm_read_v1',{search_text:search,stage_filter:filter,after_id:after,selected,client_search:clientSearch,client:clientId,after_client:afterClient},signal),org,after,selected,clientId,afterClient);
 },
 async action(c:CrmCommand,signal:AbortSignal){
 if(!uuid(c.id)||!uuid(c.requestId)||!count(c.expected,0,200)||!key(c.op,operations)||(c.op==='create'?c.expected!==0:c.expected===0))return fail();
 const b=c.body;
 if(c.op==='create'||c.op==='edit'){if(!exact(b,['name','channel','contact','source'])||!label(b.name)||!key(b.channel,channels)||!validContact(b.channel,b.contact)||!key(b.source,sources))return fail();}
 else if(c.op==='proposal'){if(!exact(b,['serviceId','serviceRevision'])||!uuid(b.serviceId)||!count(b.serviceRevision,1,999999))return fail();}
 else if(c.op==='schedule'){if(!exact(b,['day'])||b.day!==null&&!day(b.day))return fail();}
 else if(c.op==='win'){if(!exact(b,['agreementId'])||!uuid(b.agreementId))return fail();}
 else if(c.op==='lose'){if(!exact(b,['reason'])||!key(b.reason,losses))return fail();}
 else if(!exact(b,[]))return fail();
 const r=await call('aura_crm_action_v1',{lid:c.id,rid:c.requestId,op:c.op,expected:c.expected,b:c.body},signal);
 if(!exact(r,['id','requestId','revision','replayed'])||r.id!==c.id||r.requestId!==c.requestId||r.revision!==c.expected+1||typeof r.replayed!=='boolean')return fail();return r;
 }
 };
}
