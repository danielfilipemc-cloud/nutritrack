import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
test('AURA Motion: standalone synthetic regression suite',()=>{execFileSync(process.execPath,['--test',resolve('labs/aura-motion/engine.test.mjs'),resolve('labs/aura-motion/equipment.test.mjs')],{stdio:'pipe'});});
