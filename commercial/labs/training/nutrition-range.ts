import {addDays} from '../../lib/care';
import {evolutionRange,type EvolutionPeriod} from '../../lib/personal-evolution';
/** Local-only rehearsal adapter; all days must succeed before publishing.
 * Reuses the exact parameterized daily RPC that passed the personal diary tests.
 * No cloud batching contract, privileged fallback or snapshot guarantee. */
export async function readFixtureNutritionRange(today:string,days:EvolutionPeriod,read:(day:string)=>Promise<unknown>){
 const {start}=evolutionRange(today,days),rows:{day:string;page:unknown}[]=[];
 for(let i=0;i<days;i++){const day=addDays(start,i);rows.push({day,page:await read(day)});}
 return rows;
}
