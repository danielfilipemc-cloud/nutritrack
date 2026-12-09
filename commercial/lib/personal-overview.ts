import {parseNutritionDiaryPage} from './nutrition-persistence';
import {nutritionTotals} from './nutrition-contract';
import {parseTrainingRead} from './training-read';
import {trainingContextForDay} from './training-weekly';
import {recoveryWindow} from './recovery-contract';
import type {TrainingScope} from './training-contract';

/** Independently authorized student sources only. A scope check is not Auth.
 * Return minimal descriptive projections; do not retain raw bodies, notes or
 * staff feedback in the overview. No combined score or automatic recommendation. */
export function personalTrainingOverview(raw:unknown,scope:TrainingScope,planId:string,today:string){
 const model=parseTrainingRead(raw,'student',scope,planId,today);
 const context=trainingContextForDay(model,scope,today,today);
 return {activePlan:!!model.active,recordedToday:context?.recordedExecutions??null,performedToday:context?.performedSlots??null,limitedHistory:model.hasMore};
}
export function personalRecoveryOverview(raw:unknown,scope:TrainingScope,today:string){
 const w=recoveryWindow(raw,scope,today,today,7),entry=w.entries.find(e=>e.body.day===today);
 return {reportedToday:!!entry,sleepMinutesToday:entry?.body.sleepMinutes??null,reportedDays:w.reportedDays};
}

/** First authorized current diary page only. No totals from partial pages,
 * voided records, unknown composition or absent meals. Scope/actor binding
 * is the server's responsibility; V1 diary does not contain identity fields. */
export function personalNutritionOverview(raw:unknown,today:string){
 const page=parseNutritionDiaryPage(raw,today,today);
 const meals=page.meals.filter(m=>m.status==='recorded');
 const complete=page.nextCursor===null;
 const totals=complete?nutritionTotals(meals.flatMap(m=>m.items.map(({composition,quantity})=>({composition,quantity})))).nutrients:null;
 return {recordedMeals:meals.length,complete,totals};
}
