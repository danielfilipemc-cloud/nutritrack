/** Frozen-recipe rehearsal: exact SQL order and synthetic plans. Disposable local databases only. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
export const recipeSqlSources=[
 ['prepared/20261028160819_nutrition_documents_native.sql','8cb9a2eede38f1d741fcff327ceb1ea0c28de8d1'],
 ['review/nutrition-new-meal-mass.sql','6145534693dba8b6cb3973cbbc3104129d852b21'],
 ['review/nutrition-new-document-mass.sql','fb7f11cae8057761154e3ce1f8bdb440b9d85fab'],
 ['review/nutrition-personal-frozen-recipes-v2.sql','2857f350ae22226fea91d7610135b5f5247b6cc4'],
] as const;
export const sha256Lf=(text:string)=>createHash('sha256').update(text.replace(/\r\n/g,'\n')).digest('hex');
/** Same Git blob identities as tests/b2b-installation.test.ts; offers are deliberately out of scope here. */
export async function recipeSqlBundle(){
 return Promise.all(recipeSqlSources.map(async([name,blob])=>{
  const sql=(await readFile(new URL('../supabase/'+name,import.meta.url),'utf8')).replace(/\r\n/g,'\n'),bytes=Buffer.from(sql,'utf8');
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),blob,name+' blob identity');
  return {name,sql,sha256:sha256Lf(sql)};
 }));
}
const food=(label:string,amount:number,calories:number)=>({label,source:'manual' as const,quantity:{amount,unit:'g' as const},composition:{contractVersion:1 as const,basis:{amount:100 as const,unit:'g' as const},nutrients:{calories,protein:10,carbs:15,fat:0}}});
export const manualDish=(amount=150)=>({source:'manual' as const,items:[food('Synthetic manual food',amount,100)]});
export const recipeDish=(ids:{recipe:string},title='Synthetic frozen stew',revision=3)=>({source:'recipe' as const,recipeId:ids.recipe,revision,snapshot:{title,notes:'Synthetic preparation: rest ten minutes, no added salt',items:[food('Synthetic lentils',200,120),food('Synthetic carrots',50,40)]}});
/** 150 g manual + frozen recipe as a main dish + a second frozen recipe as an alternative. */
export function recipePlan(ids:{manual:string;frozen:string;alternative:string;recipe:string;secondRecipe:string}){
 return {title:'Synthetic plan with frozen recipes',notes:null,meals:[
  {id:ids.manual,label:'Synthetic manual meal',time:'09:00',primary:manualDish(),alternatives:[{id:ids.alternative,label:'Synthetic frozen option',dish:recipeDish({recipe:ids.secondRecipe},'Synthetic frozen soup',1)}]},
  {id:ids.frozen,label:'Synthetic recipe meal',time:'13:00',primary:recipeDish(ids),alternatives:[]},
 ]};
}
