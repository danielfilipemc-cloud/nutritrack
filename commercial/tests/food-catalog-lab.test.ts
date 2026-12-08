import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('food catalog candidate preserves source definitions and explicit mass semantics',()=>{
 execFileSync(process.execPath,['--test',fileURLToPath(new URL('../labs/food-catalog/catalog.test.mjs',import.meta.url))],{stdio:'pipe',timeout:30000});
});
