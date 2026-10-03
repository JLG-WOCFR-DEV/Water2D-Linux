// Parent-only bounded launcher. Independent output; acquired campaigns remain intact.
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {access,copyFile,mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const directory=fileURLToPath(new URL('.',import.meta.url));
const root=fileURLToPath(new URL('../../../',import.meta.url));
const arg=name=>process.argv.find(v=>v.startsWith('--'+name+'='))?.slice(name.length+3);
const check=(ok,message)=>{if(!ok)throw Error('Boundary launcher: '+message);};
check(arg('phase')==='gpu','Explicit --phase=gpu required; CPU has its own launcher');
const scope=arg('scope');
check(['base','emission','full'].includes(scope),'Explicit --scope=base|emission|full required');
check(arg('software-job')==='tmp_35daa90a','Acquired software provenance must be explicit');
const base=(process.argv.find(v=>/^https?:/.test(v))||'http://127.0.0.1:4186').replace(/\/$/,'');
const output=root+'output/playwright/ink-appearance-3d-boundaries/';
const runTag=Date.now().toString(36)+'-'+scope;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function files(folder,extensions){
  const result=[];
  for(const entry of await readdir(folder,{withFileTypes:true})){
    const path=folder+'/'+entry.name;
    if(entry.isDirectory())result.push(...await files(path,extensions));
    else if(extensions.test(entry.name))result.push(path);
  }
  return result.sort();
}
const paths=[...await files(root+'src',/\.(ts|wgsl)$/),...await files(root+'tests',/\.(ts|mjs)$/),...await files(directory,/\.(mjs|html|md)$/),
  ...['ink-appearance-m5-2026-10-03.md','passive-ink-m4-2026-10-03.md','fluid-material-ink-2026-10-02.md'].map(name=>root+'docs/contracts/'+name)];
const hashes=async()=>Object.fromEntries(await Promise.all(paths.map(async path=>[path.replace(root,''),sha(await readFile(path))])));
const software=JSON.parse(await readFile(directory+'proxy-software-copy-proof.json','utf8'));
const tests=JSON.parse(await readFile(directory+'proxy-software-tests.json','utf8'));
check(software.ok&&tests.success&&tests.numPassedTests===1179&&Object.keys(software.sourceHashes).length===312,'Successful acquired software evidence');
async function unchangedProduct(){
  for(const [path,hash] of Object.entries(software.sourceHashes))check(sha(await readFile(root+path))===hash,'Acquired source/test changed '+path);
}
await unchangedProduct();
await mkdir(output,{recursive:true});
const before=await hashes(),pageErrors=[],gpuErrors=[],rawFiles=[],metadataFiles=[],sourceArtifacts=[];
let browser,report,browserVersion;
const validName=name=>typeof name==='string'&&/^[a-z0-9-]+$/.test(name);
async function artifact(name,bytes,extension){
  const path=output+runTag+'-'+name+'.'+extension;
  await writeFile(path,bytes,{flag:'wx'});
  return {file:path.replace(root,''),bytes:bytes.length,sha256:sha(bytes)};
}
try{
  const {chromium}=await import('playwright');
  browser=await chromium.launch({headless:false,args:['--enable-unsafe-webgpu']});
  browserVersion=browser.version();
  const page=await browser.newPage({viewport:{width:1024,height:768}});
  page.on('pageerror',error=>pageErrors.push(error.stack||error.message));
  page.on('console',message=>{if(message.type()==='log')process.stdout.write(message.text()+'\n');});
  await page.route('**/@vite/client',route=>route.fulfill({contentType:'application/javascript',body:''}));
  await page.exposeFunction('recordM5ProxyGpuError',message=>gpuErrors.push(String(message)));
  await page.exposeFunction('saveM5ProxyRaw',async(name,base64)=>{
    check(validName(name),'Invalid raw artifact name');
    const bytes=Buffer.from(base64,'base64');
    check(bytes.length<=32*1024*1024&&bytes.length%4===0,'Raw artifact outside32MiB/word bound');
    const result=await artifact(name,bytes,'u32');rawFiles.push(result);return result.file;
  });
  await page.exposeFunction('saveM5ProxyMetadata',async(name,value)=>{
    check(validName(name),'Invalid metadata name');
    const bytes=Buffer.from(JSON.stringify(value,null,2)+'\n');
    check(bytes.length<=2*1024*1024,'Metadata outside2MiB bound');
    const result=await artifact(name,bytes,'json');metadataFiles.push(result);return result;
  });
  await page.exposeFunction('saveM5ProxySource',async(name,code)=>{
    check(validName(name)&&typeof code==='string','Invalid observed shader artifact');
    const bytes=Buffer.from(code,'utf8');check(bytes.length<=512*1024,'Shader outside512KiB bound');
    const hash=sha(bytes),existing=sourceArtifacts.find(v=>v.sha256===hash);
    if(existing)return existing;
    const result={...await artifact(name+'-'+hash.slice(0,16),bytes,'wgsl'),provenance:'observed createShaderModule descriptor.code'};
    sourceArtifacts.push(result);return result;
  });
  await page.goto(base+'/docs/reviews/2026-10-03-ink-appearance-3d/proxy-probe.html');
  report=await page.evaluate(async scope=>(await import('/docs/reviews/2026-10-03-ink-appearance-3d/browser-proxy-boundaries.mjs')).runProxyBoundaries({scope}),scope);
}catch(error){report={ok:false,failure:error.stack||String(error)};}
finally{await browser?.close();}
const after=await hashes();
let productError;
try{await unchangedProduct();}catch(error){productError=String(error.stack||error);}
Object.assign(report,{phase:'gpu',scope,base,browserVersion,softwareJob:arg('software-job'),sourceHashesBefore:before,sourceHashesAfter:after,
  sourcesUnchanged:JSON.stringify(before)===JSON.stringify(after),productSourcesUnchanged:!productError,productError,pageErrors,gpuErrors,
  rawFiles,metadataFiles,sourceArtifacts,generatedAt:new Date().toISOString()});
report.ok=Boolean(report.ok&&report.sourcesUnchanged&&report.productSourcesUnchanged&&!pageErrors.length&&!gpuErrors.length);
const destination=directory+'proxy-boundaries-gpu-'+scope+'-result.json';
try{
  await access(destination);
  for(let n=1;;n++)try{const history=destination.slice(0,-5)+'-history-'+n+'.json';await copyFile(destination,history,constants.COPYFILE_EXCL);report.previousReportArchive=history.replace(root,'');break;}
  catch(error){if(error.code!=='EEXIST')throw error;}
}catch(error){if(error.code!=='ENOENT')throw error;}
await writeFile(destination,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({ok:report.ok,scope,sourcesUnchanged:report.sourcesUnchanged,productSourcesUnchanged:report.productSourcesUnchanged,
  cases:report.cases?.length,qualification:report.qualification,rawFiles:rawFiles.length,metadataFiles:metadataFiles.length,
  sourceArtifacts:sourceArtifacts.length,pageErrors,gpuErrors,failure:report.failure,productError}));
process.exitCode=report.ok?0:1;
