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
