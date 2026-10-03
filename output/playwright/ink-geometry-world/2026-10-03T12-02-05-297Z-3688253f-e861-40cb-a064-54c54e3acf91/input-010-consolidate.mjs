// Independent post-campaign replay of raw geometry packages, no GPU execution.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {directory,root,sha,sourceHashes} from './inventory.mjs';
import {geometryReference,decodeGeometryDescriptorWords,decodeGeometryQueryWords,decodeGeometryNodes,compareGeometryBuild,compareGeometryQueries} from './geometry-oracle.mjs';
const softwareReport=process.argv.find(v=>v.startsWith('--software-report='))?.slice(18)??'software-result.json';
assert.match(softwareReport,/^software-result(?:-[0-9]+)?\.json$/);
const software=JSON.parse(await readFile(directory+softwareReport,'utf8'));assert.equal(software.ok,true);
assert.deepEqual(await sourceHashes(),software.sourceHashesAfter);
const reports=[],gpuReportArtifacts=[];for(const scope of['fixtures','nominal','growth']){
  const prefix='--'+scope+'-report=',name=process.argv.find(v=>v.startsWith(prefix))?.slice(prefix.length)??'gpu-result-'+scope+'.json';
  assert.match(name,new RegExp('^gpu-result-'+scope+'(?:-[A-Za-z0-9-]+)?\\.json$'),'Select a preserved '+scope+' report');
  const bytes=await readFile(directory+name),report=JSON.parse(bytes.toString('utf8'));
  assert.equal(report.ok,true);assert.equal(report.scope,scope);assert.equal(report.softwareReport??'software-result.json',softwareReport);assert.deepEqual(report.sourceHashesAfter,software.sourceHashesAfter);assert.deepEqual(report.inputHashesAfter,software.inputHashesAfter);reports.push(report);
  gpuReportArtifacts.push({file:(directory+name).slice(root.length),bytes:bytes.length,sha256:sha(bytes)});
}
const artifacts=new Map(),cases=[],sourcePackages=new Map();
function walk(value){if(!value||typeof value!=='object')return;if(typeof value.file==='string'&&Number.isInteger(value.bytes)&&typeof value.sha256==='string'){const old=artifacts.get(value.file);if(old)assert.deepEqual(old,{file:value.file,bytes:value.bytes,sha256:value.sha256});else artifacts.set(value.file,{file:value.file,bytes:value.bytes,sha256:value.sha256});}
  if(value.packageRaw&&value.queryRaw&&value.diRaw&&value.reference&&value.plan)cases.push(value);
  if(Array.isArray(value.observations)){const entry=value.sourceLayout?.find(e=>e.key==='packetRaw'),source=value.descriptorRaw?{artifact:value.descriptorRaw,offset:0,bytes:value.descriptorRaw.bytes}:entry&&value.raw?{artifact:value.raw,offset:entry.offset,bytes:entry.bytes}:null;if(source)for(const observation of value.observations)if(observation.packageRaw)sourcePackages.set(observation.packageRaw.file,source);}
  for(const child of Object.values(value))walk(child);
}
walk(software);reports.forEach(walk);gpuReportArtifacts.forEach(walk);
for(const [file,expected]of Object.entries(software.sourceHashesAfter))assert.equal(sha(await readFile(root+file)),expected,'Frozen source '+file);
for(const [file,expected]of Object.entries(software.inputHashesAfter))assert.equal(sha(await readFile(root+file)),expected,'Frozen input '+file);
for(const artifact of artifacts.values()){const bytes=await readFile(root+artifact.file);assert.equal(bytes.length,artifact.bytes,artifact.file);assert.equal(sha(bytes),artifact.sha256,artifact.file);}
const uniqueCases=[...new Map(cases.map(c=>[c.packageRaw.file,c])).values()],replayed=[];
for(const c of uniqueCases){
  const packageBytes=await readFile(root+c.packageRaw.file),queryBytes=await readFile(root+c.queryRaw.file),diBytes=await readFile(root+c.diRaw.file),words=new Uint32Array(packageBytes.buffer.slice(packageBytes.byteOffset,packageBytes.byteOffset+packageBytes.byteLength)),queryWords=new Uint32Array(queryBytes.buffer.slice(queryBytes.byteOffset,queryBytes.byteOffset+queryBytes.byteLength)),diWords=new Uint32Array(diBytes.buffer.slice(diBytes.byteOffset,diBytes.byteOffset+diBytes.byteLength));
  assert.equal(words.byteLength,c.plan.packageBytes);assert.equal(diWords.length,16);assert.ok(words.subarray(0,16).every((v,i)=>v===diWords[i]));
  const floats=new Float32Array(words.buffer),clip={min:Array.from(floats.subarray(64,67)),max:Array.from(floats.subarray(68,71)),tapXZ:[floats[67],floats[71]],lip:floats[72]},queries=c.reference.queries.map(q=>q.query),identity=c.sourceIdentity;
  const statusNames={1:'complete',2:'unsupported',3:'unresolved',5:'faulted'},rawDiagnostic={faultFlags:diWords[1],geometryRevision:diWords[14],submittedGeometryRevision:diWords[14],capacity:diWords[11],drawCount:diWords[3],valid:diWords[4],absent:diWords[5],invalid:diWords[6],outside:diWords[7],componentStatus:statusNames[diWords[15]]};
  for(const [key,value]of Object.entries(rawDiagnostic))assert.equal(c.diagnostic[key],value,'Raw DI/JSON mismatch '+c.name+' '+key);assert.equal(diWords[0],1);assert.equal(words[77],diWords[14]);assert.equal(words[78],c.plan.leafCount);assert.equal(diWords[10],c.plan.nodeCount);
  const sourcePackage=sourcePackages.get(c.packageRaw.file);assert.ok(sourcePackage,'Original proxy package attribution '+c.name);const sourceBytes=await readFile(root+sourcePackage.artifact.file),original=new Uint32Array(sourceBytes.buffer.slice(sourceBytes.byteOffset+sourcePackage.offset,sourceBytes.byteOffset+sourcePackage.offset+sourcePackage.bytes));assert.equal(original.length,64+20*c.plan.capacity);assert.ok(original.subarray(64).every((v,i)=>v===words[80+i]),'Original/G descriptor copy '+c.name);
  for(const [at,key]of[[11,'capacity'],[12,'materialEpoch'],[13,'submittedMaterialRevision'],[20,'ownerGeneration'],[21,'physicalRevision'],[22,'geometryRevision']]){assert.equal(words[at],identity[key],'Raw source token '+c.name+' '+key);assert.equal(original[at],identity[key],'Original source token '+c.name+' '+key);}assert.equal(original[14],identity.renderProducerRevision);assert.ok(original.subarray(20,32).every((v,i)=>v===words[20+i]));assert.equal(original[2],words[2]);
  assert.equal(words[14],rawDiagnostic.geometryRevision);assert.equal(words[2],words[24]);
  const diagnostic={...rawDiagnostic,current:c.diagnostic.current,liquidStatus:'unresolved',visibilityStatus:'not-evaluated'};
  const reference=geometryReference({records:decodeGeometryDescriptorWords(words.subarray(80,80+20*c.plan.capacity),c.plan.capacity),capacity:c.plan.capacity,drawCount:words[3],clip,queries,identity});
  const actual=decodeGeometryQueryWords(queryWords,queries.length,c.plan.componentCapacity),build=compareGeometryBuild({reference,nodes:decodeGeometryNodes(words,c.plan.capacity),diagnostic,identity}),query=compareGeometryQueries({reference,actual,identity,diagnostic,queryRevision:c.queryRevision,budgetScale:c.plan.budgetScale});
  assert.equal(build.ok,true,JSON.stringify({name:c.name,build}));assert.equal(query.ok,true,JSON.stringify({name:c.name,query}));replayed.push({name:c.name,build,query,queries:actual.length,complete:actual.filter(q=>q.componentStatus==='complete').length,useful:actual.filter(q=>q.componentStatus==='complete'&&q.count>0).length,refusals:actual.filter(q=>q.componentStatus!=='complete').map(q=>({queryId:q.queryId,status:q.componentStatus,reason:q.reason}))});
}
const raw=[...artifacts.values()].filter(a=>a.file.endsWith('.u32')),result={ok:true,generatedAt:new Date().toISOString(),softwareReport,gpuReportArtifacts,softwareTests:software.tests,scopes:reports.map(r=>({scope:r.scope,runTag:r.runTag,softwareJob:r.softwareJob,cases:r.cases.length,hardware:r.cases.map(c=>c.hardware)})),frozenSourceCount:Object.keys(software.sourceHashesAfter).length,frozenInputCount:Object.keys(software.inputHashesAfter).length,artifactCount:artifacts.size,rawCount:raw.length,rawBytes:raw.reduce((n,r)=>n+r.bytes,0),replayed,
  qualification:{proxyComponent:true,liquid:false,visibility:false,optics:false,nativeAppearance:false,performance:false},sourceSessionGenerationAuthority:'historical host source under its gate, not synthesized from GPU tokens',artifacts:[...artifacts.values()].sort((a,b)=>a.file.localeCompare(b.file))};
await writeFile(directory+'consolidation-result.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({ok:true,cases:replayed.length,artifactCount:result.artifactCount,rawCount:raw.length,rawBytes:result.rawBytes,frozenSourceCount:result.frozenSourceCount,frozenInputCount:result.frozenInputCount}));
