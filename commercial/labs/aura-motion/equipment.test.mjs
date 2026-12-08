import test from 'node:test';
import {analyse,synthetic} from './engine.mjs';
import {observeEquipment,equipmentPerCycle,syntheticEquipment} from './equipment.mjs';
import {presentMotion} from './presentation.mjs';
const check=(condition,message)=>{if(!condition)throw Error(message);};
function fixture(){const input=synthetic('barbell-push-press');return {pose:analyse(input),eq:syntheticEquipment(input)};}
test('equipment gives only projected pixel metrics on shared clock',()=>{const {pose,eq}=fixture(),r=equipmentPerCycle(observeEquipment(eq),pose)[0];check(r.status==='observed-image'&&r.verticalRangePx>0&&r.horizontalRangePx===0&&r.meanUpwardSpeedPxS>0,'metrics');check(!('speedMS' in r),'physical units');});
test('ambiguous track identity abstains',()=>{const {pose,eq}=fixture();eq.frames[5].candidates.push({...eq.frames[5].candidates[0]});const r=equipmentPerCycle(observeEquipment(eq),pose)[0];check(r.status==='unavailable'&&r.verticalRangePx===null,'ambiguity');});
test('confidence below threshold abstains',()=>{const {pose,eq}=fixture();eq.frames[4].candidates[0].confidence=.2;check(equipmentPerCycle(observeEquipment(eq),pose)[0].status==='unavailable','confidence');});
test('other equipment never substitutes selected identity',()=>{const {pose,eq}=fixture();eq.frames[4].candidates[0].trackId='other';check(equipmentPerCycle(observeEquipment(eq),pose)[0].status==='unavailable','identity');});
test('different clocks abstain',()=>{const {pose,eq}=fixture();eq.frames[4].ms+=20;check(equipmentPerCycle(observeEquipment(eq),pose)[0].status==='unavailable','clock');});
test('missing endpoints abstain',()=>{const {pose,eq}=fixture();eq.frames.pop();check(equipmentPerCycle(observeEquipment(eq),pose)[0].status==='unavailable','endpoint');});
test('incompatible camera view is rejected',()=>{const {pose,eq}=fixture();eq.view='front';let threw=false;try{equipmentPerCycle(observeEquipment(eq),pose)}catch{threw=true;}check(threw,'view');});
test('missing detection does not create zero movement',()=>{const {eq}=fixture();eq.frames[3].candidates=[];const r=observeEquipment(eq);check(r.series[3].x===null&&r.series[4].segment!==r.series[2].segment,'missing');});
test('duplicate timestamps rejected',()=>{const {eq}=fixture();eq.frames[2].ms=eq.frames[1].ms;let threw=false;try{observeEquipment(eq)}catch{threw=true;}check(threw,'timestamps');});
test('synthetic results are clearly labelled',()=>{const {pose}=fixture();const p=presentMotion(pose,{source:'synthetic'});check(p.sourceLabel==='Dados sintéticos'&&p.message.includes('inventados'),'synthetic');});
test('missing analysis never tells student zero completed reps',()=>{const p=presentMotion({status:'insufficient',repetitions:[],coverage:5});check(p.count===null&&p.action.includes('tentar'),'abstention');});
test('student summary does not claim good or safe technique',()=>{const {pose}=fixture();const p=presentMotion(pose,{source:'video'});check(p.message.includes('não foi avaliada')&&!('score' in p),'no score');});
