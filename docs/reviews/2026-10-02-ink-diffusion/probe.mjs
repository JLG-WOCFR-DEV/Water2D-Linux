/** Launcher only: root runs under Portly after source freeze, one explicit phase at a time. */
import { createHash } from 'node:crypto';
import { access,copyFile,mkdir,readdir,readFile,writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { oracleReport } from './oracle-cases.mjs';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const directory=fileURLToPath(new URL('.',import.meta.url));
const output=root+"output/playwright/ink-diffusion/",runTag=Date.now().toString(36);
await mkdir(output,{recursive:true});
const phase=process.argv.find(v=>v.startsWith('--phase='))?.slice(8);
if (!['software','cpu','gpu'].includes(phase)) throw Error('Explicit --phase=software|cpu|gpu required; root launches via Portly sequentially');
const scope=process.argv.find(v=>v.startsWith("--scope="))?.slice(8)||"full";
if(!["full","isolated"].includes(scope))throw Error("Invalid --scope=full|isolated");
const base=(process.argv.find(v=>/^https?:/.test(v))||'http://127.0.0.1:4186').replace(/\/$/,'');
async function sourceFiles(folder) {
  const result=[];
  for (const entry of await readdir(folder,{withFileTypes:true})) {
    const path=folder+'/'+entry.name;
    if (entry.isDirectory()) result.push(...await sourceFiles(path));
    else if (/\.(ts|wgsl|mjs|html|md)$/.test(entry.name)) result.push(path);
  }
  return result.sort();
}
const files=[...await sourceFiles(root+'src'),...(await sourceFiles(directory)).filter(path=>!/\/(?:app-probe|browser-app)\.mjs$/.test(path)),
  root+'docs/contracts/ink-diffusion-m3-2026-10-02.md',root+'docs/contracts/fluid-material-ink-2026-10-02.md',
  root+'docs/contracts/ink-appearance-m2-2026-10-02.md'];
async function hashes() {
  return Object.fromEntries(await Promise.all(files.map(async path=>[path.replace(root,''),createHash('sha256').update(await readFile(path)).digest('hex')])));
}
async function archive(path) {
  try {await access(path);} catch(error){if(error.code==='ENOENT')return;throw error;}
  for(let index=1;;index++){
    try{await copyFile(path,path.slice(0,-5)+`-history-${index}.json`,constants.COPYFILE_EXCL);return;}
    catch(error){if(error.code!=='EEXIST')throw error;}
  }
}
const before=await hashes(),pageErrors=[],gpuErrors=[];
let report,browser;
try {
  if(phase==='software') report=oracleReport();
  else {
    const {chromium}=await import('playwright');
    browser=await chromium.launch({headless:false,args:['--enable-unsafe-webgpu']});
    const page=await browser.newPage({viewport:{width:1024,height:768}});
    page.on('pageerror',error=>pageErrors.push(error.stack||error.message));
    page.on('console',message=>{if(message.type()==='log')process.stdout.write(message.text()+'\n');});
    await page.route('**/@vite/client',route=>route.fulfill({contentType:'application/javascript',body:''}));
    await page.exposeFunction('recordM3GpuError',message=>gpuErrors.push(String(message)));
    await page.exposeFunction("saveM3Vector",async(name,base64)=>{
      if(!/^[a-z0-9-]+$/.test(name)||typeof base64!=="string")throw Error("Invalid raw-vector archive");
      const bytes=Buffer.from(base64,"base64");
      if(bytes.length>12000*4||bytes.length%4)throw Error("Raw-vector archive exceeds CAP");
      const path=output+runTag+"-"+name+".f32";await writeFile(path,bytes);return path.replace(root,"");
    });
    await page.goto(base+'/docs/reviews/2026-10-02-ink-diffusion/probe.html');
    report=await page.evaluate(async ({phase,scope})=>{
      const {runProbe}=await import('/docs/reviews/2026-10-02-ink-diffusion/browser-probe.mjs');
      return await runProbe({phase,scope});
    },{phase,scope});
  }
}catch(error){report={ok:false,failure:error.stack||String(error)};}
finally{await browser?.close();}
if(phase==="gpu"&&report.ok){
  try{
    const cpu=JSON.parse(await readFile(directory+"cpu-result.json","utf8"));
    if(!cpu.ok||JSON.stringify(cpu.sourceHashesBefore)!==JSON.stringify(before))throw Error("CPU raw proof absent, failed, or source hashes differ");
    const cpuCases=new Map(cpu.cases.filter(c=>c.vector).map(c=>[c.name,c])),parity=[];
    for(const item of report.cases.filter(c=>c.vector)){
      const prior=cpuCases.get(item.name);if(!prior||prior.vector.concentrations!==item.vector.concentrations)throw Error("CPU parity fixture missing: "+item.name);
      const a=await readFile(root+prior.vector.file),b=await readFile(root+item.vector.file);
      if(a.length!==b.length)throw Error("CPU/GPU raw-vector length mismatch");
      if(createHash("sha256").update(a).digest("hex")!==prior.vector.sha256||createHash("sha256").update(b).digest("hex")!==item.vector.sha256)throw Error("Raw-vector signature changed");
      let maximum=0,index=-1;for(let i=0;i<a.length/4;i++){const error=Math.abs(a.readFloatLE(i*4)-b.readFloatLE(i*4));if(!Number.isFinite(error))throw Error("Nonfinite raw parity");if(error>maximum){maximum=error;index=i;}}
      if(maximum>2e-5)throw Error("CPU/GPU fixed-graph parity exceeds2e-5: "+item.name);
      parity.push({name:item.name,pass:true,error:maximum,index,cpuVector:prior.vector,gpuVector:item.vector});
    }
    report.parity=parity;report.coverage.cpuGpuFixedGraphParity=true;
  }catch(error){report.ok=false;report.failure=error.stack||String(error);}
}
const after=await hashes();
Object.assign(report,{phase,scope,base,sourceHashesBefore:before,sourceHashesAfter:after,
  sourcesUnchanged:JSON.stringify(before)===JSON.stringify(after),pageErrors,gpuErrors});
report.ok=Boolean(report.ok&&report.sourcesUnchanged&&!pageErrors.length&&!gpuErrors.length);
await mkdir(directory,{recursive:true});
await archive(directory+phase+'-result.json');
await writeFile(directory+phase+'-result.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({ok:report.ok,phase,sourcesUnchanged:report.sourcesUnchanged,cases:report.cases?.length,
  runtimes:report.runtimes?.length,coverage:report.coverage,failure:report.failure,pageErrors,gpuErrors}));
process.exitCode=report.ok?0:1;
