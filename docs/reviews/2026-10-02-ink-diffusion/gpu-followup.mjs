/** New follow-up only. Root runs this bounded launcher under Portly after freezing sources. */
import { createHash } from 'node:crypto';
import { readdir,readFile,writeFile,mkdir,copyFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const directory=fileURLToPath(new URL('.',import.meta.url));
const base=(process.argv.find(v=>/^https?:/.test(v))||'http://127.0.0.1:4186').replace(/\/$/,'');
const dense64=process.argv.includes('--dense64'),runTag=Date.now().toString(36);
const output=root+'output/playwright/ink-diffusion-followup/';
async function filesIn(folder){
 const paths=[];for(const e of await readdir(folder,{withFileTypes:true})){
  const path=folder+'/'+e.name;if(e.isDirectory())paths.push(...await filesIn(path));else if(/\.(ts|wgsl)$/.test(e.name))paths.push(path);
 }return paths.sort();
}
const productFiles=[...await filesIn(root+'src'),...await filesIn(root+'tests')];
const harnessFiles=['gpu-followup.mjs','browser-gpu-followup.mjs','oracle.mjs','oracle-cases.mjs'].map(p=>directory+p);
const contractFiles=['ink-diffusion-m3-2026-10-02.md','fluid-material-ink-2026-10-02.md','ink-appearance-m2-2026-10-02.md'].map(p=>root+'docs/contracts/'+p);
async function hashes(files){return Object.fromEntries(await Promise.all(files.map(async path=>[path.replace(root,''),createHash('sha256').update(await readFile(path)).digest('hex')])));}
const before=await hashes(productFiles),inputsBefore=await hashes([...harnessFiles,...contractFiles]);
const pageErrors=[],gpuEvents=[],consoleErrors=[];let browser,report;
await mkdir(output,{recursive:true});
try{
 const {chromium}=await import('playwright');browser=await chromium.launch({headless:false,args:['--enable-unsafe-webgpu']});
 const page=await browser.newPage({viewport:{width:1024,height:768}});
 page.on('pageerror',error=>pageErrors.push(error.stack||error.message));
 page.on('console',message=>{if(message.type()==='log')console.log(message.text());else if(message.type()==='error')consoleErrors.push(message.text());});
 await page.route('**/@vite/client',route=>route.fulfill({contentType:'application/javascript',body:''}));
 await page.exposeFunction('recordM3FollowupGpuEvent',event=>gpuEvents.push(event));
 await page.exposeFunction('saveM3FollowupVector',async(name,base64)=>{
  if(!/^[a-z0-9-]+$/.test(name)||typeof base64!=='string')throw Error('Invalid follow-up vector');
  const data=Buffer.from(base64,'base64');if(data.length>12000*16||data.length%4)throw Error('Invalid follow-up vector size');
  const path=output+runTag+'-'+name+'.bin';await writeFile(path,data);
  return {path:path.replace(root,''),bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')};
 });
 await page.goto(base+'/docs/reviews/2026-10-02-ink-diffusion/probe.html');
 report=await page.evaluate(async options=>{
  const {runGpuFollowup}=await import('/docs/reviews/2026-10-02-ink-diffusion/browser-gpu-followup.mjs');
  return runGpuFollowup(options);
 },{dense64});
}catch(error){report={ok:false,failure:error.stack||String(error)};}
finally{await browser?.close();}
const after=await hashes(productFiles),inputsAfter=await hashes([...harnessFiles,...contractFiles]);
const unexpectedGpuEvents=gpuEvents.filter(event=>!event.expected);
Object.assign(report,{base,dense64,finishedAt:new Date().toISOString(),productSourceHashesBefore:before,productSourceHashesAfter:after,
 inputsBefore,inputsAfter,sourcesUnchanged:JSON.stringify(before)===JSON.stringify(after),inputsUnchanged:JSON.stringify(inputsBefore)===JSON.stringify(inputsAfter),
 pageErrors,gpuEvents,unexpectedGpuEvents,consoleErrors,
 scope:'GPU follow-up only; existing CPU/GPU600 results untouched; diagnostic operator and true SimGPU gates',
 hardwareOOMClaim:false,mechanicalRollbackClaim:false,performanceQualification:false});
report.ok=Boolean(report.ok&&report.sourcesUnchanged&&report.inputsUnchanged&&!pageErrors.length&&!unexpectedGpuEvents.length);
const latest=directory+'gpu-followup-result.json';
try{await copyFile(latest,directory+'gpu-followup-history-'+runTag+'.json',constants.COPYFILE_EXCL);}catch(error){if(error.code!=='ENOENT')throw error;}
await writeFile(output+runTag+'-gpu-followup-result.json',JSON.stringify(report,null,2)+'\n');
await writeFile(latest,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({ok:report.ok,dense64,cases:report.cases?.length,sourcesUnchanged:report.sourcesUnchanged,
 inputsUnchanged:report.inputsUnchanged,pageErrors,unexpectedGpuEvents,failure:report.failure}));
process.exitCode=report.ok?0:1;
