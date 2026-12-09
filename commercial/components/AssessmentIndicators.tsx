'use client';
import {useState} from 'react';
import {assessmentIndices,type AssessmentValues} from '../lib/assessment-context';
import {measurement} from '../lib/validation';
/** Read-only arithmetic from the current input row. No persistence or risk class. */
export default function AssessmentIndicators({weight,height,waist}:{weight:string;height:string;waist:string}){
 const [show,setShow]=useState(false);
 let values:AssessmentValues|null=null;
 try{const v={weight_kg:measurement(weight,500,2),height_cm:measurement(height,300,1),waist_cm:measurement(waist,300,1)};if(Object.values(v).some(x=>x!==null))values=v;}catch{/* incomplete input is not an estimate */}
 const result=values?assessmentIndices(values):null;
 return <details onToggle={e=>{if(!e.currentTarget.open)setShow(false);}}><summary>Indicadores antropométricos (opcional)</summary><p>Cálculos do mesmo registo, sem classificação clínica, estimativa de gordura ou recomendação de peso.</p>
 <label><input type="checkbox" checked={show} onChange={e=>setShow(e.target.checked)}/>Confirmo que estou a consultar medições de um adulto, para interpretação profissional.</label>
 {show&&<>{result&&(result.bmi!==null||result.waistHeightRatio!==null)?<dl>{result.bmi!==null&&<><dt>IMC</dt><dd>{result.bmi.toLocaleString('pt-PT')} kg/m²</dd></>}{result.waistHeightRatio!==null&&<><dt>Razão cintura/altura</dt><dd>{result.waistHeightRatio.toLocaleString('pt-PT',{maximumFractionDigits:3})}</dd></>}</dl>:<p>Introduz altura e peso ou cintura válidos neste mesmo registo.</p>}<p>O IMC não distingue gordura de massa muscular. Estes cálculos não são diagnósticos; contexto individual e método de medição importam. Não ficam guardados.</p><a href="https://www.nice.org.uk/guidance/ng246/chapter/Identifying-and-assessing-overweight-obesity-and-central-adiposity" target="_blank" rel="noreferrer">Referência NICE NG246</a></>}
 </details>;
}
