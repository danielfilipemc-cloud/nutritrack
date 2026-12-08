// Real engine outputs from synthetic nutrient values, not real patient data.
import {readFileSync} from 'node:fs';
import {syntheticFood,syntheticInput,id} from './versioned-snapshots.fixture.mjs';
import {freezeRecipe,freezePlan,freezePlanConsumption,verifyPlanConsumption} from './versioned-snapshots.mjs';
if(process.argv[2]==='verify'){
 const f=JSON.parse(readFileSync(0,'utf8'));
 const v=verifyPlanConsumption(f.entry,f.plan,[{snapshot:f.recipe}], [f.food]);
 console.log(JSON.stringify({protein:v.estimate.nutrients[1003].value,weight:v.estimate.edibleG})); 
}else{
 const food=syntheticFood(),recipe=freezeRecipe(syntheticInput(food),[food]);
 const reference={recipeId:id(9000),revision:1,snapshotSha:recipe.sha256};
 const plan=freezePlan({organizationId:id(10),clientId:id(100),planId:id(9100),revision:1,parentSha:null,title:'Plano sintético',meals:[{id:id(9200),label:'Almoço',primary:{id:id(9201),label:'Principal',recipe:reference},alternatives:[{id:id(9202),label:'Alternativa',recipe:reference}]}]},[{snapshot:recipe}],[food]);
 const entry=freezePlanConsumption({organizationId:id(10),clientId:id(100),userId:id(4),entryId:id(9400),revision:1,parentSha:null,planSha:plan.sha256,mealId:id(9200),optionId:id(9202),consumedOn:'2026-12-08',mealKind:'lunch',quantity:{kind:'declared-fraction',fraction:.8}},plan,[{snapshot:recipe}],[food]);
 console.log(JSON.stringify({food,recipe,plan,entry}));
}
