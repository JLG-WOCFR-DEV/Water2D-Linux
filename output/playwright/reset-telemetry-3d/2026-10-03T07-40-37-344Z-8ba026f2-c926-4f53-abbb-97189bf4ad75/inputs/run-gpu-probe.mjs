// Parent-only bounded launcher. Reuses the Portly-managed Vite server; no server startup.
import {createHash,randomUUID} from 'node:crypto';
import {access,copyFile,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const directory=fileURLToPath(new URL('.',import.meta.url));
const phase=process.argv.find(v=>v.startsWith('--phase='))?.slice(8);
if(phase!=='gpu')throw Error('Explicit --phase=gpu required; parent runs via Portly only');
const base=(process.argv.find(v=>/^https?:\/\//.test(v))??'http://127.0.0.1:4186').replace(/\/$/,'');
const softwarePath=directory+'green-software-result.json';
const output=root+'output/playwright/reset-telemetry-3d/';
const runTag=new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID();
const runDirectory=output+runTag+'/';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const relative=path=>path.startsWith(root)?path.slice(root.length):path;
const errorText=e=>String(e?.stack??e);
const rawFiles=[],metadataFiles=[],sourceArtifacts=[],pageErrors=[],gpuErrors=[],consoleMessages=[];
let sequence=0,browser,browserVersion,browserEnvironment,software,softwareSha,before,after,report,previousReportArchive;
async function files(folder,extensions){const result=[];for(const e of await readdir(folder,{withFileTypes:true})){const path=folder+'/'+e.name;if(e.isDirectory())result.push(...await files(path,extensions));else if(extensions.test(e.name))result.push(path);}return result.sort();}
async function inputHashes(){const paths=[...await files(root+'src',/\.(ts|mjs|wgsl|html|json)$/),...await files(root+'tests',/\.(ts|mjs|wgsl|html|json)$/),...await files(directory,/\.(mjs|html|md)$/),directory+'baseline.json',softwarePath];return Object.fromEntries(await Promise.all([...new Set(paths)].sort().map(async p=>[relative(p),sha(await readFile(p))])));}
function nameOf(name){if(typeof name!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/.test(name))throw Error('Unsafe RT3 artifact name');return name;}
async function artifact(name,extension,bytes,collection,extra={}){nameOf(name);const path=runDirectory+String(++sequence).padStart(4,'0')+'-'+name+'.'+extension;await writeFile(path,bytes,{flag:'wx'});const record={file:relative(path),bytes:bytes.length,sha256:sha(bytes),...extra};collection.push(record);return record;}
async function archiveCurrent(path){try{await access(path);}catch(e){if(e.code==='ENOENT')return null;throw e;}for(let n=1;;n++){const target=path.replace(/\.json$/,`-history-${n}.json`);try{await copyFile(path,target,constants.COPYFILE_EXCL);return relative(target);}catch(e){if(e.code!=='EEXIST')throw e;}}}
async function checkSoftware(){
  const bytes=await readFile(softwarePath);software=JSON.parse(bytes);softwareSha=sha(bytes);
  if(software.ok!==true||software.mode!=='green'||software.sourcesUnchanged!==true||software.sourceAndTestFiles!==312)throw Error('RT3 green software manifest must certify exactly312 stable files');
  const a=software.sourceHashesBefore,b=software.sourceHashesAfter;
  if(!a||!b||Object.keys(a).length!==312||Object.keys(b).length!==312||Object.keys(a).some(p=>a[p]!==b[p]))throw Error('Incomplete/different RT3 software source/test manifest');
  if(!['lint','typecheck','build','tests'].every(name=>software.commands?.some(c=>c.name===name&&c.exitCode===0)))throw Error('RT3 software checks were not all successful');
  const actual=[...await files(root+'src',/\.(ts|mjs|wgsl|html|json)$/),...await files(root+'tests',/\.(ts|mjs|wgsl|html|json)$/)].map(relative).sort();
  if(actual.length!==312||actual.some(p=>!Object.hasOwn(a,p)))throw Error('Current source/test census differs from software312');
  for(const p of actual)if(sha(await readFile(root+p))!==a[p])throw Error('Current source differs from qualified software: '+p);
  before=await inputHashes();
  await mkdir(runDirectory+'inputs/',{recursive:false});
  // Immutable exact harness/docs and software/baseline manifests; product312 is
  // attributed by the complete green manifest rather than a claimed new build.
  for(const p of Object.keys(before).filter(p=>p.startsWith(relative(directory)))){const bytes=await readFile(root+p);if(sha(bytes)!==before[p])throw Error('Input changed before archival: '+p);await writeFile(runDirectory+'inputs/'+p.slice(relative(directory).length),bytes,{flag:'wx'});}
}
function coverageOf(value){
  const cases=value?.cases??[],devices=value?.devices??[],pairs=cases.map(c=>[c.population??c.count??c.actualPopulation,c.material??c.materialEnabled]);
  const keys=pairs.map(([n,on])=>String(n)+":"+String(on));
  const caseComplete=cases.length===4&&new Set(keys).size===4&&[600,12000].every(n=>[false,true].every(on=>keys.includes(String(n)+":"+String(on))))&&cases.every(c=>c.ok===true);
  const freshDeviceProof=devices.length===4&&new Set(devices.map(d=>d.serial)).size===4&&devices.every((d,i)=>d.serial===i+1&&d.fresh===true&&d.destroyed===true&&d.name===cases[i]?.name&&d.info&&["vendor","architecture","device","description"].every(k=>typeof d.info[k]==="string")&&d.descriptor&&d.limits&&Number.isFinite(d.limits.maxBufferSize));
  return{cases:cases.length,pairs,deviceSessions:devices.length,freshDeviceProof,complete:caseComplete&&freshDeviceProof,scope:"four fresh device sessions600/12000 material OFF/ON; no M4/M5 replay"};
}
try{
  await mkdir(output,{recursive:true});await mkdir(runDirectory,{recursive:false});previousReportArchive=await archiveCurrent(directory+'gpu-result.json');
  await checkSoftware();
  const {chromium}=await import('playwright');browser=await chromium.launch({headless:false,args:['--enable-unsafe-webgpu']});browserVersion=browser.version();
  const page=await browser.newPage({viewport:{width:1024,height:768}});page.on('pageerror',e=>pageErrors.push(errorText(e)));page.on('console',m=>{const text=m.text();consoleMessages.push({type:m.type(),text});if(m.type()==='log')process.stdout.write(text+'\n');});
  await page.route('**/@vite/client',route=>route.fulfill({contentType:'application/javascript',body:''}));
  await page.exposeFunction('recordRT3GpuError',message=>{gpuErrors.push(String(message));});
  await page.exposeFunction('saveRT3Raw',async(name,values)=>{
    if(!Array.isArray(values)||values.length>8*1024*1024||!values.every(v=>Number.isInteger(v)&&v>=0&&v<=0xffffffff))throw Error('RT3 raw must be u32 array within32MiB');
    const bytes=Buffer.allocUnsafe(4*values.length);values.forEach((v,i)=>bytes.writeUInt32LE(v,4*i));return artifact(name,'u32',bytes,rawFiles,{encoding:'u32 little-endian',provenance:'browser observed buffer words; expected values are not uploaded by launcher'});
  });
  await page.exposeFunction('saveRT3Metadata',async(name,value)=>{const bytes=Buffer.from(JSON.stringify(value,null,2)+'\n');if(bytes.length>2*1024*1024)throw Error('RT3 metadata exceeds2MiB');return artifact(name,'json',bytes,metadataFiles);});
  await page.exposeFunction('saveRT3Source',async(name,code)=>{
    nameOf(name);if(typeof code!=='string')throw Error('RT3 WGSL source must be string');const bytes=Buffer.from(code,'utf8');if(bytes.length>512*1024)throw Error('RT3 WGSL source exceeds512KiB');const digest=sha(bytes),existing=sourceArtifacts.find(r=>r.sha256===digest);
    if(existing){if(!existing.labels.includes(name))existing.labels.push(name);return existing;}return artifact(name,'wgsl',bytes,sourceArtifacts,{labels:[name],provenance:'observed GPUDevice.createShaderModule descriptor.code; supplied by RT3 browser instrumentation'});
  });
  await page.goto(base+'/docs/reviews/2026-10-03-reset-telemetry-3d/probe.html');browserEnvironment=await page.evaluate(()=>({userAgent:navigator.userAgent,platform:navigator.platform}));await artifact('browser-environment','json',Buffer.from(JSON.stringify({browserVersion,...browserEnvironment},null,2)+'\n'),metadataFiles);
  report=await page.evaluate(async()=>(await import('/docs/reviews/2026-10-03-reset-telemetry-3d/browser-probe.mjs')).runResetTelemetryProbe());
}catch(e){report={ok:false,failure:errorText(e)};}
finally{try{await browser?.close();}catch(e){pageErrors.push('browser.close: '+errorText(e));}}
try{after=await inputHashes();}catch(e){after={};report??={ok:false};report.failure=(report.failure??'')+'\nFinal input hashes: '+errorText(e);}
report??={ok:false,failure:'No RT3 browser report'};
const sourcesUnchanged=Boolean(before&&JSON.stringify(before)===JSON.stringify(after)),coverage=coverageOf(report);
Object.assign(report,{phase,scope:'reset-telemetry-3d',base,runTag,browserVersion,browserEnvironment,browserLaunch:{headless:false,args:['--enable-unsafe-webgpu']},softwareManifest:{file:relative(softwarePath),sha256:softwareSha,ok:software?.ok,files:software?.sourceAndTestFiles,base:software?.base},sourceHashesBefore:before??{},sourceHashesAfter:after,sourcesUnchanged,coverage,pageErrors,gpuErrors,rawFiles,metadataFiles,sourceArtifacts,consoleMessages,previousReportArchive,generatedAt:new Date().toISOString(),qualification:{...report.qualification,RT3Only:true,M4Replay:false,M5Replay:false,G:false,O:false,appearance:false,performance:false}});
report.ok=Boolean(report.ok&&sourcesUnchanged&&coverage.complete&&rawFiles.length>0&&sourceArtifacts.length>0&&!pageErrors.length&&!gpuErrors.length);
const reportBytes=Buffer.from(JSON.stringify(report,null,2)+'\n');
await writeFile(runDirectory+'gpu-result.json',reportBytes,{flag:'wx'});await writeFile(runDirectory+'browser.log',consoleMessages.map(v=>v.type+': '+v.text).join('\n')+'\n',{flag:'wx'});
// Exact immutable per-run report exists before replacing the human-facing latest;
// its previous version has already been copied exclusively to history-N.
await writeFile(directory+'gpu-result.json',reportBytes);
console.log(JSON.stringify({ok:report.ok,runTag,sourcesUnchanged,coverage,rawFiles:rawFiles.length,metadataFiles:metadataFiles.length,sourceArtifacts:sourceArtifacts.length,pageErrors,gpuErrors,failure:report.failure}));
process.exitCode=report.ok?0:1;
