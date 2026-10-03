// Parent only. New G1 query scope; no historical recipe is invoked.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {directory,root,sha,sourceHashes,inputHashes} from './inventory.mjs';
const job=process.argv.find(v=>v.startsWith('--software-job='))?.slice(15);
assert.match(job??'',/^tmp_[0-9a-f]+$/,'Actual successful software job is required');
const softwareReport=process.argv.find(v=>v.startsWith('--software-report='))?.slice(18)??'software-result.json';
assert.match(softwareReport,/^software-result(?:-[0-9]+)?\.json$/,'Select a preserved software report');
const scope=process.argv.find(v=>v.startsWith('--scope='))?.slice(8);
assert.ok(['fixtures','nominal','growth'].includes(scope),'Declare one finite G1 scope before execution');
const base=process.argv.find(v=>/^https?:/.test(v))??'http://127.0.0.1:4186';
const runTag=new Date().toISOString().replaceAll(/[:.]/g,'-')+'-'+randomUUID();
const output=root+'output/playwright/ink-geometry-world/'+runTag+'/';await mkdir(output,{recursive:true});
const software=JSON.parse(await readFile(directory+softwareReport,'utf8'));assert.equal(software.ok,true);
const before=await sourceHashes(),inputsBefore=await inputHashes();assert.deepEqual(before,software.sourceHashesAfter);assert.deepEqual(inputsBefore,software.inputHashesAfter);
const sources=[],rawFiles=[],metadata=[],pageErrors=[],gpuErrors=[],exactInputs=[];
for(const [file,hash] of Object.entries(inputsBefore)){
  const bytes=await readFile(root+file);assert.equal(sha(bytes),hash);
  const target=output+'input-'+String(exactInputs.length).padStart(3,'0')+'-'+file.split('/').at(-1);
  await writeFile(target,bytes,{flag:'wx'});exactInputs.push({original:file,file:target.slice(root.length),bytes:bytes.length,sha256:hash});
}
let browser,report,browserVersion;
const valid=name=>typeof name==='string'&&/^[a-z0-9-]+$/.test(name);
async function artifact(name,bytes,ext){assert.ok(valid(name));const file=output+name+'.'+ext;await writeFile(file,bytes,{flag:'wx'});return{file:file.slice(root.length),bytes:bytes.length,sha256:sha(bytes)};}
try{
  const {chromium}=await import('playwright');browser=await chromium.launch({headless:false,args:['--enable-unsafe-webgpu']});browserVersion=browser.version();
  const page=await browser.newPage({viewport:{width:1024,height:768}});
  page.on('pageerror',e=>pageErrors.push(e.stack||e.message));page.on('console',m=>{if(m.type()==='log')process.stdout.write(m.text()+'\n');});
  await page.route('**/@vite/client',route=>route.fulfill({contentType:'application/javascript',body:''}));
  await page.exposeFunction('recordM5ProxyGpuError',m=>gpuErrors.push(String(m)));
  await page.exposeFunction('saveM5ProxyRaw',async(name,base64)=>{const bytes=Buffer.from(base64,'base64');assert.ok(bytes.length<=32*1024*1024&&bytes.length%4===0);const result=await artifact(name,bytes,'u32');rawFiles.push(result);return result.file;});
  await page.exposeFunction('saveM5ProxyMetadata',async(name,value)=>{const bytes=Buffer.from(JSON.stringify(value,null,2)+'\n');assert.ok(bytes.length<=16*1024*1024);const result=await artifact(name,bytes,'json');metadata.push(result);return result;});
  await page.exposeFunction('saveM5ProxySource',async(name,code)=>{assert.ok(typeof code==='string');const bytes=Buffer.from(code),hash=sha(bytes),existing=sources.find(v=>v.sha256===hash);if(existing)return existing;assert.ok(bytes.length<=512*1024);const result=await artifact(name+'-'+hash.slice(0,16),bytes,'wgsl');sources.push(result);return result;});
  await page.goto(base+'/docs/reviews/2026-10-03-ink-geometry-world/geometry-world.html');
  report=await page.evaluate(async scope=>await(await import('/docs/reviews/2026-10-03-ink-geometry-world/browser-geometry-world.mjs')).runGeometryWorld({scope}),scope);
}catch(error){report={ok:false,failure:error.stack||String(error)};}finally{await browser?.close();}
const after=await sourceHashes(),inputsAfter=await inputHashes();
Object.assign(report,{scope,runTag,generatedAt:new Date().toISOString(),softwareJob:job,softwareReport,browserVersion,sourceHashesBefore:before,sourceHashesAfter:after,inputHashesBefore:inputsBefore,inputHashesAfter:inputsAfter,sourcesUnchanged:JSON.stringify(before)===JSON.stringify(after),inputsUnchanged:JSON.stringify(inputsBefore)===JSON.stringify(inputsAfter),rawFiles,metadata,sources,exactInputs,pageErrors,gpuErrors});
report.ok=Boolean(report.ok&&report.sourcesUnchanged&&report.inputsUnchanged&&!pageErrors.length&&!gpuErrors.length);
const immutableReport='gpu-result-'+scope+'-'+runTag+'.json';report.immutableReport=immutableReport;
await writeFile(directory+immutableReport,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
if(report.ok){try{await writeFile(directory+'gpu-result-'+scope+'.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});}catch(error){if(error.code!=='EEXIST')throw error;}}
console.log(JSON.stringify({ok:report.ok,scope,runTag,immutableReport,cases:report.cases?.length,rawFiles:rawFiles.length,metadata:metadata.length,sources:sources.length,qualification:report.qualification,pageErrors,gpuErrors,failure:report.failure}));process.exitCode=report.ok?0:1;
