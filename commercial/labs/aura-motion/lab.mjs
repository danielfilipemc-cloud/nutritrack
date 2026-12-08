import {analyse,profiles,synthetic} from './engine.mjs';
import {observeEquipment,equipmentPerCycle,syntheticEquipment} from './equipment.mjs';
import {presentMotion} from './presentation.mjs';
const $=id=>document.getElementById(id);
let url=null, generation=0, busy=false;
for(const [id,p] of Object.entries(profiles))$('exercise').add(new Option(p.name,id));
const guide=()=>{$('guide').textContent=profiles[$('exercise').value].guide;};
$('exercise').onchange=()=>{generation++;guide();resetResults();};$('side').onchange=()=>{generation++;resetResults();};guide();
const status=t=>{$('status').textContent=t;};
function resetResults(){ $('summary').textContent='Ainda sem análise.';$('rows').replaceChildren();$('equipment').replaceChildren();$('source').textContent='';$('guidance').textContent='';$('technical').open=false;$('notes').textContent='';const c=$('chart');c.getContext('2d').clearRect(0,0,c.width,c.height); }
function render(input,source){
 const r=analyse(input);
 let equipment=[],equipmentError='';
 if(input.equipment){try{if(input.equipment.width!==input.width||input.equipment.height!==input.height)throw Error('Dimensões dos fluxos diferentes.');equipment=equipmentPerCycle(observeEquipment(input.equipment),r);}catch(e){equipmentError=e.message;}}
 const p=presentMotion(r,{source,equipment});
 $('summary').textContent=p.title+(p.count===null?'':' · '+p.count+' ciclos observados');
 $('guidance').textContent=p.message+' '+p.action+'.';
 $('source').textContent=p.sourceLabel+' · '+r.coverage+'% de amostras válidas · '+r.status;
 $('equipment').textContent=equipmentError||(!equipment.length?'Sem dados de equipamento.':'');
 if(equipment.length){const t=document.createElement('table'),h=t.insertRow();for(const x of ['Ciclo','Deslocamento vertical (px)','Desvio horizontal (px)','Velocidade ascendente (px/s)']){const th=document.createElement('th');th.textContent=x;h.append(th);}for(const m of equipment){const row=t.insertRow();for(const x of [m.index,m.verticalRangePx,m.horizontalRangePx,m.meanUpwardSpeedPxS])row.insertCell().textContent=x===null?'—':String(x);} $('equipment').append(t);const note=document.createElement('p');note.textContent='Projeção na imagem, não metros nem velocidade física. Identidade e câmara não verificadas.';$('equipment').append(note);}
 $('notes').textContent=r.limitations.join('\n');
 const table=document.createElement('table'),header=table.insertRow();
 for(const x of ['Ciclo','Fase 1 (s)','Regresso (s)','Amplitude (°)','Joelho (°)','Anca (°)','Cotovelo (°)']){const th=document.createElement('th');th.textContent=x;header.append(th);}
 for(const rep of r.repetitions){const row=table.insertRow();for(const x of [rep.index,rep.firstPhaseMs/1000,rep.returnPhaseMs/1000,rep.rangeDeg,...['knee','hip','elbow'].map(key=>{const m=rep.observations[key];return m.minDeg===null?'— ('+m.coverage+'%)':m.minDeg+'–'+m.maxDeg;})])row.insertCell().textContent=String(x);}
 $('rows').replaceChildren(table);
 const c=$('chart'),ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);ctx.strokeStyle='#7ed6d0';ctx.lineWidth=2;ctx.beginPath();
 let previous=null;const start=r.series[0].ms,end=r.series.at(-1).ms;
 for(const q of r.series){if(q.angle===null){previous=null;continue;}const x=(q.ms-start)/(end-start)*c.width,y=c.height-5-q.angle/180*(c.height-10);if(previous===null||q.ms-previous>250)ctx.moveTo(x,y);else ctx.lineTo(x,y);previous=q.ms;}
 ctx.stroke();
}
function guard(){if(busy)throw Error('Já existe uma análise em curso.');if(!$('confirm').checked)throw Error('Confirma a vista lateral e uma pessoa.');}
function clear(){generation++;if(url)URL.revokeObjectURL(url);url=null;$('video').pause();$('video').removeAttribute('src');$('video').load();$('clip').value='';$('json').value='';resetResults();status('Dados locais limpos.');}
$('clear').onclick=clear;
$('sample').onclick=()=>{if(busy)return;generation++;try{const input=synthetic($('exercise').value,$('side').value);if(['back-squat','conventional-deadlift','barbell-bench-press','barbell-push-press'].includes(input.exercise))input.equipment=syntheticEquipment(input);render(input,'synthetic');status('Exemplo matemático.');}catch(e){status(e.message);}};
$('json').onchange=async()=>{const token=++generation;try{guard();const f=$('json').files[0];if(!f)return;if(f.size>12*1024*1024)throw Error('JSON demasiado grande.');const input=JSON.parse(await f.text());if(token!==generation)return;if(input.exercise!==$('exercise').value||input.side!==$('side').value)throw Error('O ficheiro não corresponde à seleção.');resetResults();render(input,'unverified');status('Ficheiro processado localmente.');}catch(e){if(token===generation){resetResults();status(e.message);}}};
$('clip').onchange=()=>{if(busy)return;generation++;resetResults();if(url)URL.revokeObjectURL(url);url=null;$('video').removeAttribute('src');$('video').load();const f=$('clip').files[0];if(!f)return;if(f.size>200*1024*1024){$('clip').value='';status('Vídeo demasiado grande.');return;}url=URL.createObjectURL(f);$('video').src=url;status('Vídeo selecionado localmente.');};
$('cancel').onclick=()=>{generation++;status('Cancelamento solicitado.');};
function seek(video,time){return new Promise((resolve,reject)=>{let timer;const done=()=>{cleanup();resolve();},fail=()=>{cleanup();reject(Error('Não foi possível ler o frame.'));},cleanup=()=>{clearTimeout(timer);video.removeEventListener('seeked',done);video.removeEventListener('error',fail);};if(Math.abs(video.currentTime-time)<0.0001&&video.readyState>=2){resolve();return;}video.addEventListener('seeked',done,{once:true});video.addEventListener('error',fail,{once:true});timer=setTimeout(fail,4000);video.currentTime=time;});}
$('run').onclick=async()=>{
 let detector,token;
 try{
  guard();const video=$('video');if(!url||video.readyState<2||!Number.isFinite(video.duration)||video.duration<0.3||video.duration>120||video.videoWidth<64||video.videoHeight<64||video.videoWidth>8192||video.videoHeight>8192)throw Error('Seleciona um vídeo válido de 0,3 a 120 segundos.');
  busy=true;token=++generation;resetResults();$('cancel').disabled=false;
  for(const id of ['run','sample','json','clip','exercise','side','confirm'])$(id).disabled=true;
  const exercise=$('exercise').value,side=$('side').value;video.pause();video.controls=false;status('A carregar modelo local…');
  let mp;try{mp=await import('./vendor/vision_bundle.mjs');}catch{throw Error('Assets MediaPipe locais em falta. Consulta o README do laboratório.');}
  const files=await mp.FilesetResolver.forVisionTasks('./vendor/wasm');
  detector=await mp.PoseLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:'./vendor/pose_landmarker_lite.task',delegate:'CPU'},runningMode:'VIDEO',numPoses:2,minPoseDetectionConfidence:0.6,minPosePresenceConfidence:0.6,minTrackingConfidence:0.6});
  const frames=[],width=video.videoWidth,height=video.videoHeight;
  for(let i=0;i<Math.ceil(video.duration*10);i++){
   if(token!==generation)throw Error('Análise cancelada.');
   await seek(video,i/10);if(token!==generation)throw Error('Análise cancelada.');
   const result=detector.detectForVideo(video,i*100);
   const landmarks=result.landmarks.length===1?result.landmarks[0].map(p=>({x:p.x,y:p.y,visibility:p.visibility,presence:p.presence})):null;
   frames.push({ms:i*100,landmarks});
   status('Frames amostrados: '+frames.length);await new Promise(r=>setTimeout(r,0));
  }
  if(token===generation){render({schemaVersion:1,exercise,side,view:'side',width,height,frames},'video');status('Análise terminada.');}
 }catch(e){if(token===undefined||token===generation){resetResults();status(e.message);}}
 finally{detector?.close();if(busy){busy=false;$('video').controls=true;$('cancel').disabled=true;for(const id of ['run','sample','json','clip','exercise','side','confirm'])$(id).disabled=false;}}
};
