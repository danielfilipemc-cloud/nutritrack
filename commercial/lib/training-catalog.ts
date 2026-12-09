/** Original, versioned movement descriptions. No prescription or video inference. */
export const trainingCatalogVersion='aura-training-2026-12-09-v1' as const;
export type TrainingMode='reps'|'seconds';
type Exercise={id:string;name:string;equipment:string;pattern:string;modes:readonly TrainingMode[];sides:readonly ('total'|'per-side')[];load:'external-total-kg'|'unquantified';};
export const trainingExercises:readonly Exercise[]=[
 {id:'squat',name:'Agachamento ao banco',equipment:'Banco',pattern:'Agachamento',modes:['reps'],sides:['total'],load:'external-total-kg'},
 {id:'row',name:'Remada com elástico',equipment:'Elástico',pattern:'Tração horizontal',modes:['reps'],sides:['total'],load:'unquantified'},
 {id:'wall',name:'Flexão na parede',equipment:'Parede',pattern:'Empurrar horizontal',modes:['reps'],sides:['total'],load:'unquantified'},
 {id:'step',name:'Subida de degrau',equipment:'Degrau',pattern:'Subida unilateral',modes:['reps'],sides:['total','per-side'],load:'external-total-kg'},
 {id:'calf',name:'Elevação de calcanhares',equipment:'Apoio',pattern:'Flexão plantar',modes:['reps'],sides:['total','per-side'],load:'external-total-kg'},
 {id:'march',name:'Marcha no lugar',equipment:'Sem material',pattern:'Locomoção',modes:['seconds'],sides:['total'],load:'unquantified'},
 {id:'bridge',name:'Ponte de glúteos',equipment:'Tapete',pattern:'Extensão da anca',modes:['reps','seconds'],sides:['total'],load:'external-total-kg'},
 {id:'bird',name:'Bird dog',equipment:'Tapete',pattern:'Controlo do tronco',modes:['reps','seconds'],sides:['total','per-side'],load:'unquantified'},
 {id:'biceps',name:'Curl de bíceps com halteres',equipment:'Halteres',pattern:'Flexão do cotovelo',modes:['reps'],sides:['total','per-side'],load:'external-total-kg'},
 {id:'overhead',name:'Press de ombros sentado',equipment:'Cadeira e halteres',pattern:'Empurrar vertical',modes:['reps'],sides:['total'],load:'external-total-kg'},
 {id:'hip',name:'Abdução da anca em pé',equipment:'Apoio estável',pattern:'Abdução da anca',modes:['reps'],sides:['total','per-side'],load:'unquantified'},
 {id:'lunge',name:'Afundo à frente',equipment:'Espaço livre',pattern:'Afundo',modes:['reps'],sides:['total','per-side'],load:'external-total-kg'},
 {id:'goblet-squat',name:'Agachamento goblet',equipment:'Halter ou kettlebell',pattern:'Agachamento',modes:['reps'],sides:['total'],load:'external-total-kg'},
 {id:'rdl',name:'Peso morto romeno',equipment:'Barra ou halteres',pattern:'Dobradiça da anca',modes:['reps'],sides:['total'],load:'external-total-kg'},
 {id:'bench-press',name:'Supino com barra',equipment:'Banco e barra',pattern:'Empurrar horizontal',modes:['reps'],sides:['total'],load:'external-total-kg'},
 {id:'lat-pulldown',name:'Puxada vertical na polia',equipment:'Polia',pattern:'Tração vertical',modes:['reps'],sides:['total'],load:'unquantified'},
] as const;
export function trainingExercise(id:string){const e=trainingExercises.find(e=>e.id===id);if(!e)throw new RangeError('Exercício fora do catálogo desta versão.');return e;}
