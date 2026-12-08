export type PreviewFood={id:number;label:string};
export type PreviewMethod={id:string;label:string;supported:boolean};
export type PreviewMetric={id:number;label:string;unit:string;initial:number|null;retained:number|null;factorPercent:number|null};
export type PreviewResult={status:'estimate'|'confirmation-required'|'unsupported';source:{foodId:number;description:string;url:string;inputSha256:string};metrics:PreviewMetric[];profile:{code:string;page:number;version:string;url:string}|null};
export const previewFoods:readonly PreviewFood[];
export function previewMethods(foodId:number):PreviewMethod[];
export function preparationPreview(input:{foodId:number;method:string;grams:number;acceptGroupEstimate:boolean}):PreviewResult;
export function verifyPreviewSource(catalog:unknown):{foods:number;components:number;checks:number};

export type DirectoryFood={id:number;name:string;description:string;preparation:string;url:string;canPreview:boolean};
export function searchFoodDirectory(query:string):DirectoryFood[];
export function verifyFoodDirectory(catalog:unknown):{verified:number};
