import {createHash} from 'node:crypto';
import {readFile,writeFile,copyFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {fileURLToPath} from 'node:url';
const directory=fileURLToPath(new URL('.',import.meta.url));
const file=process.argv[2]??'proxy-gpu-result.json';
if(!/^proxy-gpu-result(?:-history-\d+)?\.json$/.test(file))throw Error('Unexpected nominal report path');
const bytes=await readFile(directory+file),report=JSON.parse(bytes);
const check=(ok,message)=>{if(!ok)throw Error(message);};
check(report.ok&&report.scope==='nominal'&&report.sourcesUnchanged&&!report.pageErrors.length&&!report.gpuErrors.length,'Nominal campaign is not green');
check(report.cases.length===4,'Four actual nominal cases required');
const expectedNames=new Set(['nominal-ssfr-600','nominal-hybrid-600','nominal-ssfr-12000','nominal-hybrid-12000']);
const observations=[],hardware=[];
for(const c of report.cases){
  check(expectedNames.delete(c.name)&&c.ok&&c.geometryBitExactClearColored&&c.offZeroProxyResources,'Nominal case missing or not green');
  check(c.observations.length===2&&c.command.dose01===.9&&c.command.radius===32,'Clear/color observation or real command differs');
  hardware.push({case:c.name,...c.hardware});
  for(const o of c.observations){
    check(o.ok&&o.comparison.ok&&o.comparison.failureCount===0&&!o.diagnostic.faultFlags,'Observation failed');
    check(o.liveCount===c.actualPopulation&&o.counts.candidates===c.actualPopulation&&o.counts.valid===c.actualPopulation
      &&o.counts.absent===0&&o.counts.invalid===0&&o.counts.horsDraw===o.input.capacity-c.actualPopulation,'Exhaustive census differs');
    check(o.draw[0]===6&&o.draw[1]===c.actualPopulation&&o.draw[2]===0&&o.draw[3]===0&&o.input.draw.kind===1,'Actual normal indirect draw differs');
    check(o.uniformCopiesRaw.bytes===320&&o.uniformCopiesProvenance==='host copies of actual uploads, not GPU readback','Uniform bit archive lacks exact provenance');
    check(o.shaderSources.every(s=>s.sameExport&&s.sha256===s.exportSha256),'Compiled source/export differs');
    const colored=o.name.endsWith('-colored');
    check(colored?o.Q>0:o.Q===0,'Real colored/clear source is not discriminant');
    check(o.qualification.exhaustiveDescriptors&&o.qualification.trueRendererFrame&&o.qualification.canonicalSourceFullCAP
      &&!o.qualification.fragments&&!o.qualification.rasterCoverage&&!o.qualification.h28ActualSupport&&!o.qualification.G&&!o.qualification.O,'Qualification exceeds acquired scope');
    observations.push({name:o.name,liveCount:o.liveCount,capacity:o.input.capacity,Q:o.Q,draw:o.draw,counts:o.counts,
      maximumOrdinaryError:o.comparison.maximumOrdinaryError,maximumExtentError:o.comparison.maximumExtentError,
      descriptorBytes:o.descriptorRaw.bytes,uniformCopyBytes:320,materialResidentBytes:o.memory.materialResident,
      proxyResidentBytes:o.memory.proxyResident,oracleStorageBytes:o.memory.sourceOracleStorageBytes,
      oracleStagingBytes:o.memory.sourceOracleStagingBytes,descriptorStagingBytes:o.memory.descriptorStagingBytes,
      matrixEnvelopeCounts:o.bounds.counts,matrixMaximumReach:o.bounds.maximumReach,
      guide:o.input.guide??null,actualCompiledSources:o.shaderSources.map(s=>({label:s.label,sha256:s.sha256}))});
  }
}
check(expectedNames.size===0&&observations.length===8,'Nominal case coverage differs');
const result={ok:true,phase:'m5-proxy-nominal-summary',job:'tmp_dbc260d3',exitCode:0,report:file,
  reportSha256:createHash('sha256').update(bytes).digest('hex'),generatedAt:new Date().toISOString(),
  browserVersion:report.browserVersion,hardware,observations,
  qualification:report.qualification,geometryBitExactClearColored:true,offZeroProxyResources:true,
  drawDescriptorsCompared:observations.reduce((n,o)=>n+o.counts.candidates,0),
  outsideDrawSlotsCompared:observations.reduce((n,o)=>n+o.counts.horsDraw,0),
  maximumOrdinaryError:Math.max(...observations.map(o=>o.maximumOrdinaryError)),
  maximumExtentError:Math.max(...observations.map(o=>o.maximumExtentError)),
  scope:'Actual paused PBF frames and exhaustive descriptors, not fragments, raster support, G/O, native appearance or performance.'};
const output=directory+'proxy-nominal-evidence.json';
for(let n=1;;n++)try{await copyFile(output,directory+`proxy-nominal-evidence-history-${n}.json`,constants.COPYFILE_EXCL);break;}
catch(error){if(error.code==='ENOENT')break;if(error.code!=='EEXIST')throw error;}
await writeFile(output,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({ok:true,observations:observations.length,drawDescriptorsCompared:result.drawDescriptorsCompared,
  outsideDrawSlotsCompared:result.outsideDrawSlotsCompared,maximumOrdinaryError:result.maximumOrdinaryError,
  maximumExtentError:result.maximumExtentError,hardware:hardware.map(h=>h.adapter),rows:observations.map(o=>({name:o.name,Q:o.Q,
    proxyResidentBytes:o.proxyResidentBytes,ordinaryError:o.maximumOrdinaryError,extentError:o.maximumExtentError}))}));
