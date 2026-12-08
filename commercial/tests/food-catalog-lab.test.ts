import test from 'node:test';import {execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
test('food catalog, recipe preparation, published retention and versioned snapshots preserve source definitions',()=>{
 execFileSync(process.execPath,['--test',...['catalog.test.mjs','catalog-pt.test.mjs','recipe-preparation.test.mjs','retention-usda.test.mjs','preparation-preview.test.mjs','versioned-snapshots.test.mjs','versioned-plan-diary.test.mjs'].map(name=>fileURLToPath(new URL('../labs/food-catalog/'+name,import.meta.url)))],{stdio:'pipe',timeout:30000});
});
