// AURA Motion experimental local lab. No persistence or network.
export const profiles = Object.freeze({
  "back-squat": {
    "name": "Agachamento livre",
    "joint": "knee",
    "start": "high",
    "low": 115,
    "high": 155,
    "guide": "Vista lateral, anca, joelho e tornozelo visíveis.",
    "demoId": null
  },
  "conventional-deadlift": {
    "name": "Peso morto convencional",
    "joint": "hip",
    "start": "low",
    "low": 120,
    "high": 160,
    "guide": "Vista lateral, ombro, anca e joelho visíveis; não mede a barra.",
    "demoId": null
  },
  "barbell-bench-press": {
    "name": "Supino com barra",
    "joint": "elbow",
    "start": "high",
    "low": 115,
    "high": 155,
    "guide": "Vista lateral, ombro, cotovelo e pulso visíveis; não mede a barra.",
    "demoId": null
  },
  "seated-dumbbell-press": {
    "name": "Press de ombros sentado",
    "joint": "elbow",
    "start": "low",
    "low": 110,
    "high": 150,
    "guide": "Vista lateral com um braço visível; não equivale a push press.",
    "demoId": "overhead"
  },
  "standing-dumbbell-curl": {
    "name": "Curl de bíceps com halteres",
    "joint": "elbow",
    "start": "high",
    "low": 100,
    "high": 145,
    "guide": "Vista lateral com um braço visível.",
    "demoId": "biceps"
  },
  "barbell-push-press": {
    "name": "Push press com barra (seleção manual)",
    "joint": "elbow",
    "start": "low",
    "low": 110,
    "high": 150,
    "guide": "Vista lateral com ombro, cotovelo, pulso, anca, joelho e tornozelo visíveis. Conta ciclos do braço; não confirma a variante nem a trajetória da barra.",
    "demoId": null
  },
  "bench-squat": {
    "name": "Agachamento ao banco",
    "joint": "knee",
    "start": "high",
    "low": 120,
    "high": 155,
    "guide": "Vista lateral; o contacto com o banco não é detetado.",
    "demoId": "squat"
  }
});
function angle(a,b,c,width,height){
 const u=[(a.x-b.x)*width,(a.y-b.y)*height],v=[(c.x-b.x)*width,(c.y-b.y)*height];
 const d=Math.hypot(...u)*Math.hypot(...v);
 if(!Number.isFinite(d)||d<1e-6||Math.hypot(...u)<4||Math.hypot(...v)<4)return null;
 return Math.acos(Math.max(-1,Math.min(1,(u[0]*v[0]+u[1]*v[1])/d)))*180/Math.PI;
}
export function analyse(input){
 if(!input||typeof input!=="object"||input.schemaVersion!==1||!Object.hasOwn(profiles,input.exercise)||!["left","right"].includes(input.side)||input.view!=="side")throw new Error("Seleciona exercício, vista lateral e lado válidos.");
 const {width,height,frames}=input;
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<64||height<64||width>8192||height>8192||!Array.isArray(frames)||frames.length<2||frames.length>3600)throw new Error("Dimensões ou número de frames inválidos.");
 const p=profiles[input.exercise],s=input.side==="left"?0:1;
 const joints={knee:[23+s,25+s,27+s],hip:[11+s,23+s,25+s],elbow:[11+s,13+s,15+s]};
 const ids=joints[p.joint];
 let prev=-1, valid=0, state="seek", anchor=null, target=null, lastAnchor=null, candidate=null, streak=0, gaps=0;
 const reps=[],series=[];
 const reset=()=>{state="seek";anchor=null;target=null;lastAnchor=null;candidate=null;streak=0;};
 const zone=a=>a<=p.low?"low":a>=p.high?"high":"mid";
 const other=p.start==="high"?"low":"high";
 const round=n=>Math.round(n*10)/10;
 for(const f of frames){
  if(!f||!Number.isFinite(f.ms)||f.ms<0||f.ms<=prev||f.ms>120000)throw new Error("Timestamps inválidos; exige ordem crescente e máximo de 120 segundos.");
  if(prev>=0&&f.ms-prev>250){gaps++;reset();}
  prev=f.ms;
  const pointOk=q=>q&&Number.isFinite(q.x)&&Number.isFinite(q.y)&&q.x>=0&&q.x<=1&&q.y>=0&&q.y<=1&&Number.isFinite(q.visibility)&&q.visibility>=0.7&&q.visibility<=1&&(q.presence===undefined||Number.isFinite(q.presence)&&q.presence>=0.7&&q.presence<=1);
  const measure=indices=>{
   if(!Array.isArray(f.landmarks)||f.landmarks.length!==33)return null;
   const pts=indices.map(i=>f.landmarks[i]);
   return pts.every(pointOk)?angle(...pts,width,height):null;
  };
  const a=measure(ids);
  const metrics={};
  for(const [key,indices] of Object.entries(joints)){
   const value=key===p.joint?a:measure(indices);
   metrics[key]=value===null?null:round(value);
  }
  series.push({ms:f.ms,angle:a===null?null:round(a),metrics});
  if(a===null){gaps++;reset();continue;}
  valid++;
  const z=zone(a);
  if(z!==candidate){candidate=z;streak=1;}else streak++;
  const stable=streak>=2&&z!=="mid";
  if(state==="seek"){
   if(stable&&z===p.start){state="ready";lastAnchor=f.ms;}
   continue;
  }
  if(state==="ready"){
   if(z===p.start){lastAnchor=f.ms;continue;}
   anchor=lastAnchor;state="out";
  }
  if(state==="out"){
   if(stable&&z===other){target=f.ms;state="return";}
   else if(stable&&z===p.start){state="ready";lastAnchor=f.ms;anchor=null;min=180;max=0;}
  }else if(state==="return"&&stable&&z===p.start){
   const duration=f.ms-anchor;
   if(duration>=400&&target>anchor&&f.ms>target){
    const cycle=series.filter(q=>q.ms>=anchor&&q.ms<=f.ms);
    const observations={};
    for(const key of Object.keys(joints)){
     const values=cycle.map(q=>q.metrics[key]).filter(v=>v!==null);
     const coverage=values.length/cycle.length;
     observations[key]=coverage<0.8?{coverage:round(coverage*100),minDeg:null,maxDeg:null,rangeDeg:null}:{coverage:round(coverage*100),minDeg:Math.min(...values),maxDeg:Math.max(...values),rangeDeg:round(Math.max(...values)-Math.min(...values))};
    }
    const primary=observations[p.joint];
    reps.push({index:reps.length+1,startMs:anchor,turnMs:target,endMs:f.ms,firstPhaseMs:target-anchor,returnPhaseMs:f.ms-target,minDeg:primary.minDeg,maxDeg:primary.maxDeg,rangeDeg:primary.rangeDeg,observations});
   }
   state="ready";lastAnchor=f.ms;anchor=null;target=null;min=180;max=0;
  }
 }
 const coverage=valid/frames.length;
 return {schemaVersion:1,engineVersion:"motion-lab-0.1.1",exercise:input.exercise,side:input.side,view:"side",metric:p.joint,units:"degrees-2d",frameCount:frames.length,validFrames:valid,coverage:round(coverage*100),breaks:gaps,status:coverage<0.8?"insufficient":reps.length?"observed":"no-complete-cycle",repetitions:coverage<0.8?[]:reps,series,limitations:["Ciclos observados, não total garantido.","Ângulos 2D projetados; vista declarada não verificada.","Limiares experimentais de segmentação, não critérios técnicos ou clínicos.","Sem avaliação de segurança, fadiga, coluna ou trajetória da barra.","Métricas secundárias são estimativas observadas no ciclo do indicador principal; não classificam o exercício."]};
}
export function synthetic(exercise="back-squat",side="left",angles=null,width=640,height=480){
 const p=profiles[exercise],s=side==="left"?0:1,ids={knee:[23+s,25+s,27+s],hip:[11+s,23+s,25+s],elbow:[11+s,13+s,15+s]}[p.joint];
 const values=angles??(p.start==="high"?[170,170,145,125,85,85,125,145,170,170]:[85,85,125,145,170,170,145,125,85,85]);
 return {schemaVersion:1,exercise,side,view:"side",width,height,frames:values.map((a,i)=>{
  const landmarks=Array.from({length:33},()=>null);
  const x=width/2,y=height/2,r=Math.min(width,height)*0.2,rad=a*Math.PI/180;
  landmarks[ids[0]]={x:(x+r)/width,y:y/height,visibility:1};
  landmarks[ids[1]]={x:x/width,y:y/height,visibility:1};
  landmarks[ids[2]]={x:(x+r*Math.cos(rad))/width,y:(y+r*Math.sin(rad))/height,visibility:1};
  return {ms:i*100,landmarks};
 })};
}
