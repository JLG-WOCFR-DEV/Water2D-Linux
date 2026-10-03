import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const directory=fileURLToPath(new URL('.',import.meta.url)),root=fileURLToPath(new URL('../../../',import.meta.url));
const sha=data=>createHash('sha256').update(data).digest('hex');
async function files(folder){const result=[];for(const entry of await readdir(folder,{withFileTypes:true})){const path=folder+'/'+entry.name;
 if(entry.isDirectory())result.push(...await files(path));else if(/\.(ts|wgsl|mjs|html)$/.test(entry.name))result.push(path);}return result.sort();}
const hashes={};for(const path of [...await files(root+'src'),...await files(root+'tests')])hashes[path.slice(root.length)]=sha(await readFile(path));
const previous=JSON.parse(await readFile(root+'docs/reviews/2026-10-03-passive-ink-3d/final-evidence.json','utf8'));
for(const [path,expected] of Object.entries(previous.productHashes))if(hashes[path]!==expected)throw Error('M4 source changed before M5 baseline: '+path);
const head=execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
if(head!=='4a0beb182b86448f203e3f37dde43f171a73e36c')throw Error('Unexpected M5 starting commit');
const protectedFiles=['src/shaders/3d/kernels.ts','src/wgslComp.ts','src/inkDiffusion2d.ts','src/inkDiffusionGpu2d.ts',
 'src/opticalWorldGeometry.ts','src/opticalWorldGeometryWgsl.ts','src/opticalWorldTransport.ts'];
const report={ok:true,createdAt:new Date().toISOString(),head,scope:'M5 starting sources and tests only. No new software or GPU campaign is claimed.',
 productFiles:Object.keys(previous.productHashes).length,sourceAndTestFiles:Object.keys(hashes).length,m4ProductIdentical:true,
 protectedFiles:Object.fromEntries(protectedFiles.map(path=>[path,hashes[path]])),hashes};
await writeFile(directory+'baseline-product-hashes.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({ok:true,head,productFiles:report.productFiles,sourceAndTestFiles:report.sourceAndTestFiles,m4ProductIdentical:true}));
