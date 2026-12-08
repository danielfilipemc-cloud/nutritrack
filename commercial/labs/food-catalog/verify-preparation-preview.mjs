import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';
import {importFoundation} from './catalog.mjs';import {verifyPreviewSource} from './preparation-preview.mjs';
const bytes=await readFile(process.argv[2]);const catalog=importFoundation(JSON.parse(bytes.toString('utf8')),createHash('sha256').update(bytes).digest('hex'));
console.log(JSON.stringify({sourceProjectionVerified:verifyPreviewSource(catalog)}));
