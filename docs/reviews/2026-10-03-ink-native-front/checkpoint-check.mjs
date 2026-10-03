// Inspect saved N1 evidence and documentation only. No oracle, solver or GPU replay.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,readdir,stat,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {root,directory,sha,sourceHashes} from './inventory.mjs';

const json=async path=>JSON.parse(await readFile(path,'utf8'));
const gpu=await json(directory+'gpu-result.json');
const software=await json(directory+'software-result.json');
const evidence=await json(directory+'evidence.json');
const before=await sourceHashes();
assert.equal(Object.keys(before).length,314);
assert.deepEqual(before,software.sourceHashesAfter);
assert.deepEqual(before,gpu.sourceHashesAfter);
assert.deepEqual(gpu.sourceHashesBefore,gpu.sourceHashesAfter);
assert.equal(gpu.ok,true);assert.equal(software.ok,true);assert.equal(evidence.ok,true);
assert.deepEqual(software.tests,{passed:1210,files:156});
const acquired=await json(root+'docs/reviews/2026-10-03-reset-telemetry-3d/green-software-result.json');
for(const [file,hash] of Object.entries(acquired.sourceHashesAfter)){
  if(file!=='src/render3d.ts')assert.equal(before[file],hash,'Previously acquired source/test '+file);
}
assert.equal(Object.keys(before).length-Object.keys(acquired.sourceHashesAfter).length,2);

const artifactRefs=[...gpu.rawFiles,...gpu.metadata,...gpu.sources,...gpu.exactInputs];
assert.deepEqual(evidence.artifacts,artifactRefs);
assert.equal(artifactRefs.length,253);
let archiveBytes=0;const seen=new Set();
for(const item of artifactRefs){
  assert.ok(!seen.has(item.file),'Unique artifact '+item.file);seen.add(item.file);
  const bytes=await readFile(root+item.file);
  assert.equal(bytes.length,item.bytes,item.file);assert.equal(sha(bytes),item.sha256,item.file);archiveBytes+=bytes.length;
}
for(const [file,hash] of Object.entries(gpu.inputHashesBefore)){
  assert.equal(sha(await readFile(root+file)),hash,'Frozen runtime input '+file);
}
assert.deepEqual(gpu.inputHashesBefore,gpu.inputHashesAfter);
assert.equal(Object.keys(gpu.inputHashesBefore).length,19);
const ignored=execFileSync('git',['-C',root,'check-ignore','--stdin'],{input:gpu.rawFiles.map(v=>v.file).join('\n')+'\n',encoding:'utf8'}).trim().split('\n').sort();
assert.deepEqual(ignored,gpu.rawFiles.map(v=>v.file).sort());

const red=await json(directory+'software-result-1791018902866.json');
assert.equal(red.ok,false);assert.equal(red.sourcesUnchanged,true);assert.equal(red.inputsUnchanged,true);
assert.match(red.failure,/typescript\/bin\/tsc --noEmit/);
assert.ok(red.steps.some(v=>v.name==='native oracle'&&v.exitCode===0));
assert.ok(red.steps.some(v=>v.name==='lint'&&v.exitCode===0));
assert.ok(!red.steps.some(v=>['typecheck','build','tests'].includes(v.name)));
assert.equal(sha(await readFile(directory+'render3d-before-typefix.ts.history-1')),red.sourceHashesAfter['src/render3d.ts']);
for(const [file,hash] of Object.entries(red.sourceHashesAfter))if(file!=='src/render3d.ts')assert.equal(before[file],hash,'Red unchanged source/test '+file);

const cpuRoot=root+'output/playwright/ink-native-front-cpu/';let cpuReports=0,cpuInputs=0;
for(const id of await readdir(cpuRoot)){
  const report=await json(cpuRoot+id+'/result.json');
  assert.equal(report.ok,true);assert.equal(report.cases.length,40);assert.equal(report.sourcesUnchanged,true);
  assert.deepEqual(report.sourceHashesBefore,report.sourceHashesAfter);cpuReports++;
  for(const [file,hash] of Object.entries(report.sourceHashesBefore)){
    assert.equal(sha(await readFile(cpuRoot+id+'/inputs/'+file)),hash,'Immutable CPU input '+id+'/'+file);cpuInputs++;
  }
}
assert.equal(cpuReports,2);
const finalReview=await readFile(directory+'final-review.md','utf8');
assert.equal(sha(finalReview),'4abade9ff64484f4b8358e5da7b64689240e0052c546d1417e33bc753d199491');
assert.match(finalReview,/Avis favorable dans le périmètre/);
assert.match(finalReview,/explicitement incomplète/);
let links=0,syntaxFiles=0;
for(const name of await readdir(directory)){
  if(name.endsWith('.mjs')){execFileSync(process.execPath,['--check',directory+name],{cwd:root,stdio:'pipe'});syntaxFiles++;}
  if(!name.endsWith('.md'))continue;
  const path=directory+name,contents=await readFile(path,'utf8');
  for(const match of contents.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)){
    const target=match[1].replace(/^<|>$/g,'');
    if(/^[a-z][a-z0-9+.-]*:/i.test(target)||target.startsWith('#'))continue;
    const local=resolve(dirname(path),decodeURIComponent(target.split('#')[0]));
    assert.ok((await stat(local)).isFile(),'Local Markdown link '+path+' -> '+target);links++;
  }
}
execFileSync('git',['-C',root,'diff','--check'],{stdio:'pipe'});
const after=await sourceHashes();assert.deepEqual(before,after);
for(const [file,hash] of Object.entries(gpu.inputHashesBefore))assert.equal(sha(await readFile(root+file)),hash);
const documentationHashes={};
for(const path of ['AGENTS.md','ROADMAP.md','docs/reviews/2026-10-03-ink-appearance-3d/README.md',...['README.md','final-review.md','consolidate.mjs','checkpoint-check.mjs'].map(name=>'docs/reviews/2026-10-03-ink-native-front/'+name)])documentationHashes[path]=sha(await readFile(root+path));
const result={ok:true,generatedAt:new Date().toISOString(),scope:'saved-N1-checkpoint-integrity-only',sourceAndTestFiles:314,artifactReferences:253,artifactBytes:archiveBytes,rawFilesIgnored:ignored.length,frozenRuntimeInputs:19,immutableCpuReports:cpuReports,immutableCpuInputs:cpuInputs,syntaxFiles,localMarkdownLinks:links,redPreserved:true,oldSourcesAndAssertionsPreserved:true,finalReviewSHA256:sha(finalReview),documentationHashes,evidenceSHA256:sha(await readFile(directory+'evidence.json')),sourceHashes:after,noCPUOracleOrGPUReplay:true};
await writeFile(directory+'checkpoint-result.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({...result,sourceHashes:undefined,documentationHashes:undefined}));
