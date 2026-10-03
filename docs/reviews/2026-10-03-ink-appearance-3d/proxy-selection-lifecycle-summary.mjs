// Parent-only summary of acquired reports. No product or geometric evaluator imports.
import {createHash} from 'node:crypto';
import {readFile,writeFile,copyFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {fileURLToPath} from 'node:url';
const directory=fileURLToPath(new URL('.',import.meta.url));
const root=fileURLToPath(new URL('../../../',import.meta.url));
const check=(ok,message)=>{if(!ok)throw Error(message);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function report(file,scope){
  check(/^proxy-gpu-result(?:-history-\d+)?\.json$/.test(file),'Unexpected report path');
  const bytes=await readFile(directory+file),data=JSON.parse(bytes);
  check(data.ok&&data.scope===scope&&data.sourcesUnchanged&&!data.pageErrors.length&&!data.gpuErrors.length,'Campaign is not green: '+scope);
  check(data.completedPopulations.length===0&&data.nominalReplayed===false,'Unexpected nominal attribution');
  check(data.cases.every(c=>c.ok&&c.hardware.freshAdapterPerDevice),'Case or actual device evidence missing');
  for(const key of ['fragments','raster','h28ActualSupport','coverage99','coverage999Plume','G','O','application'])check(data.qualification[key]===false,'Qualification exceeds acquired scope: '+key);
  return{file,sha256:sha(bytes),data};
}
async function metadata(campaign,suffix){
  const matches=campaign.data.metadataFiles.filter(record=>record.file.endsWith('-'+suffix+'.json'));
  check(matches.length===1,'Exact metadata boundary missing: '+suffix);
  const record=matches[0],bytes=await readFile(root+record.file);
  check(bytes.length===record.bytes&&sha(bytes)===record.sha256,'Metadata changed: '+suffix);
  return JSON.parse(bytes);
}
const selection=await report(process.argv[2]??'proxy-gpu-result-history-6.json','selection');
const lifecycle=await report(process.argv[3]??'proxy-gpu-result.json','faults-lifecycle');
check(selection.data.cases.length===2,'Two distinct selection cases required');
const branches=selection.data.cases.find(c=>c.name==='actual32770-three-draw-branches');
const grow=selection.data.cases.find(c=>c.name==='actual12000-grow36096-proxy-rebind');
check(branches&&grow&&branches.observations.length===3&&grow.observations.length===2,'Selection observations missing');
check(branches.sourceBitExactAcrossDraws&&branches.absentInterior>0
  &&branches.absentInterior===branches.selectionAbsent&&branches.selectionAbsent===branches.observations[0].counts.absent,'Interior absence or canonical neutrality missing');
check(branches.controlledRed.sourceWrites===false&&!branches.controlledRed.comparison.ok
  &&branches.controlledRed.comparison.failures.some(v=>['code','weight','slot'].includes(v.name)),'Controlled stride red is not discriminant');
check(grow.grow.changed&&grow.grow.previousCapacity===12000&&grow.grow.capacity===36096&&grow.grow.preservedCount===12000
  &&grow.oldPacketCurrentAfterGrow===false&&grow.oldRead.reason==='stale'&&grow.transportConservationReplayed===false,'Growth/stale evidence missing');
const observations=[];
for(const c of selection.data.cases)for(const o of c.observations){
  check(o.ok&&o.comparison.ok&&o.comparison.failureCount===0&&!o.diagnostic.faultFlags,'Descriptor comparison failed');
  check(o.counts.candidates===o.comparison.instancesCompared&&o.counts.horsDraw===o.comparison.capacityTailCategoriesCompared
    &&o.counts.candidates+o.counts.horsDraw===o.input.capacity
    &&o.counts.valid+o.counts.absent+o.counts.invalid===o.counts.candidates&&o.counts.invalid===0,'Exhaustive counts differ');
  check(o.draw[0]===6&&o.draw[1]===o.counts.candidates&&o.draw[2]===0&&o.draw[3]===0,'Actual draw arguments differ');
  check(o.uniformCopiesRaw.bytes===320&&o.uniformCopiesProvenance==='host copies of actual uploads, not GPU readback','Uniform provenance differs');
  check(o.shaderSources.every(s=>s.sameExport&&s.sha256===s.exportSha256),'Compiled source/export differs');
  observations.push({name:o.name,capacity:o.input.capacity,liveCount:o.liveCount,draw:o.draw,kind:o.input.draw.kind,
    stride:o.input.draw.stride,counts:o.counts,maximumOrdinaryError:o.comparison.maximumOrdinaryError,
    maximumExtentError:o.comparison.maximumExtentError,materialResidentBytes:o.memory.materialResident,
    proxyResidentBytes:o.memory.proxyResident,oracleStorageBytes:o.memory.sourceOracleStorageBytes,
    oracleStagingBytes:o.memory.sourceOracleStagingBytes,descriptorStagingBytes:o.memory.descriptorStagingBytes});
}
check(observations.slice(0,3).map(o=>o.kind).join(',')==='2,1,0'&&observations[1].liveCount===32770
  &&observations[1].draw[1]===32770&&observations[2].stride===4&&observations[2].draw[1]===Math.ceil(32770/4),'Actual three draw branches differ');
check(lifecycle.data.cases.length===16,'Sixteen lifecycle cases required');
const cases=[],faultBits={alive:1024,draw:4096,'material-state':2048};
for(const c of lifecycle.data.cases){
  const cleanup=await metadata(lifecycle,c.name+'-cleanup-before-assert');
  check(cleanup.owned.every(b=>b.destroyed)&&cleanup.oracleResident===0&&cleanup.oracleStage===0&&cleanup.ownerResident===0,'Final cleanup failed: '+c.name);
  if(c.name==='proxy-scope-allocation'){
    const result=await metadata(lifecycle,c.name+'-scope-result-before-assert');
    check(c.scopedValidationFailure&&c.OOMClaim===false&&!result.result.ok&&result.candidates.length===3
      &&result.candidates.every(b=>b.destroyed)&&result.before.writes===result.after.writes&&result.before.submits===result.after.submits,'Scoped allocation rejection differs');
    cases.push({name:c.name,scopedValidationFailure:true,candidateBuffersDestroyed:3,OOMClaim:false});
  }else if(c.name.startsWith('proxy-budget-')){
    const result=await metadata(lifecycle,c.name+'-refusal-before-assert');
    check(c.refusalBeforeEffects&&result.result.error.reason==='budget'&&result.fillerBytes===c.realFillerBytes
      &&['buffers','writes','submits'].every(k=>result.before[k]===result.after[k]),'Budget refusal happened after effects');
    cases.push({name:c.name,actualFillerBytes:c.realFillerBytes,fullStagingAdmission:c.fullStagingAdmission,refusalBeforeEffects:true});
  }else if(c.name.startsWith('proxy-gpu-fault-')){
    const bit=faultBits[c.name.slice('proxy-gpu-fault-'.length)],sticky=await metadata(lifecycle,c.name+'-sticky-before-assert');
    check(bit&&c.fixtureInjectionOnly&&c.stickyHostFault&&c.diagnostic.status==='faulted'&&c.diagnostic.faultFlags===bit
      &&sticky.rawFaultWord===0&&sticky.status==='faulted'&&sticky.faultFlags===bit
      &&!sticky.delivered.ok&&sticky.delivered.error.reason==='faulted'
      &&!sticky.encoded.ok&&sticky.encoded.error.reason==='faulted','Controlled fault/latch evidence differs');
    cases.push({name:c.name,controlledFaultFlag:bit,oldZeroRawWord:0,stickyHostFault:true});
  }else{
    check(c.name.startsWith('proxy-held-map-'),'Unexpected lifecycle case');
    const before=await metadata(lifecycle,c.name+'-intent-after-real-map-before-invalidation');
    const delivered=await metadata(lifecycle,c.name+'-delivery-before-assert');
    check(c.actualMapResolved&&before.mapped.mapState==='mapped'&&before.mapped.bytes===960256
      &&delivered.actualMapResolved&&!delivered.result.ok
      &&(delivered.result.error.reason===c.expected||c.expected==='aborted'&&delivered.result.error.name==='AbortError')
      &&delivered.rangeCalls===before.mapped.rangeCalls&&delivered.cleanup.stage.destroyed
      &&delivered.cleanup.ownerSimultaneous===delivered.cleanup.ownerResident,'Held native map evidence differs');
    if(c.action==='invalidate-owner'){
      const exclusive=await metadata(lifecycle,c.name+'-exclusive-map-before-assert');
      check(!exclusive.readBusy.ok&&exclusive.readBusy.error.reason==='busy'&&!exclusive.frameBusy.ok&&exclusive.frameBusy.error.reason==='busy'
        &&['buffers','writes','submits'].every(k=>exclusive.before[k]===exclusive.after[k]),'Same-lease busy admission changed effects');
    }
    if(c.action==='owner-close'||c.action==='device-destroy')check(delivered.afterMutation.resident===960576&&delivered.cleanup.ownerResident===0,'Closed owner retention/cleanup differs');
    if(c.action==='device-destroy')check(delivered.afterMutation.loss.reason==='destroyed'&&c.expectedDeviceLoss,'Intentional device loss attribution differs');
    cases.push({name:c.name,action:c.action,expectedRefusal:c.expected,actualMapResolved:true,mapBytes:before.mapped.bytes,
      mappedRangeAccessesBeforeInvalidation:before.mapped.rangeCalls,mappedRangeAccessesAfterInvalidation:delivered.rangeCalls-before.mapped.rangeCalls,
      stageDestroyed:true,expectedDeviceLoss:c.expectedDeviceLoss});
  }
}
const result={ok:true,phase:'m5-proxy-selection-lifecycle-summary',generatedAt:new Date().toISOString(),
  selection:{job:'tmp_4897e273',exitCode:0,report:selection.file,reportSha256:selection.sha256,
    hardware:selection.data.cases.map(c=>({name:c.name,...c.hardware})),observations,
    drawDescriptorsCompared:observations.reduce((n,o)=>n+o.counts.candidates,0),
    outsideDrawSlotsCompared:observations.reduce((n,o)=>n+o.counts.horsDraw,0),
    maximumOrdinaryError:Math.max(...observations.map(o=>o.maximumOrdinaryError)),
    maximumExtentError:Math.max(...observations.map(o=>o.maximumExtentError)),
    absentInterior:branches.absentInterior,sourceBitExactAcrossDraws:true,controlledStrideRedDiscriminant:true,
    growth:grow.grow,oldPublicationStale:true,qualification:selection.data.qualification},
  lifecycle:{job:'tmp_145e9707',exitCode:0,report:lifecycle.file,reportSha256:lifecycle.sha256,
    browserVersion:lifecycle.data.browserVersion,hardware:lifecycle.data.cases.map(c=>({name:c.name,...c.hardware})),cases,
    nativeCompletedMaps:cases.filter(c=>c.actualMapResolved).length,allTaggedResourcesDestroyed:true,qualification:lifecycle.data.qualification},
  scope:'Summary of actual draw acquisition and controlled safety/lifecycle cases; no fragment/raster/support certification, native ink image or performance qualification.'};
const output=directory+'proxy-selection-lifecycle-evidence.json';
for(let n=1;;n++)try{await copyFile(output,directory+`proxy-selection-lifecycle-evidence-history-${n}.json`,constants.COPYFILE_EXCL);break;}
catch(error){if(error.code==='ENOENT')break;if(error.code!=='EEXIST')throw error;}
await writeFile(output,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({ok:true,selectionObservations:observations.length,drawDescriptorsCompared:result.selection.drawDescriptorsCompared,
  outsideDrawSlotsCompared:result.selection.outsideDrawSlotsCompared,absentInterior:branches.absentInterior,lifecycleCases:cases.length,nativeCompletedMaps:result.lifecycle.nativeCompletedMaps}));
