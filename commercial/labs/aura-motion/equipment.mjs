// AURA Motion equipment observations v1. Input is a detector/tracker adapter's
// explicit candidate stream, not video inference. No automatic identity selection.
const finite=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
const rounded=n=>Math.round(n*100)/100;
const token=s=>typeof s==='string'&&/^[a-zA-Z0-9._-]{1,80}$/.test(s);
export function observeEquipment(input){
 if(!input||input.schemaVersion!==1||!token(input.trackId)||!['plate','bar-end','dumbbell'].includes(input.kind)||!token(input.sourceId)||!['side','front'].includes(input.view))throw Error('Contrato de equipamento inválido.');
 const {width,height,frames}=input;
 if(!Number.isInteger(width)||!Number.isInteger(height)||!finite(width,64,8192)||!finite(height,64,8192)||!Array.isArray(frames)||frames.length<2||frames.length>3600)throw Error('Dimensões ou frames inválidos.');
 let prev=-1,previous=null,segment=0,valid=0;
 const series=frames.map(f=>{
  if(!f||!finite(f.ms,0,120000)||f.ms<=prev||!Array.isArray(f.candidates)||f.candidates.length>64)throw Error('Frame de equipamento inválido.');
  const gap=prev>=0&&f.ms-prev>250;prev=f.ms;
  const matches=f.candidates.filter(c=>c?.trackId===input.trackId);
  let point=null;
  if(matches.length===1){
   const c=matches[0];
   if(c.kind===input.kind&&finite(c.confidence,.75,1)&&finite(c.cx,0,1)&&finite(c.cy,0,1))point={x:c.cx*width,y:c.cy*height};
  }
  if(!point){previous=null;return {ms:f.ms,x:null,y:null,segment:null};}
  if(!previous||gap)segment++;
  valid++;previous=point;
  return {ms:f.ms,...point,segment};
 });
 return {schemaVersion:1,sourceId:input.sourceId,trackId:input.trackId,kind:input.kind,view:input.view,width,height,units:'image-pixels',coverage:rounded(valid/frames.length*100),series,limitations:['Centro 2D fornecido pelo adaptador, identidade não verificada.','Sem calibração física, sem compensação de movimento da câmara.','Não mede carga, velocidade física, trajetória tridimensional ou qualidade da execução.']};
}
export function equipmentPerCycle(observation,pose){
 if(!observation||!pose||pose.view!==observation.view||!Array.isArray(pose.repetitions)||!Array.isArray(pose.series))throw Error('Fluxos incompatíveis.');
 return pose.repetitions.map(rep=>{
  const missing=reason=>({index:rep.index,status:'unavailable',reason,verticalRangePx:null,horizontalRangePx:null,meanUpwardSpeedPxS:null});
  const all=observation.series.filter(p=>p.ms>=rep.startMs&&p.ms<=rep.endMs);
  if(all.length<3||all.some(p=>p.segment===null)||new Set(all.map(p=>p.segment)).size!==1||all[0].ms!==rep.startMs||all.at(-1).ms!==rep.endMs)return missing('Amostras incompletas ou seguimento interrompido.');
  // Require exact shared timestamps. No interpolation, extrapolation or clock guessing.
  const body=pose.series.filter(p=>p.ms>=rep.startMs&&p.ms<=rep.endMs);
  if(body.length!==all.length||body.some((p,i)=>p.ms!==all[i].ms))return missing('Fluxos sem relógio comum.');
  const xs=all.map(p=>p.x),ys=all.map(p=>p.y);
  let rise=0,duration=0;
  for(let i=1;i<all.length;i++){const dy=all[i-1].y-all[i].y;if(dy>0){rise+=dy;duration+=(all[i].ms-all[i-1].ms)/1000;}}
  return {index:rep.index,status:'observed-image',reason:null,verticalRangePx:rounded(Math.max(...ys)-Math.min(...ys)),horizontalRangePx:rounded(Math.max(...xs)-Math.min(...xs)),meanUpwardSpeedPxS:duration>0?rounded(rise/duration):null};
 });
}
export function syntheticEquipment(poseInput){
 return {schemaVersion:1,sourceId:'synthetic-fixture',trackId:'plate-example',kind:'plate',view:poseInput.view,width:poseInput.width,height:poseInput.height,frames:poseInput.frames.map((f,i)=>({ms:f.ms,candidates:[{trackId:'plate-example',kind:'plate',confidence:1,cx:.5,cy:.55-.18*Math.sin(Math.PI*i/Math.max(1,poseInput.frames.length-1))}]}))};
}
