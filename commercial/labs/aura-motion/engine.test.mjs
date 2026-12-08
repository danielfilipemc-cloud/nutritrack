import test from 'node:test';
import {analyse,synthetic,profiles} from './engine.mjs';
function cases(check){
 for(const id of Object.keys(profiles))for(const side of ["left","right"])check(`${id} ${side}: ciclo completo`,()=>{const r=analyse(synthetic(id,side));if(r.repetitions.length!==1||r.status!=="observed"||r.coverage!==100)throw Error(JSON.stringify(r));});
 check("aspect ratio em pixels",()=>{const a=analyse(synthetic("back-squat","left",[170,170,145,125,85,85,125,145,170,170],1280,720));if(a.repetitions[0].minDeg!==85)throw Error("angle");});
 check("rep incompleta",()=>{const x=synthetic("back-squat","left",[170,170,145,125,85,85]);if(analyse(x).repetitions.length)throw Error("partial");});
 check("início a meio",()=>{const x=synthetic("back-squat","left",[85,85,125,145,170,170]);if(analyse(x).repetitions.length)throw Error("partial");});
 check("oclusão interrompe rep",()=>{const x=synthetic();x.frames[6].landmarks=[];if(analyse(x).repetitions.length)throw Error("gap");});
 check("cobertura insuficiente oculta reps",()=>{const x=synthetic();for(let i=10;i<15;i++)x.frames.push({ms:i*100,landmarks:[]});const r=analyse(x);if(r.status!=="insufficient"||r.repetitions.length)throw Error("coverage");});
 check("gap temporal interrompe rep",()=>{const x=synthetic();for(let i=6;i<x.frames.length;i++)x.frames[i].ms+=400;if(analyse(x).repetitions.length)throw Error("gap");});
 check("duas reps",()=>{const x=synthetic();const extra=synthetic().frames.slice(2).map((f,i)=>({...f,ms:1000+i*100}));x.frames.push(...extra);if(analyse(x).repetitions.length!==2)throw Error("two");});
 check("timestamps repetidos recusados",()=>{const x=synthetic();x.frames[1].ms=0;let threw=false;try{analyse(x)}catch{threw=true}if(!threw)throw Error("timestamp");});
 check("ponto baixa visibilidade",()=>{const x=synthetic();x.frames[5].landmarks[25].visibility=0.1;if(analyse(x).series[5].angle!==null)throw Error("visibility");});
 check("vista frontal recusada",()=>{const x=synthetic();x.view="front";let threw=false;try{analyse(x)}catch{threw=true}if(!threw)throw Error("view");});
 check("amplitude curta não conta",()=>{const x=synthetic("back-squat","left",[170,170,145,130,130,145,170,170]);if(analyse(x).repetitions.length)throw Error("short");});
 check("não herda propriedades de Object",()=>{const x=synthetic();x.exercise="toString";let threw=false;try{analyse(x)}catch{threw=true}if(!threw)throw Error("prototype");});
}
cases((name,fn)=>test(name,fn));
test('amplitude inclui ambos os extremos do ciclo',()=>{
 const r=analyse(synthetic());
 if(r.repetitions[0].rangeDeg!==85)throw Error('range');
});
test('métricas secundárias não observáveis permanecem desconhecidas',()=>{
 const r=analyse(synthetic());
 const m=r.repetitions[0].observations.elbow;
 if(m.coverage!==0||m.minDeg!==null||m.maxDeg!==null||m.rangeDeg!==null)throw Error('unknown');
});
test('push press não afirma variante nem trajeto',()=>{
 const r=analyse(synthetic('barbell-push-press'));
 if(r.repetitions.length!==1||r.metric!=='elbow'||r.repetitions[0].observations.knee.minDeg!==null)throw Error('unsupported inference');
});

test('aborted approach resets and later full cycle counts',()=>{const r=analyse(synthetic('back-squat','left',[170,170,135,170,170,145,125,85,85,125,145,170,170]));if(r.repetitions.length!==1)throw Error('reset');});
test('two complete consecutive cycles do not reference removed accumulators',()=>{const x=synthetic();x.frames.push(...synthetic().frames.slice(2).map((f,i)=>({...f,ms:1000+i*100})));if(analyse(x).repetitions.length!==2)throw Error('two cycles');});
