import type {DocumentVersion} from './nutrition-document-persistence';
export type DocumentFilter='all'|'draft'|'available'|'withdrawn';
export type LoadedDocument={current:DocumentVersion;published:DocumentVersion|null};
const fold=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-PT').trim();
const matches=(titles:string[],query:string)=>{const terms=fold(query).split(/\s+/).filter(Boolean);return titles.some(title=>{const normalized=fold(title);return terms.every(t=>normalized.includes(t));});};
/** Only the supplied authorized page(s); never an exhaustive search. */
export function filterLoadedDocuments<T extends LoadedDocument>(rows:readonly T[],query:string,status:DocumentFilter):T[]{
 return rows.filter(r=>(status==='all'||status==='draft'&&r.current.status==='draft'||status==='available'&&r.published!==null||status==='withdrawn'&&r.current.status==='withdrawn')&&matches([r.current.body.title,...(r.published?[r.published.body.title]:[])],query));
}
export const recipeVersionKey=(r:DocumentVersion)=>r.documentId+':'+r.revision;
/** Keep the exact existing choice visible even if it is filtered out.
 * Never choose a different recipe or revision, including a newer publication. */
export function filterRecipeChoices(recipes:readonly DocumentVersion[],query:string,selected:string){
 const published=recipes.filter(r=>r.kind==='recipe'&&r.status==='published');
 return {visible:published.filter(r=>recipeVersionKey(r)===selected||matches([r.body.title],query)),matching:published.filter(r=>matches([r.body.title],query)).length,selectedAvailable:published.some(r=>recipeVersionKey(r)===selected)};
}
