import {trainingExercises,trainingExercise,trainingCatalogVersion} from './training-catalog';
import {exerciseGuide,exerciseAlternatives,searchTrainingExercises} from './training-guidance';
export const exerciseLibraryVersion='aura-library-2026-12-10-v1' as const;
export const exerciseRegions={lower:'Membros inferiores',upper:'Membros superiores',trunk:'Tronco',whole:'Corpo inteiro'} as const;
export const equipmentGroups={support:'Banco, parede ou apoio',elastic:'Elástico',mat:'Tapete',free:'Pesos livres',machine:'Máquina ou polia',none:'Sem material'} as const;
export const skillGroups={stable:'Apoio ou movimento simples',coordination:'Coordenação e equilíbrio',loaded:'Gestão de carga e técnica'} as const;
export type Region=keyof typeof exerciseRegions;
export type EquipmentGroup=keyof typeof equipmentGroups;
export type SkillGroup=keyof typeof skillGroups;
type Metadata={regions:readonly Region[];equipmentGroup:EquipmentGroup;skill:SkillGroup;aliases:readonly string[];visual:'squat'|'wall'|'bridge'|'biceps'|null};
// Descriptive editorial tags, NOT suitability, clinical risk or difficulty ratings.
// The existing immutable prescription catalog remains unchanged.
const metadata:Record<string,Metadata>={
 squat:{regions:['lower'],equipmentGroup:'support',skill:'stable',aliases:['sentar e levantar','chair squat'],visual:'squat'},
 row:{regions:['upper'],equipmentGroup:'elastic',skill:'stable',aliases:['remada','band row','costas'],visual:null},
 wall:{regions:['upper'],equipmentGroup:'support',skill:'stable',aliases:['flexão','wall push-up','peito'],visual:'wall'},
 step:{regions:['lower'],equipmentGroup:'support',skill:'coordination',aliases:['step-up','subida','pernas'],visual:null},
 calf:{regions:['lower'],equipmentGroup:'support',skill:'stable',aliases:['gémeos','panturrilha','calf raise'],visual:null},
 march:{regions:['whole','lower'],equipmentGroup:'none',skill:'coordination',aliases:['marcha','march in place'],visual:null},
 bridge:{regions:['lower','trunk'],equipmentGroup:'mat',skill:'stable',aliases:['ponte','glute bridge','glúteos'],visual:'bridge'},
 bird:{regions:['trunk','whole'],equipmentGroup:'mat',skill:'coordination',aliases:['bird dog','quadrupedia','core'],visual:null},
 biceps:{regions:['upper'],equipmentGroup:'free',skill:'stable',aliases:['curl','braços','bicep curl'],visual:'biceps'},
 overhead:{regions:['upper'],equipmentGroup:'free',skill:'loaded',aliases:['press militar','shoulder press','ombros'],visual:null},
 hip:{regions:['lower'],equipmentGroup:'support',skill:'coordination',aliases:['abdução','hip abduction'],visual:null},
 lunge:{regions:['lower'],equipmentGroup:'none',skill:'coordination',aliases:['lunge','passada'],visual:null},
 'goblet-squat':{regions:['lower'],equipmentGroup:'free',skill:'loaded',aliases:['goblet squat','agachamento'],visual:null},
 rdl:{regions:['lower','trunk'],equipmentGroup:'free',skill:'loaded',aliases:['rdl','romanian deadlift','peso morto','posterior'],visual:null},
 'bench-press':{regions:['upper'],equipmentGroup:'free',skill:'loaded',aliases:['bench press','supino','peito'],visual:null},
 'lat-pulldown':{regions:['upper'],equipmentGroup:'machine',skill:'loaded',aliases:['lat pulldown','puxada','costas'],visual:null}
};
export type ExerciseFilters={query:string;region:Region|'';equipment:EquipmentGroup|'';skill:SkillGroup|''};
export const defaultExerciseFilters:ExerciseFilters={query:'',region:'',equipmentGroup:'',skill:''};
const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function libraryExercise(id:string){
 const e=trainingExercise(id),m=metadata[id];if(!m)throw new RangeError('Ficha de biblioteca indisponível.');
 return {...e,...m,regions:[...m.regions],aliases:[...m.aliases],guide:exerciseGuide(id),alternatives:exerciseAlternatives(id),libraryVersion:exerciseLibraryVersion,catalogVersion:trainingCatalogVersion};
}
export function filterExerciseLibrary(filters:ExerciseFilters,allowedIds?:readonly string[]){
 if(typeof filters.query!=='string'||filters.query.length>160||filters.region!==''&&!Object.hasOwn(exerciseRegions,filters.region)||filters.equipment!==''&&!Object.hasOwn(equipmentGroups,filters.equipment)||filters.skill!==''&&!Object.hasOwn(skillGroups,filters.skill))throw new RangeError('Filtros inválidos.');
 const allowed=allowedIds===undefined?null:new Set(allowedIds.map(id=>trainingExercise(id).id));
 const tokens=norm(filters.query).split(/\s+/).filter(Boolean);
 return trainingExercises.filter(e=>!allowed||allowed.has(e.id)).map(e=>libraryExercise(e.id)).filter(e=>{
  const hay=norm([e.name,e.equipment,e.pattern,...e.guide.muscles,...e.aliases,...e.regions.map(r=>exerciseRegions[r]),equipmentGroups[e.equipmentGroup],skillGroups[e.skill]].join(' '));
  return (!filters.region||e.regions.includes(filters.region))&&(!filters.equipment||e.equipmentGroup===filters.equipment)&&(!filters.skill||e.skill===filters.skill)&&tokens.every(t=>hay.includes(t)||searchTrainingExercises(t).some(x=>x.id===e.id));
 });
}
