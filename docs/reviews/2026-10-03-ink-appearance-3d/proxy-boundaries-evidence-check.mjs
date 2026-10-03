// Archive/provenance verification only; no product or numerical oracle imports.
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {copyFile,readdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const directory=fileURLToPath(new URL('.',import.meta.url));
const root=fileURLToPath(new URL('../../../',import.meta.url));
const check=(ok,message)=>{if(!ok)throw Error('Boundary evidence: '+message);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const arg=name=>process.argv.find(v=>v.startsWith('--'+name+'='))?.slice(name.length+3);
const cpuJob=arg('cpu-job'),expectedCases=Number(arg('expected-cases'));
check(/^tmp_[0-9a-f]+$/.test(cpuJob??'')&&Number.isInteger(expectedCases)&&expectedCases>0,'Explicit successful CPU job and expected case count');
const campaigns=process.argv.filter(v=>v.startsWith('--gpu=')).map(value=>{
  const [scope,job,reportName]=value.slice(6).split(':');
  check(['base','emission','full'].includes(scope)&&/^tmp_[0-9a-f]+$/.test(job??''),'Explicit GPU scope/job');
  check(/^proxy-boundaries-gpu-(base|emission|full)-result(-history-[0-9]+)?\.json$/.test(reportName??''),'Known boundary report basename');
  return {scope,job,reportName};
});
check(campaigns.length>0&&new Set(campaigns.map(v=>v.scope)).size===campaigns.length,'Unique campaign scopes required');
check(!campaigns.some(v=>v.scope==='full')||campaigns.length===1,'Do not count full and its subscopes together');
const software=await json(directory+'proxy-software-copy-proof.json');
check(software.ok&&Object.keys(software.sourceHashes).length===312,'Acquired software provenance');
for(const [path,hash] of Object.entries(software.sourceHashes))check(sha(await readFile(root+path))===hash,'Acquired source/test changed '+path);
const omittedAsset='src/sceneAssets.json',assetHash='facc76f26f7efe1507c0efc23ea4c658f38c35fc1abb0cdf47a091032375ed18';
check(software.sourceHashes[omittedAsset]===assetHash,'Exact known asset outside TS/WGSL input list');
const histories=[];
const identityKeys=['sessionGeneration','ownerGeneration','materialEpoch','submittedMaterialRevision','physicalRevision','geometryRevision','renderProducerRevision','capacity'];
const sameIdentity=(a,b)=>a&&b&&identityKeys.every(key=>Number.isSafeInteger(a[key])&&a[key]===b[key]);
function observationGate(observation,session,checkpoint){
  check(observation.ok===true&&observation.actualPopulation===session.actualPopulation&&observation.kind===session.kind,'Successful attributed observation');
  const profile=checkpoint===null?session.profile:checkpoint===0?'birth-inside-0':checkpoint===12?'birth-near-12':'birth-lip-24';
  check(observation.profile===profile&&observation.checkpoint===checkpoint,'Declared observation profile/checkpoint');
  check(observation.cleanup?.oracleResident===0&&observation.cleanup?.oracleStage===0,'Observation private ledger released');
  const cleanup=observation.cleanup;
  check(Array.isArray(cleanup.ownedBuffers)&&cleanup.ownedBuffers.length>0&&Array.isArray(cleanup.ownedTextures)&&[...cleanup.ownedBuffers,...cleanup.ownedTextures].every(v=>v.destroyed===true)&&cleanup.privateMapsAndResourcesReleased===true,'Actual private resource destruction');
  check(Array.isArray(cleanup.mapStates)&&cleanup.mapStates.length>0&&cleanup.mapStates.every(v=>v.mapState==='unmapped'),'Actual private maps released');
  for(const key of ['nativeSupport','G','O','application'])check(observation.qualification[key]===false,'No overstated observation qualification '+key);
  if(observation.status==='not-admissible-pose'){
    check(observation.qualification.diagnosticFragmentLaws===false&&observation.qualification.gpuNodesCompared===false&&observation.qualification.storedTextureSupport===false,'Absent pose cannot qualify');
    return;
  }
  check(Array.isArray(observation.fragments)&&observation.fragments.length>0&&observation.fragments.length<=48&&observation.fragments.every(v=>v.fragment.ok!==false),'Acquired F comparator remains green');
  check(observation.sameSource.every(v=>v.equal===true)&&observation.descriptorComparison.ok===true,'Same full source and descriptor census');
  const di=observation.fieldDiagnostic,selection=observation.nodeSelection,support=observation.support;
  check(di.status==='complete'&&di.faultFlags===0&&di.words[0]===session.actualPopulation&&di.words[5]===session.actualPopulation&&di.words[6]===session.actualPopulation&&di.words[7]===observation.fieldPlan.nodes,'Complete actual field census');
  check(sameIdentity(di.identity,selection.sourceIdentity)&&sameIdentity(di.identity,support.sourceIdentity)&&sameIdentity(di.identity,observation.identity.source)&&di.fieldRevision===selection.fieldRevision&&di.fieldRevision===support.fieldRevision,'Same source and field publication');
  check(selection.selectedBeforeAB===true&&selection.colorFilter===false&&selection.allQualifiedPointsIncluded===true&&selection.nodes.length<=512,'Geometric sparse node selection');
  check(support.ok===true&&support.fullAliveAtEveryNode===true&&support.failures.length===0&&support.nodes.length===selection.nodes.length&&support.nodes.every(v=>v.ok===true),'Complete fullalive node comparison');
  const qualified=observation.fragments.filter(v=>v.supportPointQualified),complete=support.points.filter(v=>v.status==='supported-both-models'||v.confirmedDiagnosticMissing===true);
  check(selection.points.length===qualified.length&&support.points.length===selection.points.length&&support.counts.completePointComparisons===complete.length&&support.counts.nodesCompared===selection.nodes.length,'Full qualified point/node denominators');
  check(support.nativeCoverageQualified===false&&support.G===false&&support.O===false&&support.application===false&&support.points.every(v=>v.nativeSupport==='unresolved'),'Stored texture does not certify native rendering');
  if(observation.qualification.gpuNodesCompared||observation.qualification.storedTextureSupport)check(qualified.length>0&&complete.length>0&&selection.nodes.length>=8&&observation.usefulNodes===true,'Nonvacuous useful node qualification');
  check(observation.opaqueCensus.sceneVisibilityQualified===false&&observation.opaqueCensus.fieldSolids.length===0,'Declared no-occlusion field model');
}
async function input(path,hash){
  path=path.replace(/\/+/g,'/');
  check(!path.startsWith('/')&&!path.split('/').includes('..'),'Safe input path');
  if(sha(await readFile(root+path))===hash)return;
  check(!path.startsWith('src/')&&!path.startsWith('tests/'),'Changed product/test input '+path);
  const slash=path.lastIndexOf('/'),folder=path.slice(0,slash+1),name=path.slice(slash+1);
  for(const candidate of await readdir(root+folder))if(candidate.startsWith(name+'.history-')&&/^\d+$/.test(candidate.slice(name.length+9))){
    const file=folder+candidate;
    if(sha(await readFile(root+file))===hash){if(!histories.some(v=>v.file===file))histories.push({file,sha256:hash});return;}
  }
  throw Error('Lost exact boundary input '+path);
}
async function frozen(report,label){
  check(report.ok===true&&report.sourcesUnchanged===true&&JSON.stringify(report.sourceHashesBefore)===JSON.stringify(report.sourceHashesAfter),'Frozen report gate '+label);
  check(report.sourceHashesBefore&&Object.keys(report.sourceHashesBefore).length>=312,'Nonempty full source manifest '+label);
  const normalized=Object.fromEntries(Object.entries(report.sourceHashesBefore).map(([path,hash])=>[path.replace(/\/+/g,'/'),hash]));
  const missing=Object.keys(software.sourceHashes).filter(path=>normalized[path]===undefined);
  check(missing.length===1&&missing[0]===omittedAsset,'Only the declared JSON asset may be outside the TS/WGSL list');
  for(const [path,hash] of Object.entries(software.sourceHashes))if(path!==omittedAsset)check(normalized[path]===hash,'Reported software baseline input '+label+'/'+path);
  if(label==='CPU')check(report.productExecuted===false&&report.pureReferencesOnly===true&&normalized['docs/reviews/2026-10-03-ink-appearance-3d/run-cpu-boundaries-oracle.mjs']==='c47729091e3aa56d908771e01c10af1b25d50b133dbca7d087b2065d3ffafd00','Acquired CPU runner checks full baseline before pure references');
  else check(report.productSourcesUnchanged===true&&normalized['docs/reviews/2026-10-03-ink-appearance-3d/proxy-boundaries-probe.mjs']==='7c33212b3883b17b64e1cef5323c0d527184b4c56bb2972ae363abc5b63e9a6a','Acquired GPU launcher checks full baseline before and after');
  for(const [path,hash] of Object.entries(report.sourceHashesBefore))await input(path,hash);
}
const cpu=await json(directory+'proxy-boundaries-cpu-result.json');
await frozen(cpu,'CPU');
check(cpu.caseCount===expectedCases&&cpu.expectedCases===expectedCases&&cpu.cases.length===expectedCases&&cpu.cases.every(v=>v.ok===true),'New exact CPU case census');
check(cpu.pureReferencesOnly===true&&cpu.productExecuted===false&&cpu.nativeCoverageQualified===false&&cpu.G===false&&cpu.O===false,'CPU attribution');
const totals={rawFiles:0,rawBytes:0,metadataFiles:0,metadataBytes:0,shaderArchives:0};
const seenFiles=new Set(),sourceHashes=new Set(),sessions=[];
for(const campaign of campaigns){
  const report=await json(directory+campaign.reportName);
  await frozen(report,campaign.scope);
  check(report.phase==='gpu'&&report.scope===campaign.scope&&report.productSourcesUnchanged===true&&!report.pageErrors.length&&!report.gpuErrors.length,'Boundary GPU execution gate');
  const expectedSessions={base:12,emission:4,full:16}[campaign.scope];
  check(report.cases.length===expectedSessions,'Predeclared session census '+campaign.scope);
  const expectedProfiles=campaign.scope==='base'?['wall-15','bulk-15','reach-32']:campaign.scope==='emission'?['emission']:['wall-15','bulk-15','reach-32','emission'];
  const expectedKeys=new Set([600,12000].flatMap(count=>['ssfr','hybrid'].flatMap(kind=>expectedProfiles.map(profile=>count+'/'+kind+'/'+profile))));
  const names=new Set();
  let observationCount=0;
  for(const session of report.cases){
    check(session.ok===true&&typeof session.name==='string'&&!names.has(session.name),'Successful unique named session');names.add(session.name);
    const key=session.actualPopulation+'/'+session.kind+'/'+session.profile;
    check(expectedKeys.delete(key),'Declared unique population/kind/profile '+key);
    const checkpoints=session.profile==='emission'?[0,12,24]:[null];
    check(Array.isArray(session.observations)&&session.observations.length===checkpoints.length,'Declared observation census '+key);
    for(let i=0;i<checkpoints.length;i++)observationGate(session.observations[i],session,checkpoints[i]);
    observationCount+=session.observations.length;
    const encoded=session.observations.filter(v=>v.fragmentRaw).length;
    check(session.f80Provenance.encodedObservations===encoded&&session.f80Provenance.observed.length===encoded&&session.f80Provenance.expectedSha256==='d35b52e34e679b416c0a99ffac6f6c9e14bdb4932e893e037811f624af2f886f'&&session.f80Provenance.observed.every(v=>v.sha256===session.f80Provenance.expectedSha256),'Actual acquired F80 compilation');
    check(session.fieldSources.length===encoded&&session.fieldSources.every(v=>v.sameExport===true&&v.sha256==='bd614d19b961d802e1701f0eb51e1d5350209196c912007ccdd30bdf04c5aac1'&&v.sha256===v.exportSha256),'Actual acquired field compilation');
    const cleanup=session.cleanup;
    check(cleanup.ownerDestroyed===true&&cleanup.oracleResident===0&&cleanup.oracleStage===0&&cleanup.allPrivateResourcesDestroyed===true&&cleanup.privateBuffers.length>0&&[...cleanup.privateBuffers,...cleanup.privateTextures].every(v=>v.destroyed===true)&&cleanup.mapStates.every(v=>v.mapState==='unmapped'),'Actual session private owner/resource cleanup');
    for(const key of ['nativeSupport','nativeRayWinner','G','O','application'])check(session.qualification[key]===false,'No overstated session qualification '+key);
  }
  check(expectedKeys.size===0,'Complete declared session matrix');
  const expectedObservations={base:12,emission:12,full:24}[campaign.scope];
  check(observationCount===expectedObservations&&report.declaredSessions===expectedSessions&&report.declaredObservations===expectedObservations,'Declared total observation/session counts');
  check(report.previousScopesReplayed===false,'Independent boundary scope');
  for(const key of ['nativeSupport','nativeRayWinner','G','O','application'])check(report.qualification[key]===false,'No overstated report qualification '+key);
  const artifacts=[...report.rawFiles,...report.metadataFiles,...report.sourceArtifacts],manifest=new Map();
  for(const artifact of artifacts){
    check(artifact.file.startsWith('output/playwright/ink-appearance-3d-boundaries/')&&!artifact.file.split('/').includes('..'),'Safe boundary artifact');
    check(!seenFiles.has(artifact.file),'Artifact counted twice');seenFiles.add(artifact.file);manifest.set(artifact.file,artifact);
    const bytes=await readFile(root+artifact.file);
    check(bytes.length===artifact.bytes&&sha(bytes)===artifact.sha256,'Boundary bytes/SHA '+artifact.file);
  }
  function nested(value){
    if(!value||typeof value!=='object')return;
    if(typeof value.file==='string'&&value.file.startsWith('output/playwright/ink-appearance-3d-boundaries/')){
      const known=manifest.get(value.file);check(known,'Referenced artifact absent from manifest '+value.file);
      if(value.bytes!==undefined)check(value.bytes===known.bytes,'Referenced artifact size differs');
      if(value.sha256!==undefined)check(value.sha256===known.sha256,'Referenced artifact SHA differs');
    }
    for(const child of Object.values(value))nested(child);
  }
  nested(report.cases);
  for(const artifact of report.metadataFiles)nested(await json(root+artifact.file));
  totals.rawFiles+=report.rawFiles.length;totals.rawBytes+=report.rawFiles.reduce((n,v)=>n+v.bytes,0);
  totals.metadataFiles+=report.metadataFiles.length;totals.metadataBytes+=report.metadataFiles.reduce((n,v)=>n+v.bytes,0);
  totals.shaderArchives+=report.sourceArtifacts.length;
  report.sourceArtifacts.forEach(v=>sourceHashes.add(v.sha256));
  sessions.push({scope:campaign.scope,job:campaign.job,exitCode:0,report:campaign.reportName,reportSha256:sha(await readFile(directory+campaign.reportName)),
    cases:report.cases.map(v=>({name:v.name,ok:v.ok,actualPopulation:v.actualPopulation,kind:v.kind,profile:v.profile,qualification:v.qualification})),
    qualification:report.qualification,artifacts:{rawFiles:report.rawFiles.length,metadataFiles:report.metadataFiles.length,shaderArchives:report.sourceArtifacts.length}});
}
const result={ok:true,phase:'m5-boundary-archive-integrity',generatedAt:new Date().toISOString(),cpu:{job:cpuJob,exitCode:0,cases:expectedCases,
  reportSha256:sha(await readFile(directory+'proxy-boundaries-cpu-result.json'))},sessions,totals:{...totals,distinctShaderSources:sourceHashes.size},
  allSizesAndHashesVerified:true,historicalInputs:histories,sourceAndTestFiles:312,sourceAndTestsUnchanged:true,
  storedSourceAndTestHashes:311,assetOutsideStoredInputLists:{file:omittedAsset,sha256:assetHash,checkedBeforeCpu:true,checkedAfterCpu:false,checkedBeforeAndAfterGpu:true,checkedCurrently:true},
  qualification:'Archive/provenance verification only. Category, node and support qualifications remain those of their exact campaign reports; no numerical replay, native ray/winner, G/O, application or performance qualification.'};
const output=directory+'proxy-boundaries-evidence.json';
for(let n=1;;n++)try{await copyFile(output,directory+'proxy-boundaries-evidence-history-'+n+'.json',constants.COPYFILE_EXCL);break;}
catch(error){if(error.code==='ENOENT')break;if(error.code!=='EEXIST')throw error;}
await writeFile(output,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({ok:result.ok,phase:result.phase,cpu:result.cpu,sessions:sessions.map(v=>({scope:v.scope,job:v.job,cases:v.cases.length})),totals:result.totals,
  exactHistoricalInputs:histories.length,sourceAndTestsUnchanged:result.sourceAndTestsUnchanged}));
