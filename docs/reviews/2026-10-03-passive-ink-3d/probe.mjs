// Root launches via Portly after freeze. This file never starts a development server.
import {createHash} from 'node:crypto';
import {access,copyFile,mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url)),directory=fileURLToPath(new URL('.',import.meta.url));
const phase=process.argv.find(v=>v.startsWith('--phase='))?.slice(8);if(phase!=='gpu')throw Error('Explicit --phase=gpu required; CPU oracle has its own root-owned launcher');
const scope=process.argv.find(v=>v.startsWith('--scope='))?.slice(8)||'full',base=(process.argv.find(v=>/^https?:/.test(v))||'http://127.0.0.1:4186').replace(/\/$/,'');
const output=root+'output/playwright/passive-ink-3d/',runTag=Date.now().toString(36);await mkdir(output,{recursive:true});
async function files(folder){const out=[];for(const e of await readdir(folder,{withFileTypes:true})){const p=folder+'/'+e.name;if(e.isDirectory())out.push(...await files(p));else if(/\.(ts|wgsl|mjs|html|md)$/.test(e.name))out.push(p);}return out.sort();}
const sources=[...await files(root+'src'),...await files(directory),root+'docs/contracts/passive-ink-m4-2026-10-03.md',root+'docs/contracts/fluid-material-ink-2026-10-02.md'];
async function hashes(){return Object.fromEntries(await Promise.all(sources.map(async p=>[p.replace(root,''),createHash('sha256').update(await readFile(p)).digest('hex')])));}
async function archive(path){try{await access(path);}catch(e){if(e.code==='ENOENT')return;throw e;}for(let n=1;;n++)try{const target=path.slice(0,-5)+`-history-${n}.json`;await copyFile(path,target,constants.COPYFILE_EXCL);return target.replace(root,'');}catch(e){if(e.code!=='EEXIST')throw e;}}
const before=await hashes(),pageErrors=[],gpuErrors=[],rawFiles=[],sourceArtifacts=[];let browser,report,browserVersion;
try{const {chromium}=await import('playwright');browser=await chromium.launch({headless:false,args:['--enable-unsafe-webgpu']});
  browserVersion=browser.version();const page=await browser.newPage({viewport:{width:1024,height:768}});page.on('pageerror',e=>pageErrors.push(e.stack||e.message));page.on('console',m=>{if(m.type()==='log')process.stdout.write(m.text()+'\n');});
  await page.route('**/@vite/client',r=>r.fulfill({contentType:'application/javascript',body:''}));
  await page.exposeFunction('recordM4GpuError',message=>gpuErrors.push(String(message)));
  await page.exposeFunction('saveM4Raw',async(name,base64)=>{if(!/^[a-z0-9-]+$/.test(name))throw Error('Invalid M4 raw archive name');const data=Buffer.from(base64,'base64');
    if(data.byteLength>16*1024*1024||data.byteLength%4)throw Error('M4 single raw artifact outside declared bound');const file=output+runTag+'-'+name+'.u32';await writeFile(file,data);rawFiles.push({file:file.replace(root,''),bytes:data.byteLength,sha256:createHash('sha256').update(data).digest('hex')});return file.replace(root,'');});
  await page.exposeFunction('saveM4Source',async(name,text,extension='wgsl')=>{if(!/^[a-z0-9-]+$/.test(name)||!['wgsl','txt'].includes(extension)||typeof text!=='string')throw Error('Invalid M4 source artifact');const data=Buffer.from(text,'utf8');if(data.byteLength>512*1024)throw Error('M4 source artifact outside declared bound');const file=output+runTag+'-'+name+'.'+extension;await writeFile(file,data);const artifact={file:file.replace(root,''),bytes:data.byteLength,sha256:createHash('sha256').update(data).digest('hex')};sourceArtifacts.push(artifact);return artifact;});
  await page.goto(base+'/docs/reviews/2026-10-03-passive-ink-3d/probe.html');report=await page.evaluate(async scope=>(await import('/docs/reviews/2026-10-03-passive-ink-3d/browser-probe.mjs')).runGpuProbe({scope}),scope);
}catch(e){report={ok:false,failure:e.stack||String(e)};}finally{await browser?.close();}
const after=await hashes();Object.assign(report,{phase,scope,base,browserVersion,sourceHashesBefore:before,sourceHashesAfter:after,sourcesUnchanged:JSON.stringify(before)===JSON.stringify(after),pageErrors,gpuErrors,rawFiles,sourceArtifacts,generatedAt:new Date().toISOString()});
report.ok=Boolean(report.ok&&report.sourcesUnchanged&&!pageErrors.length&&!gpuErrors.length);report.previousReportArchive=await archive(directory+'gpu-result.json');await writeFile(directory+'gpu-result.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({ok:report.ok,scope,sourcesUnchanged:report.sourcesUnchanged,runtimes:report.runtimes?.map(r=>({name:r.name,ok:r.ok})),coverage:report.coverage,rawFiles:rawFiles.length,pageErrors,gpuErrors,failure:report.failure}));process.exitCode=report.ok?0:1;
