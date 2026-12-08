// Actual calculation engine, synthetic foods only. No DB credentials or API.
import {syntheticFood,syntheticInput,id} from './versioned-snapshots.fixture.mjs';
import {freezeRecipe,freezePlan,freezePlanConsumption} from './versioned-snapshots.mjs';
const food=syntheticFood(),recipe=freezeRecipe(syntheticInput(food),[food]);
const recipes=[{snapshot:recipe}],foods=[food];
const ref={recipeId:id(9000),revision:1,snapshotSha:recipe.sha256};
const planInput={organizationId:id(10),clientId:id(100),planId:id(9100),revision:1,parentSha:null,title:'Plano sintético',meals:[{id:id(9200),label:'Almoço',primary:{id:id(9201),label:'Principal',recipe:ref},alternatives:[{id:id(9202),label:'Alternativa',recipe:ref}]}]};
const plan=freezePlan(planInput,recipes,foods);
const plan2=freezePlan({...planInput,revision:2,parentSha:plan.sha256,title:'Plano revisto'},recipes,foods,plan);
const rival=freezePlan({...planInput,revision:2,parentSha:plan.sha256,title:'Versão concorrente'},recipes,foods,plan);
const entryInput={organizationId:id(10),clientId:id(100),userId:id(4),entryId:id(9400),revision:1,parentSha:null,planSha:plan.sha256,mealId:id(9200),optionId:id(9202),consumedOn:'2026-12-08',mealKind:'lunch',quantity:{kind:'declared-fraction',fraction:.8}};
const entry=freezePlanConsumption(entryInput,plan,recipes,foods);
const entry2=freezePlanConsumption({...entryInput,revision:2,parentSha:entry.sha256,quantity:{kind:'declared-fraction',fraction:.5}},plan,recipes,foods,{entryParent:entry});
console.log(JSON.stringify({food,recipe,plan,plan2,rival,entry,entry2}));
