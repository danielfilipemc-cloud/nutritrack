// Deterministic capacity scenarios, NOT live provider usage or a maximum supported user count.
export type CapacityInput={students:number;days:number;dailyApiReads:number;avgReadBytes:number;photosPerStudent:number;photoBytes:number;photoViews:number;existingDbBytes:number;otherMonthlyEgressBytes:number;dbLimitBytes:number;egressLimitBytes:number;indexAndRowMultiplier:number;headroom:number};
const integer=(n:number,min:number,max:number)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export function capacityScenario(x:CapacityInput){
 if(!integer(x.students,0,100000)||!integer(x.days,1,31)||!integer(x.dailyApiReads,0,10000)||!integer(x.avgReadBytes,0,10000000)||!integer(x.photosPerStudent,0,10000)||!integer(x.photoBytes,0,153600)||!integer(x.photoViews,0,1000)||![x.existingDbBytes,x.otherMonthlyEgressBytes,x.dbLimitBytes,x.egressLimitBytes].every(v=>integer(v,0,Number.MAX_SAFE_INTEGER))||x.dbLimitBytes===0||x.egressLimitBytes===0||!Number.isFinite(x.indexAndRowMultiplier)||x.indexAndRowMultiplier<1||x.indexAndRowMultiplier>10||!Number.isFinite(x.headroom)||x.headroom<=0||x.headroom>1)throw Error('Invalid capacity scenario');
 // Photo RPC encodes JPEG as base64. Count 4*ceil(bytes/3); extra JSON/network overhead not included.
 const photoPayload=x.students*x.photosPerStudent*x.photoBytes;
 const photoDbEstimate=Math.ceil(photoPayload*x.indexAndRowMultiplier);
 const reads=x.students*x.days*x.dailyApiReads*x.avgReadBytes;
 const photoEgress=x.students*x.photosPerStudent*x.photoViews*4*Math.ceil(x.photoBytes/3);
 const databaseBytes=x.existingDbBytes+photoDbEstimate,egressBytes=x.otherMonthlyEgressBytes+reads+photoEgress;
 if(![photoPayload,photoDbEstimate,reads,photoEgress,databaseBytes,egressBytes].every(Number.isSafeInteger))throw Error('Scenario overflow');
 return {databaseBytes,egressBytes,photoPayload,photoDbEstimate,readEgressBytes:reads,photoEgressBytes:photoEgress,databaseHeadroomLimit:Math.floor(x.dbLimitBytes*x.headroom),egressHeadroomLimit:Math.floor(x.egressLimitBytes*x.headroom),databaseWithinBudget:databaseBytes<=Math.floor(x.dbLimitBytes*x.headroom),egressWithinBudget:egressBytes<=Math.floor(x.egressLimitBytes*x.headroom)};
}
