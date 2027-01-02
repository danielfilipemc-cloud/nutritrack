import test from 'node:test';
import assert from 'node:assert/strict';
import {shoppingPlan,shoppingRows,initialShoppingChoices,shoppingRemaining,parsePantryStock,shoppingText,continenteHandoff,loadShoppingPlan} from '../lib/shopping-plan';
import type {StudentOverviewPort} from '../lib/authenticated-student-overview';
import {id} from './foundation-fixture';
import {personalCommand} from './nutrition-personal-fixture';
const scope={organizationId:id(10),clientId:id(100)},user=id(4),day='2026-12-10',a=id(700),b=id(701),alt=id(702);
const base=personalCommand().items[0];
const food=(label:string,amount:number,other=false)=>({...base,label,quantity:{amount,unit:'g'},composition:{...base.composition,nutrients:{...base.composition.nutrients,...(other?{protein:99}:{})}}});
const dish=(...items:ReturnType<typeof food>[])=>({source:'manual',items});
const raw={scope:{...scope,userId:user},revision:3,status:'available',recordedAt:day+'T12:00:00Z',sourceLabel:'Synthetic source',body:{title:'Private plan',notes:'Internal description',meals:[
 {id:a,label:'Almoço',time:null,primary:dish(food('Arroz cozido',125.125),food('Frango cru',100)),alternatives:[{id:alt,label:'Outra opção',dish:dish(food('Arroz cozido',50),food('Ovo',60))}]},
 {id:b,label:'Jantar',time:null,primary:dish(food('Arroz cozido',75.375),food('Arroz cru',40),food('Frango cru',80,true)),alternatives:[]}
]}};
const plan=shoppingPlan(raw,{...scope,userId:user});
test('Shopping preserves exact source identity, decimal grams and alternate frequencies, without summing unselected meals',()=>{
 assert.equal(plan.revision,3);assert.ok(!JSON.stringify(plan).includes('Internal description'));
 const choices=initialShoppingChoices(plan,3);choices[a+':primary']=2;choices[alt]=1;choices[b+':primary']=3;
 const rows=shoppingRows(plan,3,choices);
 assert.equal(rows.find(r=>r.label==='Arroz cozido')?.plannedMilliGrams,526375);
 assert.equal(rows.find(r=>r.label==='Arroz cru')?.plannedMilliGrams,120000);
 assert.equal(rows.find(r=>r.label==='Ovo')?.plannedMilliGrams,60000);
 assert.deepEqual(rows.filter(r=>r.label==='Frango cru').map(r=>r.plannedMilliGrams).sort((a,b)=>a-b),[200000,240000]);
 assert.ok(rows.filter(r=>r.label==='Frango cru').every(r=>r.ambiguousLabel));
 assert.throws(()=>shoppingRows(plan,3,{...choices,[alt]:2}));
 assert.throws(()=>shoppingRows(plan,3,{...choices,unknown:1}));
 assert.throws(()=>shoppingRows(plan,8,choices));
 assert.deepEqual(shoppingRows(plan,3,Object.fromEntries(Object.keys(choices).map(k=>[k,0]))),[]);
});
test('a frozen recipe is shopped by its ingredients, as a main dish and as an alternative',()=>{
 const recipe=(...items:ReturnType<typeof food>[])=>({source:'recipe',recipeId:id(710),revision:2,snapshot:{title:'Receita fictícia',notes:'Nota fictícia',items}});
 const frozen=structuredClone(raw) as any;frozen.body.meals[0].primary=recipe(food('Lentilhas',200),food('Cenoura',50));frozen.body.meals[0].alternatives[0].dish=recipe(food('Grão',80));
 const p=shoppingPlan(frozen,{...scope,userId:user}),choices=initialShoppingChoices(p,3);choices[a+':primary']=2;choices[alt]=1;const rows=shoppingRows(p,3,choices);
 assert.equal(rows.find(r=>r.label==='Lentilhas')?.plannedMilliGrams,400000);assert.equal(rows.find(r=>r.label==='Cenoura')?.plannedMilliGrams,100000);assert.equal(rows.find(r=>r.label==='Grão')?.plannedMilliGrams,80000);
 assert.ok(!JSON.stringify(p).includes('Nota fictícia'));
});
test('Shopping pantry stock is exact and never negative; export contains only chosen list and no account or nutritional composition',()=>{
 const rows=shoppingRows(plan,1,initialShoppingChoices(plan,1)),rice=rows.find(r=>r.label==='Arroz cozido')!;
 assert.equal(rice.plannedMilliGrams,200500);
 assert.equal(parsePantryStock('12,345'),12345);assert.equal(shoppingRemaining(rice,'0,125'),200375);assert.equal(shoppingRemaining(rice,'300'),0);
 for(const invalid of ['-1','1e2','1.1234','Infinity','1,2.3',' 4'])assert.throws(()=>parsePantryStock(invalid));
 const output=shoppingText(rows,{[rice.key]:{stock:'100,5',category:'pantry',checked:true}},1,3);
 assert.ok(output.includes('Despensa'));assert.ok(output.includes('[x] Arroz cozido — 100 g a adquirir'));
 assert.ok(!output.includes(user)&&!output.includes(scope.organizationId)&&!output.includes('Internal description')&&!output.includes('protein'));
});
test('Shopping rejects wrong recipient, withdrawn version and late revocation',async()=>{
 assert.throws(()=>shoppingPlan(raw,{...scope,userId:id(8)}));
 const withdrawn=shoppingPlan({...raw,status:'withdrawn',body:null},{...scope,userId:user});
 assert.deepEqual(withdrawn,{revision:3,status:'withdrawn',meals:[]});assert.throws(()=>shoppingRows(withdrawn,1,{}));
 let linked=true;
 const port:StudentOverviewPort={identity:async()=>user,links:async()=>linked?[{organization_id:scope.organizationId,client_id:scope.clientId,user_id:user,revoked_at:null}]:[],requirement:async()=>({mode:'recent',satisfied:true,sessionExpiresAt:null,reason:'none',maximumDays:null}),nutrition:async()=>{throw Error('No diary read');},assessment:async()=>{throw Error('No assessment read');}};
 assert.deepEqual(await loadShoppingPlan(port,scope,user,async()=>raw,new AbortController().signal),plan);
 await assert.rejects(loadShoppingPlan(port,scope,user,async()=>{linked=false;return raw;},new AbortController().signal));
});

test('Continente handoff contains only positive unchecked remaining quantities without account, plan metadata or composition',()=>{
 const rows=shoppingRows(plan,1,initialShoppingChoices(plan,1)),rice=rows.find(r=>r.label==='Arroz cozido')!,rawRice=rows.find(r=>r.label==='Arroz cru')!;
 const value=continenteHandoff(rows,{[rice.key]:{stock:'100,5',category:'pantry',checked:false},[rawRice.key]:{stock:'0',category:'pantry',checked:true}});
 const parsed=JSON.parse(value);
 assert.deepEqual(parsed.items.find((r:{label:string})=>r.label==='Arroz cozido'),{label:'Arroz cozido',grams:100,needsReview:false});
 assert.ok(!parsed.items.some((r:{label:string})=>r.label==='Arroz cru'));
 assert.equal(parsed.items.filter((r:{label:string;needsReview:boolean})=>r.label==='Frango cru'&&r.needsReview).length,2);
 for(const secret of [user,scope.organizationId,'Internal description','Synthetic source','Private plan','protein','revision'])assert.ok(!value.includes(secret));
 assert.throws(()=>continenteHandoff(rows,Object.fromEntries(rows.map(r=>[r.key,{stock:'0',category:'unclassified',checked:true}]))));
});
