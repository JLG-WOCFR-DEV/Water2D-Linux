// Read-only provenance verification and selection of already captured native PNGs.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url)),directory=fileURLToPath(new URL('.',import.meta.url));
const assert=(v,m)=>{if(!v)throw Error(m);},sha=b=>createHash('sha256').update(b).digest('hex');
const read=async name=>JSON.parse(await readFile(directory+name,'utf8'));
const [software,gpu,app]=await Promise.all([read('software-copy-proof.json'),read('gpu-result.json'),read('app-result.json')]);
assert(software.ok&&gpu.ok&&app.ok&&gpu.sourcesUnchanged&&app.sourcesUnchanged,'Incomplete final reports');
const checked=[];
for(const [path,expected] of Object.entries(software.hashes).filter(([p])=>!p.startsWith('docs/'))){
 const actual=sha(await readFile(root+path));assert(actual===expected,'Software source changed: '+path);checked.push({path,sha256:actual});
}
const product=checked.filter(v=>v.path.startsWith('src/')&&/\.(ts|wgsl|mjs|html)$/.test(v.path));
for(const {path,sha256} of product){assert(gpu.sourceHashesBefore[path]===sha256&&gpu.sourceHashesAfter[path]===sha256,'GPU product changed: '+path);
 assert(app.sourceBefore[path]===sha256&&app.sourceAfter[path]===sha256,'App product changed: '+path);}
const harness='docs/reviews/2026-10-03-passive-ink-3d/browser-app.mjs',harnessSha=sha(await readFile(root+harness));
assert(harnessSha==='31c87c42611291e83feabd8a6cfe0b033b9bcba6334c5b8a3242e2a5b8445426'&&app.sourceBefore[harness]===harnessSha&&app.sourceAfter[harness]===harnessSha,'App harness differs from targeted lint');
const reportNames=(await readdir(directory)).filter(n=>/^(gpu-result(?:-history-\d+)?|off-bounds-final|bounds-guard-final|nominal12000-acquired|growth-journal-acquired)\.json$/.test(n));
const raw=new Map();
for(const name of reportNames){const report=await read(name);for(const item of report.rawFiles??[]){const old=raw.get(item.file);assert(!old||old.sha256===item.sha256,'Conflicting raw hashes: '+item.file);raw.set(item.file,item);}}
let rawBytes=0;
for(const item of raw.values()){const bytes=await readFile(root+item.file);assert(bytes.length===item.bytes&&sha(bytes)===item.sha256,'Raw archive changed: '+item.file);rawBytes+=bytes.length;}
const selected=new Set(['pbf-600-emission-ui','pbf-600-hybrid-ui','pbf-12000-off','pbf-12000-on','pbf-12000-injected-ui','pbf-12000-after100-water','pbf-12000-growth-paused-water','pbf-12000-emission-ui','pbf-12000-hybrid-ui','pbf-12000-resize','pbf-12000-reset-ui','pbf-12000-latest-ui-reset']);
await mkdir(directory+'images',{recursive:true});const images=[];
for(const source of app.imageFiles){const bytes=await readFile(root+source),name=source.split('/').at(-1).replace(/^app-\d+-/,'').replace(/\.png$/,'');
 const item={source,bytes:bytes.length,sha256:sha(bytes)};if(selected.has(name)){item.selected='images/'+name+'.png';await copyFile(root+source,directory+item.selected);}images.push(item);}
assert(images.length===21&&images.filter(v=>v.selected).length===12,'Native image inventory');
const cases=app.cases.map(c=>({name:c.name,ok:c.ok,initial:c.steps.initial.snapshot.liveCount,offOnChangedBytes:c.steps.initial.offOnChangedBytes,
 controlledAdvance:c.steps.advance.result,live:c.steps.live.snapshot.liveCount,emittedQ:c.steps.emissionAfter.snapshot.ledger.emittedQ,
 growth:c.steps.growth?{oldCAP:c.steps.growth.before.capacity,newCAP:c.steps.growth.after.capacity,epochBefore:c.steps.growth.before.epoch,epochAfter:c.steps.growth.after.epoch}:null,
 captureBudget:c.steps.captureBudget?{allocations:c.steps.captureBudget.allocations,submissions:c.steps.captureBudget.submissions,refusal:c.steps.captureBudget.refusal,canvas:c.steps.captureBudget.rendererCanvas}:null,
 reset:c.steps.heldReset?{actuallyMapped:c.steps.heldReset.actualMapResolvedBeforeDelay,outcome:c.steps.heldReset.outcome,newEpoch:c.steps.heldReset.after.epoch,Q:c.steps.heldReset.after.QLive}:null,
 latestUi:c.steps.growthUiInterleaving?{requested:c.steps.growthUiInterleaving.latestPopulationRequested,live:c.steps.growthUiInterleaving.after.liveCount,Q:c.steps.growthUiInterleaving.after.QLive}:null}));
const proof={ok:true,createdAt:new Date().toISOString(),productFiles:product.length,softwareNonDocsFiles:checked.length,softwareJob:'tmp_c211e25f',
 appHarnessLintJob:'tmp_db8af95b',appHarnessSha256:harnessSha,gpuJob:'tmp_a6cbde57',appJob:'tmp_4183af01',productIdenticalAcrossSoftwareFinalGpuAndApp:true,
 scope:'Historical nominal and growth sub-results remain tied to their original hashes; this proof does not reattribute or repeat their steps. No M5, performance or other-GPU qualification.',
 rawInventory:{files:raw.size,bytes:rawBytes,allHashesVerified:true,storage:'Local ignored raw files, including historical red runs; not all files are qualified cases.'},
 cases,images,productHashes:Object.fromEntries(product.map(v=>[v.path,v.sha256]))};
await writeFile(directory+'final-evidence.json',JSON.stringify(proof,null,2)+'\n');
console.log(JSON.stringify({ok:true,productFiles:product.length,softwareNonDocsFiles:checked.length,rawFiles:raw.size,rawBytes,imageCount:images.length,selectedImages:12,cases}));
