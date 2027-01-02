import {discoverStudentOverviewScopes,requireStudentOverviewSession,studentScopeKey,type StudentOverviewPort,type StudentScope} from './authenticated-student-overview';
export type ConnectedGuard={dirty:boolean;pending:boolean};
/** Sections shown together: unsaved or unconfirmed work in any of them counts. */
export const combineGuards=(...guards:ConnectedGuard[]):ConnectedGuard=>({dirty:guards.some(g=>g.dirty),pending:guards.some(g=>g.pending)});
/** Only voluntary navigation can be blocked. Sign-out/account changes cannot
 * keep a former account's screen open, even when a write result is unknown. */
export function connectedNavigation(guard:ConnectedGuard){
 return guard.pending?'blocked':guard.dirty?'confirm':'allow';
}
export async function verifyConnectedStudent(port:StudentOverviewPort,userId:string,scope:StudentScope,signal:AbortSignal,now=()=>Date.now()){
 const check=async()=>{
  if(signal.aborted)throw Error('Cancelled');
  const current=await discoverStudentOverviewScopes(port,signal);
  if(current.userId!==userId||!current.scopes.some(s=>studentScopeKey(s)===studentScopeKey(scope)))throw Error('Access denied');
 };
 await check();
 requireStudentOverviewSession(await port.requirement(scope,signal),now());
 await check();
 if(signal.aborted)throw Error('Cancelled');
}
