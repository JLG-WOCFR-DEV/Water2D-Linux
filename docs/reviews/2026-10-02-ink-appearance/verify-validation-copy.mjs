// Read-only source equality proof for a software validation performed on a frozen copy.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const copy=(process.argv[2]||'/private/tmp/water2d-m2-validation').replace(/\/$/,'')+'/';
const validationJob=process.argv[3];
if(!validationJob)throw Error('Pass the completed Portly software job ID');
async function list(relative){
  const result=[];
  for(const entry of await readdir(root+relative,{withFileTypes:true})){
    const path=relative+'/'+entry.name;
    if(entry.isDirectory())result.push(...await list(path));
    else if(entry.isFile())result.push(path);
  }
  return result;
}
const files=[...await list('src'),...await list('tests'),...await list('scripts'),...await list('public'),...await list('.github'),
  'package.json','package-lock.json','eslint.config.js','tsconfig.json','vite.config.ts','vitest.config.ts','index.html','LICENSE'].sort();
const hashes={},mismatches=[];
for(const file of files){
  const [original,frozen]=await Promise.all([readFile(root+file),readFile(copy+file)]);
  const a=createHash('sha256').update(original).digest('hex'),b=createHash('sha256').update(frozen).digest('hex');
  hashes[file]=a;if(a!==b)mismatches.push(file);
}
const result={ok:mismatches.length===0,validationJob,projectRoot:root,copyRoot:copy,fileCount:files.length,
  scope:'Source/config/test/script/public/workflow byte equality. Validation exit status must be read separately with portly wait.',mismatches,hashes};
await writeFile(new URL('software-copy-proof.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({ok:result.ok,validationJob,fileCount:files.length,mismatches}));
process.exitCode=result.ok?0:1;
