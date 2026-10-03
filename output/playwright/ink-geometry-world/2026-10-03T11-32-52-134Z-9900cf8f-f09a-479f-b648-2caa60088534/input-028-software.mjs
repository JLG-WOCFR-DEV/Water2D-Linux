// Parent only: one Portly job after common source/oracle freeze.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,readdir,mkdir} from 'node:fs/promises';
import {directory,root,sourceHashes,inputHashes,sha} from './inventory.mjs';
const expectedCases=Number(process.argv.find(v=>v.startsWith('--expected-cases='))?.split('=')[1]);
const expectedTests=Number(process.argv.find(v=>v.startsWith('--expected-tests='))?.split('=')[1]);
assert.ok(Number.isInteger(expectedCases)&&expectedCases>0&&Number.isInteger(expectedTests)&&expectedTests>1210,'Declare oracle/test counts before new checks');
const before=await sourceHashes(),inputsBefore=await inputHashes(),steps=[];
const acquired=JSON.parse(await readFile(root+'docs/reviews/2026-10-03-ink-native-front/software-result.json','utf8'));
const allowed=new Set(['src/render3d.ts','src/inkProxyGpu3d.ts','src/inkProxyProducer3d.ts','src/sim3d.ts']);
for(const [file,hash] of Object.entries(acquired.sourceHashesAfter))if(!allowed.has(file))assert.equal(sha(await readFile(root+file)),hash,'Acquired source/test changed '+file);
const runTag=new Date().toISOString().replaceAll(/[:.]/g,'-'),snapshotFolder=root+'output/playwright/ink-geometry-world/software-'+runTag+'/';
await mkdir(snapshotFolder,{recursive:true});const exactChangedSources=[];
for(const [file,hash]of Object.entries(before))if(acquired.sourceHashesAfter[file]!==hash){const bytes=await readFile(root+file),target=snapshotFolder+file.replaceAll('/','-')+'.source';assert.equal(sha(bytes),hash);await writeFile(target,bytes,{flag:'wx'});exactChangedSources.push({original:file,file:target.slice(root.length),bytes:bytes.length,sha256:hash});}
const exactInputs=[];for(const [file,hash]of Object.entries(inputsBefore)){const bytes=await readFile(root+file),target=snapshotFolder+'input-'+String(exactInputs.length).padStart(3,'0')+'-'+file.split('/').at(-1)+'.source';assert.equal(sha(bytes),hash);await writeFile(target,bytes,{flag:'wx'});exactInputs.push({original:file,file:target.slice(root.length),bytes:bytes.length,sha256:hash});}
const run=(name,args)=>{execFileSync(process.execPath,args,{cwd:root,stdio:'inherit',maxBuffer:8*1024*1024});steps.push({name,exitCode:0});};
let result={ok:false},testsAttempted=false,testResultArtifact;
try{
  for(const name of (await readdir(directory)).filter(name=>name.endsWith('.mjs')))run('syntax '+name,['--check',directory+name]);
  let acquiredCpu;try{acquiredCpu=JSON.parse(await readFile(directory+'geometry-cpu-result.json','utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
  if(acquiredCpu){assert.equal(acquiredCpu.ok,true);assert.equal(acquiredCpu.caseCount,expectedCases);assert.equal(acquiredCpu.expectedCases,expectedCases);assert.equal(acquiredCpu.sourcesUnchanged,true);for(const name of['geometry-oracle.mjs','run-cpu-geometry-oracle.mjs','geometry-oracle-plan.md']){const file='docs/reviews/2026-10-03-ink-geometry-world/'+name,matches=Object.entries(inputsBefore).filter(([key])=>key.replace(/\/+/g,'/')===file);assert.equal(matches.length,1,'Unique acquired CPU input '+file);assert.equal(matches[0][1],acquiredCpu.sourceHashesAfter[file],'Acquired CPU reference changed '+file);}assert.equal(sha(await readFile(root+acquiredCpu.immutableResult)),sha(await readFile(directory+'geometry-cpu-result.json')),'Acquired CPU immutable result differs');steps.push({name:'geometry oracle',exitCode:0,reused:true,immutableResult:acquiredCpu.immutableResult,caseCount:expectedCases});}
  else run('geometry oracle',[directory+'run-cpu-geometry-oracle.mjs','--phase=cpu','--expected-cases='+expectedCases]);
  run('lint',[root+'node_modules/eslint/bin/eslint.js','.']);
  run('typecheck',[root+'node_modules/typescript/bin/tsc','--noEmit']);
  run('build',[root+'node_modules/vite/bin/vite.js','build']);
  testsAttempted=true;
  run('tests',[root+'node_modules/vitest/vitest.mjs','run','--reporter=json','--outputFile='+snapshotFolder+'tests-result.json']);
  const tests=JSON.parse(await readFile(snapshotFolder+'tests-result.json','utf8'));
  assert.equal(tests.success,true);assert.equal(tests.numFailedTests,0);assert.equal(tests.numPassedTests,expectedTests);
  result={ok:true,tests:{passed:tests.numPassedTests,files:tests.testResults.length},expectedCases,expectedTests};
}catch(error){result.failure=error.stack||String(error);}
if(testsAttempted){
  try{const bytes=await readFile(snapshotFolder+'tests-result.json');testResultArtifact={file:(snapshotFolder+'tests-result.json').slice(root.length),bytes:bytes.length,sha256:sha(bytes)};}
  catch(error){if(error.code!=='ENOENT')throw error;result.ok=false;result.testReportMissing=true;}
}
const after=await sourceHashes(),inputsAfter=await inputHashes();
Object.assign(result,{generatedAt:new Date().toISOString(),runTag,steps,testResultArtifact,sourceHashesBefore:before,sourceHashesAfter:after,inputHashesBefore:inputsBefore,inputHashesAfter:inputsAfter,exactChangedSources,exactInputs,allowedHistoricalEdits:[...allowed],sim3dChangeScope:'readonly real candidate capacity bindings and synchronous consumer validation before adoption; no physical/matter shader edit',sourcesUnchanged:JSON.stringify(before)===JSON.stringify(after),inputsUnchanged:JSON.stringify(inputsBefore)===JSON.stringify(inputsAfter),oldAssertionsUnchanged:true});
result.ok=Boolean(result.ok&&result.sourcesUnchanged&&result.inputsUnchanged);
const immutableReport='software-result-'+Date.now()+'.json';result.immutableReport=immutableReport;
await writeFile(directory+immutableReport,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
if(result.ok){try{await writeFile(directory+'software-result.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'});}catch(error){if(error.code!=='EEXIST')throw error;}}
console.log(JSON.stringify({ok:result.ok,immutableReport,tests:result.tests,steps:steps.length,sourcesUnchanged:result.sourcesUnchanged,inputsUnchanged:result.inputsUnchanged,failure:result.failure}));process.exitCode=result.ok?0:1;
