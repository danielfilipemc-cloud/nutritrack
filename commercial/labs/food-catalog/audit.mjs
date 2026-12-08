import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {importFoundation} from './catalog.mjs';
import {localizeCandidates,REVIEWED_SOURCE_SHA} from './catalog-pt.mjs';
const [input,output]=process.argv.slice(2);
if(!input||!output)throw Error('Usage: node audit.mjs source.json review.json');
const bytes=await readFile(input),hash=createHash('sha256').update(bytes).digest('hex');
if(hash!==REVIEWED_SOURCE_SHA)throw Error('Source changed: require new review before import');
const raw=JSON.parse(bytes.toString('utf8')),catalog=importFoundation(raw,hash),localized=localizeCandidates(catalog);
const counts=xs=>Object.fromEntries([...new Set(xs)].sort().map(x=>[x,xs.filter(v=>v===x).length]));
const originalUnits={};
for(const food of raw.FoundationFoods)for(const r of Array.isArray(food?.foodNutrients)?food.foodNutrients:[]){const n=r?.nutrient;if([1106,1114,1177,1178].includes(n?.id)){const k=n.id+':'+JSON.stringify(n.unitName);originalUnits[k]=(originalUnits[k]??0)+1;}}
const rejected=catalog.quarantine.map(q=>{
 const f=q.fdcId===null?null:raw.FoundationFoods.find(x=>x?.fdcId===q.fdcId);
 return {...q,description:f?.description??null,dataType:f?.dataType??null,carbs:(Array.isArray(f?.foodNutrients)?f.foodNutrients:[]).filter(n=>n?.nutrient?.id===1005).map(n=>({amount:n.amount??null,unit:n.nutrient?.unitName??null}))};
});
const coverage=Object.fromEntries(Object.keys(catalog.foods[0].nutrients).map(k=>[k,counts(catalog.foods.map(f=>f.nutrients[k].state))]));
const summary={input:catalog.inputCount,accepted:catalog.acceptedCount,quarantined:catalog.quarantinedCount,quarantineReasons:counts(rejected.map(q=>q.reason)),originalUnits,coverage,foodsWithPortions:catalog.foods.filter(f=>f.portions.length).length,flagged:catalog.foods.filter(f=>f.reviewFlags.length).length,ptCandidates:localized.candidates.length,ptOmitted:localized.omitted};
console.log(JSON.stringify(summary,null,2));
console.log('Remaining rejection sample:',JSON.stringify(rejected.slice(0,50),null,2));
await writeFile(output,JSON.stringify({status:'review-only',summary,catalog,localized,rejected})+'\n',{flag:'wx'});
