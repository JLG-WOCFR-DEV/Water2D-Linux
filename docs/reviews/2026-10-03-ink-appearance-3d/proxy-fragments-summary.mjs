// Archive/provenance consolidation only. No product or numerical oracle imports.
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {copyFile,readdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const directory=fileURLToPath(new URL('.',import.meta.url));
const root=fileURLToPath(new URL('../../../',import.meta.url));
const check=(ok,message)=>{if(!ok)throw Error('Fragments evidence: '+message);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const gpuJob=process.argv.find(v=>v.startsWith('--gpu-job='))?.slice(10);
const cpuJob=process.argv.find(v=>v.startsWith('--cpu-job='))?.slice(10);
check([gpuJob,cpuJob].every(v=>/^tmp_[0-9a-f]+$/.test(v??'')),'explicit CPU/GPU jobs required');
const gpu=await json(directory+'proxy-gpu-result.json');
const cpu=await json(directory+'proxy-raster-cpu-result.json');
const histories=[];
async function input(path,hash){
  path=path.replace(/\/+/g,'/');
  if(sha(await readFile(root+path))===hash)return;
  check(!path.startsWith('src/')&&!path.startsWith('tests/'),'product/test input changed '+path);
  const slash=path.lastIndexOf('/'),folder=path.slice(0,slash+1),name=path.slice(slash+1);
  for(const file of await readdir(root+folder))if(file.startsWith(name+'.history-')&&/^\d+$/.test(file.slice(name.length+9))){
    const archived=folder+file;
    if(sha(await readFile(root+archived))===hash){if(!histories.some(v=>v.file===archived))histories.push({file:archived,sha256:hash});return;}
  }
  throw Error('Lost exact input '+path);
}
for(const report of [cpu,gpu]){
  check(report.ok&&report.sourcesUnchanged&&JSON.stringify(report.sourceHashesBefore)===JSON.stringify(report.sourceHashesAfter),'report/input gate failed');
  for(const [path,hash] of Object.entries(report.sourceHashesBefore))await input(path,hash);
}
check(cpu.caseCount===31&&cpu.expectedCases===31&&cpu.cases.length===31&&cpu.cases.every(v=>v.ok===true)&&cpu.pureReferencesOnly&&cpu.productExecuted===false,'new CPU31 gate');
check(gpu.scope==='fragments-support'&&gpu.cases.length===4&&!gpu.pageErrors.length&&!gpu.gpuErrors.length&&gpu.nominalReplayed===false&&gpu.completedPopulations.length===0,'new GPU-only scope');
check(gpu.qualification.nativeRasterAcquisition&&gpu.qualification.diagnosticFragmentLaws,'useful acquired samples');
for(const key of ['fragments','raster','h28ActualSupport','coverage99','coverage999Plume','G','O','application'])check(gpu.qualification[key]===false,'overstated qualification '+key);
for(const artifact of [...gpu.rawFiles,...gpu.metadataFiles,...gpu.sourceArtifacts]){
  check(artifact.file.startsWith('output/playwright/ink-appearance-3d-proxy/')&&!artifact.file.includes('..'),'artifact path');
  const bytes=await readFile(root+artifact.file);
  check(bytes.length===artifact.bytes&&sha(bytes)===artifact.sha256,'artifact SHA/size '+artifact.file);
}
const counts=values=>values.reduce((result,value)=>{result[String(value)]=(result[String(value)]??0)+1;return result;},{});
const cases=[];
for(const count of [600,12000])for(const kind of ['ssfr','hybrid']){
  const c=gpu.cases.find(v=>v.actualPopulation===count&&v.kind===kind);
  check(c?.ok&&c.inputs.liveCount===count&&c.inputs.input.capacity===12000,'actual population/CAP '+count+'/'+kind);
  check(c.declaration.queries.length<=96&&c.declaration.maxQueries===96&&c.declaration.selectedBeforeRasterOutputsAndSupport===true,'query declaration');
  check(c.audit.nodeBudget.nodesEvaluated<=512&&c.audit.nodeBudget.sourceLiveCount===count&&c.audit.nodeBudget.sourceCapacity===12000&&c.audit.nodeBudget.fullAliveAtEveryNode,'fullalive/node ledger');
  const queries=c.declaration.queries,results=c.audit.results,F=results.filter(r=>r.variant==='diagnostic-f32-fragment');
  for(const q of queries){
    const required=q.kind==='native-pixel'?['native-global','native-replay']:['native-replay','native-isolated','diagnostic-f32-fragment'];
    for(const variant of required){const entries=results.filter(r=>r.queryIndex===q.index&&r.variant===variant);check(entries.length===1,'every declared query/variant exactly once');const record=entries[0].record;check(record.phase===q.phase&&record.pixel.every((v,i)=>v===q.pixel[i])&&record.instanceIndex===q.instanceIndex,'record attribution');}
  }
  const qualified=F.filter(r=>r.record.status==='accepted'&&r.fragment?.ok===true&&r.fragment.supportPointQualified===true);
  check(c.usefulness.length===2&&c.usefulness.every(v=>v.uniqueAcceptedF>=1&&v.matchedAcceptedF>=1&&v.admittedIsolatedR>=1),'predeclared useful per-phase minima');
  for(const phase of ['front','back'])check(qualified.some(v=>v.phase===phase),'qualified accepted F per phase');
  check(c.qualification.fragmentLaws===true&&!c.audit.fragmentFailures.length&&!c.replay.differences.length,'fragment/replay failure');
  check(c.replay.results.length===48&&c.replay.phases.length===2&&c.qualification.nativeReplaySamples===c.replay.sampleValidated,'native replay sample gate');
  if(c.replay.sampleValidated)check(c.replay.phases.every(v=>v.nativeAdmittedCompared>=1),'useful native comparison');
  check(c.audit.nativeMissing.length===0&&c.audit.nativeCoverageQualified===false&&c.qualification.nativeRayEnclosure===false,'native support remains unqualified');
  for(const r of c.audit.diagnosticMissing)check(r.variant==='diagnostic-f32-fragment'&&r.fragment.supportPointQualified===true&&r.record.nativeWitness===false,'missing diagnostic attribution');
  check(c.cleanup.ownedBuffers.every(v=>v.destroyed)&&c.cleanup.ownedTextures.every(v=>v.destroyed)&&c.cleanup.oracleResident===0&&c.cleanup.oracleStage===0,'private cleanup');
  cases.push({name:c.name,count,kind,capacity:12000,queries:queries.length,diagnosticQueries:F.length,qualifiedAcceptedF:qualified.length,
    invocationStatus:counts(F.map(r=>r.record.status)),supportStatus:counts(F.map(r=>r.support.status)),frontOwners:counts(qualified.filter(r=>r.phase==='front').map(r=>r.record.owner)),
    usefulness:c.usefulness,nativeReplayPhases:c.replay.phases,nativeReplaySampleValidated:c.replay.sampleValidated,
    nodes:c.audit.nodeBudget,diagnosticMissing:c.audit.diagnosticMissing.length,nativeMissing:c.audit.nativeMissing.length,
    maximumHitDistanceError:Math.max(0,...qualified.map(r=>r.fragment.error)),maximumHitDistanceLimit:Math.max(0,...qualified.map(r=>r.fragment.limit)),
    raw:c.raw,resources:c.resources,sourcePhaseReservations:c.inputs.memory.reservationSamples,hardware:c.hardware,
    observedProgramsMatch:c.observedProgramsMatch,privateCleanupVerified:true,nativeWinnerAndRayQualified:false});
}
const result={ok:true,phase:'m5-new-raster-fragment-evidence',generatedAt:new Date().toISOString(),cpu:{job:cpuJob,exitCode:0,cases:31,reportSha256:sha(await readFile(directory+'proxy-raster-cpu-result.json'))},gpu:{job:gpuJob,exitCode:0,reportSha256:sha(await readFile(directory+'proxy-gpu-result.json'))},cases,historicalInputs:histories,
  totals:{queries:cases.reduce((n,c)=>n+c.queries,0),qualifiedAcceptedF:cases.reduce((n,c)=>n+c.qualifiedAcceptedF,0),nodes:cases.reduce((n,c)=>n+c.nodes.nodesEvaluated,0),diagnosticMissing:cases.reduce((n,c)=>n+c.diagnosticMissing,0)},
  archive:{rawFiles:gpu.rawFiles.length,rawBytes:gpu.rawFiles.reduce((n,v)=>n+v.bytes,0),metadataFiles:gpu.metadataFiles.length,sourceArtifacts:gpu.sourceArtifacts,allSizesAndHashesVerified:true},
  scope:'Sampled native replay and distinct diagnostic F laws; support of accepted F points in independent mathematical f64 fullalive field only. No native winner/ray/support, global coverage, GPU field value near threshold, G/O, ink image or performance qualification.'};
const output=directory+'proxy-fragments-evidence.json';
for(let n=1;;n++)try{await copyFile(output,directory+`proxy-fragments-evidence-history-${n}.json`,constants.COPYFILE_EXCL);break;}catch(error){if(error.code==='ENOENT')break;if(error.code!=='EEXIST')throw error;}
await writeFile(output,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({...result,archive:{...result.archive,sourceArtifacts:result.archive.sourceArtifacts.map(v=>({sha256:v.sha256,bytes:v.bytes}))}}));
