import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {NutritionStaffOfferControls,NutritionStudentOfferControls} from '../components/NutritionPlanOfferControls';
import {planBody,recipeBody} from './native-document-fixture';
import {id} from './foundation-fixture';
import {projectFrozenPlanForReview} from '../lib/nutrition-plan-handoff';
import {combineGuards} from '../lib/connected-student-context';
import {checkPublicEnvironment} from '../scripts/infrastructure-preflight';
import type {DocumentVersion} from '../lib/nutrition-document-persistence';
import type {PersonalPlanState} from '../lib/nutrition-personal-plan';
import type {FrozenDish,PlanBody} from '../lib/nutrition-document-command';
const scope={organizationId:id(10),clientId:id(100),userId:id(4)};
const documentId=id(16002),offerId=id(16001),sourceHash='a'.repeat(64);
const original=planBody();
const source:PlanBody<FrozenDish>={...original,meals:[{...original.meals[0],primary:{source:'recipe',recipeId:id(16004),revision:2,snapshot:{...recipeBody(),notes:'Synthetic recipe instructions'}} ,alternatives:[]}]};
const publication:DocumentVersion={documentId,revision:2,kind:'plan',status:'published',body:source,reason:'Synthetic',recordedBy:id(2)};
const projected=projectFrozenPlanForReview({documentId,revision:2,kind:'plan',status:'published',body:source},{documentId,revision:2});
const pending={offerId,documentId,documentRevision:2,sourceHash,source,projected,personalBody:projected.body};
const accepted={offerId,documentId,documentRevision:2,sourceHash,source,projected,acceptedRevision:1,isCurrent:true,sourceAvailable:false,sourceState:'withdrawn' as const};
const current:PersonalPlanState={scope,revision:1,status:'available',recordedAt:'2026-01-01T00:00:00Z',sourceLabel:'Synthetic plan',body:projected.body};
const never=()=>{throw Error('Rendering must never trigger an operation');};
const common={busy:false,uncertainRequest:null,onCheckReceipt:never,onReload:never,message:''};
test('candidate staff view requires explicit recipient and does not render private acceptance state',()=>{
 const props={...common,ready:true,publication,recipient:{recipientId:scope.userId,clientName:'Synthetic pupil A',linkedAt:'2026-01-01T00:00:00Z'},offers:{offers:[],nextCursor:null},onOffer:never,onCancel:never,onMore:never};
 const html=renderToStaticMarkup(createElement(NutritionStaffOfferControls,props));
 assert.match(html,/Aluno associado/);
 assert.match(html,/Synthetic pupil A/);
 assert.ok(!html.includes(scope.userId));
 assert.match(html,/<button[^>]*disabled[^>]*>Disponibilizar versão<\/button>/);
 assert.match(html,/Confirmei o aluno associado/);
 assert.doesNotMatch(html,/checked=""/);
 const denied=renderToStaticMarkup(createElement(NutritionStaffOfferControls,{...props,ready:false}));
 assert.doesNotMatch(denied,/Synthetic pupil A|Synthetic recipe instructions/);
});
test('candidate student view shows frozen source and blocks replacement or withdrawal without confirmation',()=>{
 const props={...common,ready:true,pending,accepted,current,onDecision:never};
 const html=renderToStaticMarkup(createElement(NutritionStudentOfferControls,props));
 assert.match(html,/Synthetic recipe instructions/);
 assert.match(html,/<button[^>]*disabled[^>]*>Aceitar plano<\/button>/);
 assert.match(html,/<button[^>]*disabled[^>]*>Retirar a minha cópia<\/button>/);
 assert.match(html,/A cópia pessoal não foi apagada/);
 assert.match(html,/role="alert"/);
 assert.match(html,/profissional retirou a publicação original/);
 assert.match(html,/conserva as receitas congeladas, incluindo os títulos, instruções e porções/);
 const revised=renderToStaticMarkup(createElement(NutritionStudentOfferControls,{...props,current:{...current,revision:2}}));
 assert.doesNotMatch(revised,/Retirar a minha cópia/);
 const uncertain=renderToStaticMarkup(createElement(NutritionStudentOfferControls,{...props,uncertainRequest:id(16003)}));
 assert.match(uncertain,/Consultar recibo/);
 assert.match(uncertain,/<fieldset disabled/);
 const denied=renderToStaticMarkup(createElement(NutritionStudentOfferControls,{...props,ready:false}));
 assert.doesNotMatch(denied,/Synthetic recipe instructions|Aceitar plano|Retirar a minha cópia/);
});


