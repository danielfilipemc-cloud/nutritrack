'use client';
import {useId} from 'react';
import {libraryExercise} from '../lib/exercise-library';
// Original schematic drawings: show a movement concept, not an angle,
// range, timing, load, or universally correct execution.
type P=readonly [number,number];
type Pose={head:P;torso:readonly P[];arms:readonly (readonly P[])[];legs:readonly (readonly P[])[];props:readonly {x:number;y:number;w:number;h:number}[]};
const drawings:Record<string,{description:string;poses:readonly [Pose,Pose]}>={
 squat:{description:'De pé junto ao banco; aproximação controlada da anca ao banco.',poses:[
 {head:[55,22],torso:[[55,35],[55,76]],arms:[[[55,39],[65,56],[81,56]]],legs:[[[55,76],[58,112],[58,146],[71,146]]],props:[{x:16,y:95,w:34,h:5},{x:19,y:100,w:4,h:47},{x:43,y:100,w:4,h:47}]},
 {head:[70,43],torso:[[64,54],[41,92]],arms:[[[64,57],[78,64],[94,64]]],legs:[[[41,92],[77,103],[62,146],[78,146]]],props:[{x:16,y:95,w:34,h:5},{x:19,y:100,w:4,h:47},{x:43,y:100,w:4,h:47}]}]},
 wall:{description:'Corpo inclinado com mãos apoiadas na parede; aproximação do tronco à parede.',poses:[
 {head:[65,26],torso:[[58,39],[41,82]],arms:[[[58,42],[80,48],[106,45]]],legs:[[[41,82],[26,118],[15,146],[30,146]]],props:[{x:108,y:12,w:5,h:135}]},
 {head:[86,30],torso:[[78,42],[47,86]],arms:[[[78,44],[83,66],[106,45]]],legs:[[[47,86],[28,119],[15,146],[30,146]]],props:[{x:108,y:12,w:5,h:135}]}]},
 bridge:{description:'Deitado com joelhos dobrados; elevação controlada da bacia.',poses:[
 {head:[19,124],torso:[[32,137],[64,137]],arms:[[[32,137],[49,146],[67,146]]],legs:[[[64,137],[85,99],[105,146],[115,146]]],props:[{x:6,y:150,w:113,h:4}]},
 {head:[19,124],torso:[[32,137],[65,103]],arms:[[[32,137],[49,146],[67,146]]],legs:[[[65,103],[85,99],[105,146],[115,146]]],props:[{x:6,y:150,w:113,h:4}]}]},
 biceps:{description:'Cotovelo em posição junto ao tronco; flexão do cotovelo com halter.',poses:[
 {head:[47,23],torso:[[47,37],[47,77]],arms:[[[47,40],[57,74],[57,106]]],legs:[[[47,77],[47,113],[47,146],[60,146]]],props:[{x:49,y:104,w:16,h:5}]},
 {head:[47,23],torso:[[47,37],[47,77]],arms:[[[47,40],[57,74],[75,46]]],legs:[[[47,77],[47,113],[47,146],[60,146]]],props:[{x:67,y:43,w:16,h:5}]}]}
};
export default function ExerciseSchematic({exerciseId}:{exerciseId:string}){
 const uid=useId(),exercise=libraryExercise(exerciseId),d=exercise.visual?drawings[exercise.visual]:null;
 if(!d)return null;
 const points=(p:readonly P[])=>p.map(([x,y])=>x+','+y).join(' ');
 return <figure className="aura-exercise-schematic"><svg viewBox="0 0 280 185" width="100%" role="img" aria-labelledby={uid+'-title '+uid+'-desc'}>
  <title id={uid+'-title'}>{exercise.name} — esquema de movimento</title><desc id={uid+'-desc'}>{d.description} Não representa amplitude ou técnica individual.</desc>
  {d.poses.map((p,i)=><g key={i} transform={'translate('+(i*145+5)+' 0)'}>
   <line x1="5" y1="150" x2="125" y2="150" stroke="currentColor" opacity=".3"/>
   {p.props.map((r,j)=><rect key={j} {...r} fill="currentColor" opacity=".45"/>)}
   <g stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none">
    <circle cx={p.head[0]} cy={p.head[1]} r="10" strokeWidth="3"/>
    <polyline points={points(p.torso)}/>
    {[...p.arms,...p.legs].map((line,j)=><polyline key={j} points={points(line)}/>)}
   </g>
   <text x="65" y="174" fill="currentColor" fontSize="11" textAnchor="middle">{i===0?'Posição A':'Posição B'}</text>
  </g>)}
  <path d="M130 82h17m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="1.5" fill="none"/>
 </svg><figcaption>{d.description} Esquema original AURA; não substitui demonstração individual.</figcaption></figure>;
}
