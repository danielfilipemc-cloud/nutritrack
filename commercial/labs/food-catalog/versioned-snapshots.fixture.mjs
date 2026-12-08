import {normalizeFoundationFood} from './catalog.mjs';
import {freezeFoodRecord,freezeRecipe} from './versioned-snapshots.mjs';
const sha='a'.repeat(64);
export const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
export function syntheticFood(protein=10){
 const food=normalizeFoundationFood({fdcId:123,dataType:'Foundation',description:'Synthetic fixture only',foodNutrients:[{nutrient:{id:1003,name:'Protein',unitName:'G'},amount:protein},{nutrient:{id:1004,name:'Fat',unitName:'G'},amount:0},{nutrient:{id:1005,name:'Carbohydrate, by difference',unitName:'G'},amount:20}],foodPortions:[{id:101,amount:2,gramWeight:150,measureUnit:{name:'piece'}}]},sha);
 return freezeFoodRecord({...food,preparation:'raw'});
}
export function syntheticInput(snapshot,overrides={}){
 return {organizationId:id(10),clientId:id(100),recipeId:id(9000),revision:1,parentSha:null,title:'Receita fictícia',ingredients:[{id:'one',foodSnapshotSha:snapshot.sha256,quantity:{kind:'source-portion',portionId:101,count:1},treatment:'unchanged',method:null,profileCode:null,acceptGroupEstimate:false}],finished:null,distribution:'homogeneous-assumption',serving:{kind:'equal-share',count:3},...overrides};
}
