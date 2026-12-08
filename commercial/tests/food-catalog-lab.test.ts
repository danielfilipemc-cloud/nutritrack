import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('food catalog, recipe preparation and published retention preserve definitions and assumptions',()=>{
 execFileSync(process.execPath,['--test',...['catalog.test.mjs','catalog-pt.test.mjs','recipe-preparation.test.mjs','retention-usda.test.mjs','preparation-preview.test.mjs'].map(name=>fileURLToPath(new URL('../labs/food-catalog/'+name,import.meta.url)))],{stdio:'pipe',timeout:30000});
});
