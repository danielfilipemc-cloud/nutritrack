import {trainingExercises,trainingExercise,trainingCatalogVersion} from './training-catalog';
export const exerciseGuideVersion='aura-guide-2026-12-09-v1' as const;
export const exerciseReferences={
 anatomy:'https://openstax.org/books/anatomy-and-physiology-2e/pages/9-5-types-of-body-movements',
 lower:'https://openstax.org/books/anatomy-and-physiology-2e/pages/11-6-appendicular-muscles-of-the-pelvic-girdle-and-lower-limbs',
 muscles:'https://openstax.org/books/anatomy-and-physiology/pages/11-1-interactions-of-skeletal-muscles-their-fascicle-arrangement-and-their-lever-systems',
 exercises:'https://www.nasm.org/resource-center/exercise-library',
 prescription:'https://pubmed.ncbi.nlm.nih.gov/41843416/',
 variation:'https://pubmed.ncbi.nlm.nih.gov/35438660/'
} as const;
type Guide={actions:string;muscles:readonly string[];setup:string;cue:string;variables:string;references:readonly (keyof typeof exerciseReferences)[]};
const guides:Record<string,Guide>={
 squat:{actions:'Flexão e extensão da anca e do joelho; movimento do tornozelo.',muscles:['Quadríceps','Grande glúteo'],setup:'Banco estável, espaço livre e pés apoiados.',cue:'Aproxima-te do banco de forma controlada e regressa à posição inicial, dentro da amplitude definida.',variables:'Altura do banco, posição dos pés, amplitude e eventual carga externa.',references:['anatomy','lower','exercises']},
 row:{actions:'Flexão do cotovelo, extensão do ombro e movimento escapular.',muscles:['Grande dorsal','Romboides','Trapézio','Flexores do cotovelo'],setup:'Elástico em bom estado e fixação apropriada.',cue:'Puxa as mãos em direção ao tronco e controla o regresso, sem depender de um balanço.',variables:'Elástico, comprimento inicial e direção da tração; a tensão varia durante o movimento.',references:['anatomy','muscles','exercises']},
 wall:{actions:'Flexão e extensão do cotovelo; adução horizontal do ombro.',muscles:['Grande peitoral','Tríceps braquial','Deltoide anterior'],setup:'Parede firme, mãos apoiadas e chão estável.',cue:'Aproxima o corpo da parede com controlo e afasta-o novamente.',variables:'Distância à parede, altura das mãos e amplitude; carga corporal não quantificada.',references:['anatomy','muscles','exercises']},
 step:{actions:'Extensão da anca e do joelho do membro de apoio durante a subida.',muscles:['Quadríceps','Grande glúteo'],setup:'Degrau estável, com espaço para subir e descer.',cue:'Coloca o pé de apoio no degrau e controla a subida e a descida.',variables:'Altura do degrau, apoio adicional, lado e eventual carga.',references:['anatomy','lower','exercises']},
 calf:{actions:'Flexão plantar do tornozelo.',muscles:['Gastrocnémio','Sóleo'],setup:'Superfície firme e apoio estável.',cue:'Eleva os calcanhares e baixa-os de forma controlada.',variables:'Posição do joelho, apoio, amplitude e lado.',references:['anatomy','lower']},
 march:{actions:'Flexão e extensão alternada da anca e joelho.',muscles:['Flexores da anca','Quadríceps','Glúteos'],setup:'Espaço livre, apoio disponível se necessário.',cue:'Alterna os apoios ao ritmo definido para a sessão.',variables:'Ritmo, altura da elevação e apoio; duração não mede intensidade.',references:['anatomy','lower']},
 bridge:{actions:'Extensão da anca com apoio dos pés.',muscles:['Grande glúteo','Isquiotibiais'],setup:'Tapete, joelhos dobrados e pés apoiados.',cue:'Eleva a bacia e regressa com controlo, mantendo a amplitude acordada.',variables:'Distância dos pés, amplitude, duração ou repetições e eventual carga.',references:['lower','exercises']},
 bird:{actions:'Extensão da anca e elevação do braço oposto, com controlo do tronco.',muscles:['Grande glúteo','Eretores da coluna','Multífidos','Abdominais'],setup:'Quatro apoios num tapete estável.',cue:'Estende um braço e a perna oposta, regressando aos apoios antes de alternar.',variables:'Amplitude, número de apoios, lado e duração.',references:['anatomy','exercises']},
 biceps:{actions:'Flexão do cotovelo.',muscles:['Bíceps braquial','Braquial','Braquiorradial'],setup:'Halteres adequados e espaço livre.',cue:'Flete o cotovelo e controla a descida sem usar o balanço como impulso.',variables:'Preensão, execução alternada ou simultânea, lado e carga total externa registada.',references:['muscles','exercises']},
 overhead:{actions:'Elevação do braço e extensão do cotovelo; rotação superior da escápula.',muscles:['Deltoide','Tríceps braquial','Trapézio','Serrátil anterior'],setup:'Cadeira estável e halteres definidos.',cue:'Eleva os halteres a partir da posição junto aos ombros e regressa de forma controlada.',variables:'Encosto, preensão, amplitude e carga.',references:['anatomy','muscles']},
 hip:{actions:'Abdução da anca.',muscles:['Médio glúteo','Pequeno glúteo','Tensor da fáscia lata'],setup:'Apoio firme e espaço lateral.',cue:'Afasta uma perna lateralmente e regressa sem usar um impulso do tronco.',variables:'Apoio, amplitude e lado; resistência adicional não quantificada nesta ficha.',references:['anatomy','lower']},
 lunge:{actions:'Flexão e extensão da anca e do joelho, com apoio assimétrico.',muscles:['Quadríceps','Grande glúteo'],setup:'Chão estável e espaço para a passada.',cue:'Dá a passada e controla a descida e o regresso dentro da amplitude definida.',variables:'Comprimento da passada, apoio, amplitude, lado e carga.',references:['lower','exercises']},
 'goblet-squat':{actions:'Flexão e extensão da anca e do joelho; movimento do tornozelo.',muscles:['Quadríceps','Grande glúteo'],setup:'Halter ou kettlebell seguro junto ao tronco.',cue:'Desce e sobe com controlo, mantendo a carga junto ao corpo.',variables:'Amplitude, posição dos pés e posição da carga.',references:['lower','exercises']},
 rdl:{actions:'Flexão e extensão da anca com variação relativamente pequena da flexão do joelho.',muscles:['Isquiotibiais','Grande glúteo','Eretores da coluna'],setup:'Barra ou halteres e área livre.',cue:'Leva a anca para trás, mantendo a carga perto do corpo e regressa com controlo.',variables:'Barra ou halteres, amplitude, flexão do joelho e carga.',references:['lower','exercises']},
 'bench-press':{actions:'Adução horizontal do ombro e extensão do cotovelo.',muscles:['Grande peitoral','Tríceps braquial','Deltoide anterior'],setup:'Banco e suportes estáveis, com meios de segurança adequados à carga.',cue:'Controla a descida da barra e o regresso conforme o percurso definido pelo profissional.',variables:'Preensão, amplitude, inclinação do banco e carga; não testar máximos por esta ficha.',references:['anatomy','muscles','exercises']},
 'lat-pulldown':{actions:'Adução ou extensão do ombro e flexão do cotovelo.',muscles:['Grande dorsal','Flexores do cotovelo','Músculos escapulares'],setup:'Polia, assento e apoio das pernas ajustados.',cue:'Puxa a pega para a frente do tronco e controla a subida.',variables:'Pega, percurso, posição e relação de transmissão da polia; a massa indicada não é a força nas mãos.',references:['anatomy','muscles','exercises']}
};
export function exerciseGuide(id:string){trainingExercise(id);const g=guides[id];if(!g)throw new RangeError('Ficha de exercício indisponível.');return {...g,muscles:[...g.muscles],references:g.references.map(key=>({key,url:exerciseReferences[key]})),catalogVersion:trainingCatalogVersion,guideVersion:exerciseGuideVersion};}
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function searchTrainingExercises(query:string){
 const tokens=normalize(query).split(/\s+/).filter(Boolean);
 return trainingExercises.filter(e=>{const g=exerciseGuide(e.id),hay=normalize([e.name,e.equipment,e.pattern,...g.muscles].join(' '));return tokens.every(t=>hay.includes(t));});
}
// Explicit, editorial comparison pairs. Similar movement demands do not imply
// equal stimulus, transferable load, clinical suitability or a safer alternative.
const pairs:readonly [string,string,string][]=[
 ['squat','goblet-squat','Padrão de agachamento semelhante; o banco e a posição da carga alteram a tarefa.'],
 ['step','lunge','Ambos envolvem apoio assimétrico; altura, passada e equilíbrio são diferentes.'],
 ['wall','bench-press','Ambos envolvem empurrar; a orientação do corpo e o modo de resistência são diferentes.'],
 ['bridge','rdl','Ambos envolvem extensão da anca; apoio, amplitude e exigência de estabilização são diferentes.']
];
export function exerciseAlternatives(id:string){trainingExercise(id);return pairs.filter(p=>p[0]===id||p[1]===id).map(([a,b,reason])=>({exercise:trainingExercise(a===id?b:a),reason,transferTargets:false as const}));}
