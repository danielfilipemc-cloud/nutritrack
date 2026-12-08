/** Read-only synthetic audit of the existing V1 arithmetic and input boundary.
 * Run from commercial: npx --no-install tsx scripts/pilot-science-probe.ts
 * Non-zero means an open finding, not a failing deployed service.
 * This is not a clinical validator or a replacement for the real SQL/Auth tests.
 */
import {parseCompositionV1,nutritionTotals,type CompositionV1} from '../lib/nutrition-contract';
import {foodItems,validateManualComposition,type FoodDraft} from '../lib/nutrition-editor';
import {targetBalance,parseManualTargets} from '../lib/nutrition-planning';

const c:CompositionV1={contractVersion:1,basis:{amount:100,unit:'g'},nutrients:{calories:120,protein:10,carbs:20,fat:0}};
const findings:{id:string;status:'OPEN'|'EXPECTED';observation:string}[]=[];
const add=(id:string,status:'OPEN'|'EXPECTED',observation:string)=>findings.push({id,status,observation});

try{
 const x=validateManualComposition({...c,nutrients:{calories:1000,protein:80,carbs:80,fat:80}});
 const sum=(x.nutrients.protein??0)+(x.nutrients.carbs??0)+(x.nutrients.fat??0);
 add('N01',sum>100?'OPEN':'EXPECTED',`Accepted sum ${sum} g per 100 g`);
}catch{add('N01','EXPECTED','Clearly impossible composition rejected by parser');}

const draft:FoodDraft={key:'synthetic',label:'Synthetic audit',grams:'100',calories:'',protein:'   ',carbs:'',fat:'0'};
try{
 const item=foodItems([draft])[0];
 add('N02',item.composition.nutrients.protein===null?'EXPECTED':'OPEN',`Whitespace protein became ${String(item.composition.nutrients.protein)}`);
}catch{add('N02','EXPECTED','Whitespace-only nutrient rejected rather than silently converted');}

const historical=parseCompositionV1({...c,nutrients:{calories:1000,protein:80,carbs:80,fat:80}});
if(historical.nutrients.protein!==80)throw Error('Historical V1 parsing unexpectedly changed');
const portion={composition:c,quantity:{amount:250,unit:'g' as const}};
const totals=nutritionTotals([portion]);
if(totals.nutrients.calories!==300||totals.nutrients.protein!==25||totals.nutrients.fat!==0)throw Error('Portion arithmetic regression');
const unknown=nutritionTotals([{...portion,composition:{...c,nutrients:{...c.nutrients,protein:null}}}]);
if(unknown.nutrients.protein!==null||unknown.nutrients.fat!==0)throw Error('Unknown/zero regression');
add('N03a','EXPECTED','Portion arithmetic and unknown versus known zero preserved');
const targets=parseManualTargets({contractVersion:1,source:'manual',nutrients:{calories:2000,protein:100,carbs:200,fat:70}});
const balance=targetBalance([portion],targets,true);
if(balance.calories!==1700||targetBalance([portion],targets,false).calories!==null)throw Error('Snapshot completeness regression');
add('N03b','EXPECTED','Difference is against recorded entries only; actual daily consumption is not an input. UI interpretation still requires review.');
console.table(findings);
if(findings.some(f=>f.status==='OPEN'))process.exitCode=1;
