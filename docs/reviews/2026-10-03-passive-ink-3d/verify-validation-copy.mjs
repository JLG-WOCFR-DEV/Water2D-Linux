// Read-only equality proof for the exact tree used by the software job.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const copy=(process.argv[2]||'/private/tmp/water2d-m4-validation').replace(/\/$/,'')+'/';
const validationJob=process.argv[3];if(!validationJob)throw Error('Pass completed Portly software job ID');
async function list(relative){const out=[];for(const e of await readdir(root+relative,{withFileTypes:true})){const p=relative+'/'+e.name;if(e.isDirectory())out.push(...await list(p));else if(e.isFile())out.push(p);}return out;}
const diagnosticInputs=(await list('docs')).filter(file=>/\.(?:mjs|js|ts|tsx|jsx|html)$/.test(file));
const files=[...await list('src'),...await list('tests'),...await list('scripts'),...await list('public'),...await list('.github'),...diagnosticInputs,
 'package.json','package-lock.json','eslint.config.js','tsconfig.json','vite.config.ts','vitest.config.ts','index.html','LICENSE','docs/reviews/2026-09-13-w0/lift-state.json'].sort();
const hashes={},mismatches=[];for(const file of files){const [a,b]=await Promise.all([readFile(root+file),readFile(copy+file)]);
 const original=createHash('sha256').update(a).digest('hex'),frozen=createHash('sha256').update(b).digest('hex');hashes[file]=original;if(original!==frozen)mismatches.push(file);}
const result={ok:mismatches.length===0,validationJob,projectRoot:root,copyRoot:copy,fileCount:files.length,mismatches,hashes,
 scope:'Source/config/test/script/public/workflow, diagnostic code scanned by lint, and physical fixture byte equality. Portly wait supplies real software exit status.'};
await writeFile(new URL('software-copy-proof.json',import.meta.url),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({ok:result.ok,validationJob,fileCount:files.length,mismatches}));process.exitCode=result.ok?0:1;
