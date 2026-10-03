// Compose historical numeric evidence with exactly identified host-only fixes.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url)),digest=value=>createHash('sha256').update(value).digest('hex');
const reportFile=new URL('nominal12000-acquired.json',import.meta.url),report=JSON.parse(await readFile(reportFile,'utf8'));
if(!report.sourcesUnchanged||!report.runtimes.some(r=>r.count===12000&&r.steps===600&&r.ok))throw Error('Acquired frozen nominal evidence required');
const changed=[],currentHashes={};
for(const [file,hash] of Object.entries(report.sourceHashesBefore))if(file.startsWith('src/')){
 const current=digest(await readFile(root+file));currentHashes[file]=current;if(current!==hash)changed.push(file);
}
if(changed.sort().join(',')!=='src/fluidMaterialGpu3d.ts,src/sim3d.ts')throw Error('Unexpected product changes: '+changed.join(','));
const sim=await readFile(root+'src/sim3d.ts','utf8'),addition=",vccCalc:'kVCCCalc',vccApply:'kVCCApply'";
if(sim.split(addition).length!==2)throw Error('Alias transform not unique');
const oldSim=sim.replace(addition,'');
const owner=await readFile(root+'src/fluidMaterialGpu3d.ts','utf8');
const updated=`      const words=new Uint32Array(r.diagnosticStage.getMappedRange().slice(0));if(words[2]!==this.epoch)throw new MaterialError('stale');
      if(words[1])this.fault=true;
      // A terminal pass deliberately leaves its journal revision unpublished.
      if(!this.fault&&words[3]!==this.submittedRevision)throw new MaterialError('stale');if(!this.fault)this.executedRevision=this.submittedRevision;return words;`;
const original=`      const words=new Uint32Array(r.diagnosticStage.getMappedRange().slice(0));if(words[1])this.fault=true;
      if(words[2]!==this.epoch||words[3]!==this.submittedRevision)throw new MaterialError('stale');if(!this.fault)this.executedRevision=this.submittedRevision;return words;`;
if(owner.split(updated).length!==2)throw Error('Diagnostic transform not unique');
const oldOwner=owner.replace(updated,original);
if(digest(oldSim)!==report.sourceHashesBefore['src/sim3d.ts']||digest(oldOwner)!==report.sourceHashesBefore['src/fluidMaterialGpu3d.ts'])throw Error('Reconstructed historical source hash mismatch');
await writeFile(new URL('source-material-before-diagnostic-priority.txt',import.meta.url),oldOwner);
const proof={ok:true,reference:'nominal12000-acquired.json',referenceReportSha256:digest(await readFile(reportFile)),productFileCount:Object.keys(currentHashes).length,
 changedProductFiles:changed,transforms:[{file:'src/sim3d.ts',onlyChange:addition,reconstructedSha256:digest(oldSim)},{file:'src/fluidMaterialGpu3d.ts',onlyChange:'payload epoch before fault latch; revision check only while healthy; no executed revision advance after fault',reconstructedSha256:digest(oldOwner)}],
 allOtherProductFilesByteIdentical:true,currentHashes,scope:'WGSL, physics, transport, allocations and healthy diagnostic behavior unchanged. Historical numeric runs keep their historical hashes.'};
await writeFile(new URL('diagnostic-source-provenance.json',import.meta.url),JSON.stringify(proof,null,2)+'\n');
console.log(JSON.stringify({ok:true,productFileCount:proof.productFileCount,changedProductFiles:changed,transforms:proof.transforms}));
