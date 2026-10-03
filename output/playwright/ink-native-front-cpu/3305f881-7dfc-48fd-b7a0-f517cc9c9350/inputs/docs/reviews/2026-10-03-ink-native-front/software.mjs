// Root only, one bounded Portly job; freezes all source/test files during checks.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {directory,root,sourceHashes,inputHashes,sha} from './inventory.mjs';
const expectedCases=Number(process.argv.find(v=>v.startsWith('--expected-cases='))?.split('=')[1]);
const expectedTests=Number(process.argv.find(v=>v.startsWith('--expected-tests='))?.split('=')[1]);
assert.ok(Number.isInteger(expectedCases)&&expectedCases>0&&Number.isInteger(expectedTests)&&expectedTests>1198,'Declare exact new oracle/test counts before checks');
const before=await sourceHashes(),inputsBefore=await inputHashes(),steps=[];
const acquired=JSON.parse(await readFile(root+'docs/reviews/2026-10-03-reset-telemetry-3d/green-software-result.json','utf8'));
const allowed=new Set(['src/render3d.ts','src/inkProxyProducer3d.ts']);
for(const [file,hash] of Object.entries(acquired.sourceHashesAfter))if(!allowed.has(file))assert.equal(sha(await readFile(root+file)),hash,'Acquired source/test changed '+file);
const run=(name,args)=>{execFileSync(process.execPath,args,{cwd:root,stdio:'inherit',maxBuffer:8*1024*1024});steps.push({name,exitCode:0});};
let result={ok:false};
try{
  for(const name of (await readdir(directory)).filter(name=>name.endsWith('.mjs')))run('syntax '+name,['--check',directory+name]);
  run('native oracle',[directory+'run-cpu-native-front-oracle.mjs','--phase=cpu','--expected-cases='+expectedCases]);
  run('lint',[root+'node_modules/eslint/bin/eslint.js','.']);
  run('typecheck',[root+'node_modules/typescript/bin/tsc','--noEmit']);
  run('build',[root+'node_modules/vite/bin/vite.js','build']);
  run('tests',[root+'node_modules/vitest/vitest.mjs','run','--reporter=json','--outputFile='+directory+'tests-result.json']);
  const tests=JSON.parse(await readFile(directory+'tests-result.json','utf8'));
  assert.equal(tests.success,true);assert.equal(tests.numFailedTests,0);assert.equal(tests.numPassedTests,expectedTests);
  result={ok:true,tests:{passed:tests.numPassedTests,files:tests.testResults.length},expectedCases,expectedTests};
}catch(error){result.failure=error.stack||String(error);}
const after=await sourceHashes(),inputsAfter=await inputHashes();
Object.assign(result,{generatedAt:new Date().toISOString(),steps,sourceHashesBefore:before,sourceHashesAfter:after,inputHashesBefore:inputsBefore,inputHashesAfter:inputsAfter,sourcesUnchanged:JSON.stringify(before)===JSON.stringify(after),inputsUnchanged:JSON.stringify(inputsBefore)===JSON.stringify(inputsAfter),oldAssertionsUnchanged:true});
result.ok=Boolean(result.ok&&result.sourcesUnchanged&&result.inputsUnchanged);
await writeFile(directory+'software-result-'+Date.now()+'.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'});
if(result.ok)await writeFile(directory+'software-result.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({ok:result.ok,tests:result.tests,steps:steps.length,sourcesUnchanged:result.sourcesUnchanged,inputsUnchanged:result.inputsUnchanged,failure:result.failure}));process.exitCode=result.ok?0:1;
