// Exact source equality proof for composing the acquired 600-step result.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const report=JSON.parse(await readFile(new URL('nominal12000-acquired.json',import.meta.url),'utf8'));
if(!report.sourcesUnchanged||!report.runtimes.some(r=>r.count===12000&&r.steps===600&&r.ok))throw Error('Frozen acquired 12k/600 runtime required');
const digest=value=>createHash('sha256').update(value).digest('hex');
const changed=[],currentHashes={};
for(const [file,hash] of Object.entries(report.sourceHashesBefore))if(file.startsWith('src/')){
 const data=await readFile(root+file),current=digest(data);currentHashes[file]=current;if(current!==hash)changed.push(file);
}
if(changed.length!==1||changed[0]!=='src/sim3d.ts')throw Error('Unexpected product changes since acquired runtime: '+changed.join(','));
const current=await readFile(root+'src/sim3d.ts','utf8'),addition=",vccCalc:'kVCCCalc',vccApply:'kVCCApply'";
if(current.split(addition).length!==2)throw Error('Alias addition must occur exactly once');
const reconstructed=current.replace(addition,'');
if(digest(reconstructed)!==report.sourceHashesBefore['src/sim3d.ts'])throw Error('Reconstructed Sim differs from acquired source');
await writeFile(new URL('source-sim3d-before-alias.txt',import.meta.url),reconstructed);
const proof={ok:true,reference:'nominal12000-acquired.json',referenceReportSha256:digest(await readFile(new URL('nominal12000-acquired.json',import.meta.url))),
 productFileCount:Object.keys(currentHashes).length,changedProductFiles:changed,onlyChange:addition,
 sourceSimBefore:report.sourceHashesBefore['src/sim3d.ts'],sourceSimCurrent:digest(current),reconstructedSourceFile:'source-sim3d-before-alias.txt',reconstructedSourceSha256:digest(reconstructed),
 allOtherProductFilesByteIdentical:true,currentHashes,scope:'Only candidate pipeline name resolution changed. Historical 600 steps retain their original whole-Sim hash; no reattribution or replay.'};
await writeFile(new URL('alias-source-provenance.json',import.meta.url),JSON.stringify(proof,null,2)+'\n');
console.log(JSON.stringify({ok:proof.ok,productFileCount:proof.productFileCount,changedProductFiles:changed,sourceSimBefore:proof.sourceSimBefore,sourceSimCurrent:proof.sourceSimCurrent}));
