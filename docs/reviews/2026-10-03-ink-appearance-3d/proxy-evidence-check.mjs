import {createHash} from 'node:crypto';
import {readFile,writeFile,copyFile,readdir} from 'node:fs/promises';
import {constants} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const directory=fileURLToPath(new URL('.',import.meta.url));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const check=(ok,message)=>{if(!ok)throw Error(message);};
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const historicalInputs=[];
async function verifyInput(path,hash,{allowHistory=false}={}){
  if(digest(await readFile(root+path))===hash)return;
  check(allowHistory,'Input changed: '+path);
  const slash=path.lastIndexOf('/'),folder=path.slice(0,slash+1),name=path.slice(slash+1);
  for(const candidate of await readdir(root+folder)){
    if(!candidate.startsWith(name+'.history-')||!/^\d+$/.test(candidate.slice(name.length+9)))continue;
    const file=folder+candidate;
    if(digest(await readFile(root+file))===hash){
      if(!historicalInputs.some(v=>v.file===file))historicalInputs.push({file,sha256:hash});
      return;
    }
  }
  throw Error('Exact historical input lost: '+path);
}
const softwareJob=process.argv.find(v=>v.startsWith('--software-job='))?.slice(15);
const cpuJob=process.argv.find(v=>v.startsWith('--cpu-job='))?.slice(10);
const definitions=process.argv.filter(v=>v.startsWith('--gpu=')).map(v=>{
  const [scope,job,file]=v.slice(6).split(':');
  check(['nominal','selection','fragments-support','faults-lifecycle'].includes(scope)
    &&/^tmp_[0-9a-f]+$/.test(job??'')&&/^proxy-gpu-result(?:-history-\d+)?\.json$/.test(file??''),'Invalid campaign definition');
  return {scope,job,file};
});
check(/^tmp_[0-9a-f]+$/.test(softwareJob??'')&&/^tmp_[0-9a-f]+$/.test(cpuJob??''),'Explicit software and CPU job IDs required');
check(definitions.length>0&&new Set(definitions.map(v=>v.scope)).size===definitions.length,'Explicit distinct GPU scopes required');
const copy=await json(directory+'proxy-software-copy-proof.json');
const tests=await json(directory+'proxy-software-tests.json');
const cpu=await json(directory+'proxy-cpu-result.json');
check(copy.ok&&copy.base==='9df71673d664f4cb6ef1a3bf2b1604c5aa9e7f8c','Software provenance failed');
check(tests.success&&tests.numFailedTests===0&&tests.numFailedTestSuites===0,'Software tests did not pass');
check(cpu.ok&&cpu.sourcesUnchanged&&cpu.caseCount===12&&cpu.cases.length===12&&cpu.cases.every(v=>v.ok),'CPU oracle did not pass');
for(const [file,hash] of Object.entries(copy.sourceHashes))check(digest(await readFile(root+file))===hash,'Software source/test changed: '+file);
for(const [file,hash] of Object.entries(cpu.sourceHashesBefore)){
  check(cpu.sourceHashesAfter[file]===hash,'CPU oracle input changed during run: '+file);
  await verifyInput('docs/reviews/2026-10-03-ink-appearance-3d/'+file,hash,{allowHistory:true});
}
const campaigns=[],raw=[],metadata=[],sources=[];
for(const {scope,job,file} of definitions){
  const report=await json(directory+file);
  check(report.ok&&report.scope===scope&&report.sourcesUnchanged,'Campaign failed: '+scope);
  check(!report.pageErrors.length&&!report.gpuErrors.length,'GPU/page error: '+scope);
  check(JSON.stringify(report.sourceHashesBefore)===JSON.stringify(report.sourceHashesAfter),'Campaign inputs changed: '+scope);
  for(const [path,hash] of Object.entries(report.sourceHashesBefore)){
    await verifyInput(path,hash,{allowHistory:!path.startsWith('src/')});
    if(path.startsWith('src/'))check(copy.sourceHashes[path]===hash,'GPU product source differs from software copy: '+path);
  }
  for(const record of [...report.rawFiles,...report.metadataFiles,...report.sourceArtifacts]){
    check(record.file.startsWith('output/playwright/ink-appearance-3d-proxy/')&&!record.file.includes('..'),'Artifact outside proxy evidence');
    const bytes=await readFile(root+record.file);
    check(bytes.length===record.bytes&&digest(bytes)===record.sha256,'Artifact differs: '+record.file);
  }
  raw.push(...report.rawFiles);metadata.push(...report.metadataFiles);sources.push(...report.sourceArtifacts);
  campaigns.push({scope,job,exitCode:0,file,reportSha256:digest(await readFile(directory+file)),
    browserVersion:report.browserVersion,deviceEvidence:report.deviceEvidence,
    qualification:report.qualification,rawFiles:report.rawFiles.length,metadataFiles:report.metadataFiles.length,
    sourceArtifacts:report.sourceArtifacts.length});
}
check(new Set(raw.map(v=>v.file)).size===raw.length,'Raw filename collision');
const evidence={ok:true,phase:'m5-effective-proxy-evidence',base:copy.base,generatedAt:new Date().toISOString(),historicalInputs,
  software:{job:softwareJob,exitCode:0,tests:tests.numPassedTests,testFiles:tests.testResults.length,
    sourceAndTestFiles:Object.keys(copy.sourceHashes).length,sourceHashes:copy.sourceHashes,
    unchangedProductHashes:copy.unchangedProductHashes,changedHostHashes:copy.changedHostHashes,
    protectedHistoricalFiles:copy.protectedHistoricalFiles},
  cpu:{job:cpuJob,exitCode:0,cases:12,qualification:cpu.qualification},campaigns,
  archive:{rawFiles:raw.length,rawBytes:raw.reduce((n,v)=>n+v.bytes,0),metadataFiles:metadata.length,
    sourceArtifacts:sources.length,allSizesAndHashesVerified:true,raw,metadata,sources},
  scope:'Provenance and archive integrity. Numerical and geometric scope is stated separately in each campaign report; no union G, optics O, native ink appearance or performance claim.'};
const output=directory+'proxy-final-evidence.json';
for(let n=1;;n++)try{await copyFile(output,directory+`proxy-final-evidence-history-${n}.json`,constants.COPYFILE_EXCL);break;}
catch(error){if(error.code==='ENOENT')break;if(error.code!=='EEXIST')throw error;}
await writeFile(output,JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify({ok:true,scopes:campaigns.map(v=>v.scope),tests:evidence.software.tests,
  testFiles:evidence.software.testFiles,rawFiles:raw.length,rawBytes:evidence.archive.rawBytes,metadataFiles:metadata.length}));
