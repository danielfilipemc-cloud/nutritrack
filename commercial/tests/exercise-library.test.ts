import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultExerciseFilters,exerciseLibraryVersion,libraryExercise,filterExerciseLibrary} from '../lib/exercise-library';
import {trainingExercises,trainingCatalogVersion} from '../lib/training-catalog';
import {changeExercise,newPosition} from '../lib/training-editor';
test('Library enriches every immutable catalog identity without changing prescription units, sides or loads',()=>{
 const rows=filterExerciseLibrary(defaultExerciseFilters);
 assert.equal(rows.length,16);
 assert.deepEqual(rows.map(x=>x.id),trainingExercises.map(x=>x.id));
 for(const original of trainingExercises){
  const e=libraryExercise(original.id);
  for(const key of ['id','name','equipment','pattern','modes','sides','load'] as const)assert.deepEqual(e[key],original[key]);
  assert.equal(e.libraryVersion,exerciseLibraryVersion);assert.equal(e.catalogVersion,trainingCatalogVersion);
  assert.ok(e.regions.length&&e.guide.muscles.length&&e.guide.references.length);
 }
 assert.deepEqual(rows.filter(e=>e.visual!==null).map(e=>e.id),['squat','wall','bridge','biceps']);
 const e=libraryExercise('squat');e.aliases.push('fixture mutation');assert.ok(!libraryExercise('squat').aliases.includes('fixture mutation'));
 assert.throws(()=>libraryExercise('unknown'));
});
test('Library combines accent-insensitive aliases, region, equipment, technical requirement and exact prescribed subset',()=>{
 const f=(query:string)=>({...defaultExerciseFilters,query});
 assert.deepEqual(filterExerciseLibrary(f('gEMEOS')).map(e=>e.id),['calf']);
 assert.deepEqual(filterExerciseLibrary(f('chair squat')).map(e=>e.id),['squat']);
 assert.deepEqual(filterExerciseLibrary({...defaultExerciseFilters,region:'lower',equipment:'free',skill:'loaded'}).map(e=>e.id),['goblet-squat','rdl']);
 assert.deepEqual(filterExerciseLibrary({...defaultExerciseFilters,equipment:'machine'}).map(e=>e.id),['lat-pulldown']);
 assert.deepEqual(filterExerciseLibrary(f('goblet'),['squat','wall']),[]);
 assert.deepEqual(filterExerciseLibrary(defaultExerciseFilters,['wall','wall','squat']).map(e=>e.id),['squat','wall']);
 assert.deepEqual(filterExerciseLibrary(defaultExerciseFilters,[]),[]);
 assert.throws(()=>filterExerciseLibrary(defaultExerciseFilters,['unknown']));
 assert.throws(()=>filterExerciseLibrary(f('x'.repeat(161))));
});
test('Library alternatives never carry loads or targets between movements',()=>{
 const p={...changeExercise(newPosition('fixture'),'wall'),min:'10',max:'15',rir:'3'};
 const alt=libraryExercise('wall').alternatives[0];assert.equal(alt.exercise.id,'bench-press');assert.equal(alt.transferTargets,false);
 const replaced=changeExercise(p,alt.exercise.id);
 assert.deepEqual([replaced.min,replaced.max,replaced.loadKg,replaced.rir],['','','','']);assert.equal(p.min,'10');
});