test('first plan requires a confirmed empty state, not an unknown or unloaded plan',()=>{
 const empty:PersonalPlanState={scope,revision:0,status:'none',recordedAt:null,sourceLabel:null,body:null};
 const props={...common,ready:true,pending,accepted:null,current:empty,onDecision:never};
 const html=renderToStaticMarkup(createElement(NutritionStudentOfferControls,props));
 assert.match(html,/Aceitar cria o teu primeiro plano pessoal/);
 assert.doesNotMatch(html,/<fieldset disabled/);
 assert.match(html,/<button[^>]*disabled[^>]*>Aceitar plano<\/button>/);
 const unknown=renderToStaticMarkup(createElement(NutritionStudentOfferControls,{...props,current:null}));
 assert.match(unknown,/<fieldset disabled/);
});
test('an unsaved plan draft blocks both decisions and explains why',()=>{
 const html=renderToStaticMarkup(createElement(NutritionStudentOfferControls,{...common,ready:true,pending,accepted,current,draftOpen:true,onDecision:never}));
 assert.match(html,/Guarda ou descarta esse rascunho antes de aceitar ou retirar/);assert.equal((html.match(/<fieldset disabled/g)||[]).length,2);
});
test('a plan above the delivery limit is said before any request and cannot be offered',()=>{
 const meal=planBody().meals[0],large=(notes:string,n:number)=>({...planBody(),meals:Array.from({length:12},(_,i)=>({...meal,id:id(8100+i),alternatives:Array.from({length:n},(_,j)=>({id:id(8200+i*20+j),label:'Alternativa',dish:{source:'recipe' as const,recipeId:id(8700),revision:1,snapshot:{title:'Receita',notes,items:recipeBody().items}}}))}))});
 const html=(body:unknown)=>renderToStaticMarkup(createElement(NutritionStaffOfferControls,{...common,ready:true,publication:{documentId:id(8001),kind:'plan',revision:2,status:'published',body,reason:'Fictício',recordedBy:id(2)} as never,recipient:{recipientId:id(4),linkedAt:'2026-01-01T00:00:00Z',clientName:'Aluno Fictício'},offers:{offers:[],nextCursor:null},onOffer:never,onCancel:never,onMore:never}));
 assert.match(html(large('curta',1)),/Disponibilizar versão/);const refused=html(large('n'.repeat(1900),4));assert.match(refused,/demasiado grande para ser entregue/);assert.doesNotMatch(refused,/Disponibilizar versão/);
});
test('an uncertain cancellation asks for the delivery state, never promises a receipt',()=>{
 const props={...common,ready:true,publication:null,recipient:null,offers:{offers:[],nextCursor:null},onOffer:never,onCancel:never,onMore:never,uncertainRequest:offerId,uncertainCancel:true,onAbandon:never};
 const html=renderToStaticMarkup(createElement(NutritionStaffOfferControls,props));
 assert.match(html,/Verificar estado da entrega/);assert.doesNotMatch(html,/Consultar recibo/);assert.match(html,/Permitir saída sem repetir/);
 assert.match(renderToStaticMarkup(createElement(NutritionStaffOfferControls,{...props,abandoned:true})),/continua por confirmar nesta vista/);
});
test('guards of sections shown together never erase each other; pilot builds refuse the delivery flag',()=>{
 const clean={dirty:false,pending:false};
 assert.deepEqual(combineGuards({dirty:true,pending:false},clean),{dirty:true,pending:false});assert.deepEqual(combineGuards(clean,{dirty:true,pending:true}),{dirty:true,pending:true});assert.deepEqual(combineGuards(clean,clean),clean);
 const refused=(value?:string)=>checkPublicEnvironment({AURA_RELEASE_PROFILE:'pilot',NEXT_PUBLIC_AURA_PLAN_OFFERS:value}).some(x=>x.code==='PLAN_OFFERS_NOT_APPROVED_FOR_PILOT');
 assert.ok(refused('1'));assert.ok(refused('true'));assert.ok(!refused('0'));assert.ok(!refused());
});
test('delivery cannot be switched on without the student pages that show it, nor without a local profile',()=>{
 const all={AURA_RELEASE_PROFILE:'local',NEXT_PUBLIC_AURA_PLAN_OFFERS:'1',...Object.fromEntries(['CONNECTED_STUDENT','AUTHENTICATED_OVERVIEW','PERSONAL_NUTRITION','PRIVATE_DAILY_SESSION','TODAY','PERSONAL_PLAN'].map(n=>['NEXT_PUBLIC_AURA_'+n,'1']))} as Record<string,string>;
 const codes=(env:Record<string,string|undefined>)=>checkPublicEnvironment(env).map(x=>x.code).filter(c=>c.startsWith('PLAN_OFFERS'));
 assert.deepEqual(codes(all),[]);for(const n of Object.keys(all).slice(2)){assert.deepEqual(codes({...all,[n]:'0'}),['PLAN_OFFERS_STUDENT_SIDE_INCOMPLETE'],n);assert.deepEqual(codes({...all,[n]:'0',NEXT_PUBLIC_AURA_PLAN_OFFERS:'0'}),[]);}
 assert.deepEqual(codes({...all,AURA_RELEASE_PROFILE:undefined}),['PLAN_OFFERS_LOCAL_PROFILE_REQUIRED']);
});
