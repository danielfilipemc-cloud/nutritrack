import test from 'node:test';
import assert from 'node:assert/strict';
import {trainingExercises,trainingCatalogVersion} from '../lib/training-catalog';
import {exerciseGuide,exerciseAlternatives,searchTrainingExercises,exerciseReferences,exerciseGuideVersion} from '../lib/training-guidance';
import {changeExercise,newPosition} from '../lib/training-editor';
test('every existing exercise has a version-bound editorial guide and references; search retains original catalog identity',()=>{
 assert.equal(trainingExercises.length,16);
 for(const e of trainingExercises){const g=exerciseGuide(e.id);assert.equal(g.catalogVersion,trainingCatalogVersion);assert.equal(g.guideVersion,exerciseGuideVersion);assert.ok(g.muscles.length&&g.actions&&g.setup&&g.cue&&g.variables);assert.ok(g.references.every(r=>Object.values(exerciseReferences).includes(r.url)));}
 assert.ok(searchTrainingExercises('quadriceps banco').some(e=>e.id==='squat'));
 assert.deepEqual(searchTrainingExercises('haltere biceps').map(e=>e.id),['biceps']);
 assert.deepEqual(searchTrainingExercises('zzzz'),[]);assert.throws(()=>exerciseGuide('unknown'));
 const g=exerciseGuide('squat');g.muscles[0]='Alterado';assert.equal(exerciseGuide('squat').muscles[0],'Quadríceps');
});
test('alternatives are explicit bidirectional comparisons, not dose conversions',()=>{
 const original={...changeExercise(newPosition('fixture'),'squat'),min:'8',max:'12',loadKg:'20',rir:'2'};
 const [a]=exerciseAlternatives('squat');assert.equal(a.exercise.id,'goblet-squat');assert.equal(a.transferTargets,false);
 assert.equal(exerciseAlternatives('goblet-squat')[0].exercise.id,'squat');
 const next=changeExercise(original,a.exercise.id);assert.deepEqual([next.min,next.max,next.loadKg,next.rir],['','','','']);assert.equal(original.loadKg,'20');
 assert.deepEqual(exerciseAlternatives('biceps'),[]);assert.throws(()=>exerciseAlternatives('unknown'));
});
