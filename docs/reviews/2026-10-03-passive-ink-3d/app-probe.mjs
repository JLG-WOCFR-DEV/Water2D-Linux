import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { access, copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url)),directory=fileURLToPath(new URL('.',import.meta.url));
const base=(process.argv[2]||'http://127.0.0.1:4186').replace(/\/$/,''),browserModule='/docs/reviews/2026-10-03-passive-ink-3d/browser-app.mjs';
const output=root+'output/playwright/passive-ink-3d/',tag=Date.now(),assert=(v,m)=>{if(!v)throw Error(m);};
async function files(folder){const out=[];for(const e of await readdir(folder,{withFileTypes:true})){const p=folder+'/'+e.name;if(e.isDirectory())out.push(...await files(p));else if(/\.(ts|wgsl|mjs|html)$/.test(e.name))out.push(p);}return out.sort();}
const inputs=[...await files(root+'src'),directory+'app-probe.mjs',directory+'browser-app.mjs',root+'index.html',root+'docs/contracts/passive-ink-m4-2026-10-03.md'];
const hashes=async()=>Object.fromEntries(await Promise.all(inputs.map(async p=>[p.replace(root,''),createHash('sha256').update(await readFile(p)).digest('hex')])));
const before=await hashes();await mkdir(output,{recursive:true});
const report={ok:false,startedAt:new Date().toISOString(),base,cases:[],devices:[],pageErrors:[],gpuErrors:[],imageFiles:[],
 scope:'Real PBF3D app 600/12000 initial live counts. Passive D0 composition only, no M5 appearance, diffusion3D, oil/blood, FPS/p95/OOM or other-GPU qualification.',
 instrumentation:'HMR disabled; fresh contexts/localStorage cleared. No material/alive/index/physical buffers are overwritten by the app probe. Snapshot map delays begin after actual hardware map completion. Numeric600-step proof separate.'};
const op=(page,state,operation,args={})=>page.evaluate(async({module,state,operation,args})=>(await import(module)).appOperation({state,operation,...args}),{module:browserModule,state,operation,args});
const runtime=page=>page.evaluate(async module=>(await import(module)).runtime(),browserModule);
async function idle(page){await page.waitForFunction(()=>{const h=window.__gpuHealth?.(),s=window.__simRef?.();return h?.ready&&h.mode==='3d-pbf'&&h.paused&&!h.queuePending&&!s.materialBusy;},null,{timeout:60000});}
async function control(page,id,value){await page.evaluate(({id,value})=>{const el=document.getElementById(id);if(!(el instanceof HTMLInputElement||el instanceof HTMLSelectElement))throw Error('Control '+id+' absent');
 for(let p=el.parentElement;p;p=p.parentElement)if(p instanceof HTMLDetailsElement)p.open=true;if(el.type==='checkbox')el.checked=!!value;else el.value=String(value);
 el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));},{id,value});}
async function screenshot(page,name){await idle(page);const path=output+'app-'+tag+'-'+name+'.png',session=await page.context().newCDPSession(page);let timer;
 try{const result=await Promise.race([session.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Native capture timeout')),30000);})]);await writeFile(path,Buffer.from(result.data,'base64'));}
 finally{clearTimeout(timer);await session.detach();}report.imageFiles.push(path.replace(root,''));return path.replace(root,'');}
async function mode(page,id){const el=page.locator('#'+id);if(!await el.isVisible())await page.locator('#modebarMore').click();await el.click();}
async function archive(path){try{await access(path);}catch(e){if(e.code==='ENOENT')return;throw e;}for(let i=1;;i++){try{await copyFile(path,path.slice(0,-5)+`-history-${i}.json`,constants.COPYFILE_EXCL);return;}catch(e){if(e.code!=='EEXIST')throw e;}}}
let browser,currentPage;
try{
 browser=await chromium.launch({headless:false,args:['--enable-unsafe-webgpu']});report.browserVersion=browser.version();
 for(const count of [600,12000]){
  const entry={name:'pbf-'+count,countRequested:count,steps:{},images:[]};report.cases.push(entry);const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});let state;
  try{
   await context.exposeBinding('recordM4AppGpuError',(_,message)=>report.gpuErrors.push({case:entry.name,message}));
   await context.exposeBinding('recordM4AppDevice',(_,metadata)=>report.devices.push({case:entry.name,...metadata}));
   await context.addInitScript(()=>{try{localStorage.clear();}catch{}if(typeof GPUAdapter!=='undefined'){const request=GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice=async function(...args){const d=await request.apply(this,args);d.addEventListener('uncapturederror',e=>window.recordM4AppGpuError(e.error.message));
     const info=this.info??{},keys=['maxStorageBuffersPerShaderStage','maxBufferSize','maxStorageBufferBindingSize','minUniformBufferOffsetAlignment'];
     await window.recordM4AppDevice({adapterInfo:{vendor:info.vendor,architecture:info.architecture,device:info.device,description:info.description},
      limits:Object.fromEntries(keys.map(k=>[k,d.limits[k]])),userAgent:navigator.userAgent,platform:navigator.platform});return d;};}});
   const page=await context.newPage();currentPage=page;page.on('pageerror',e=>report.pageErrors.push({case:entry.name,message:e.stack||e.message}));
   await page.route('**/@vite/client',r=>r.fulfill({contentType:'application/javascript',body:''}));
   await page.exposeFunction('saveM4AppImage',async(name,url)=>{assert(/^[a-z0-9-]+\.png$/.test(name)&&url.startsWith('data:image/png;base64,'),'Native image path/data');
    const path=output+'app-'+tag+'-'+name;await writeFile(path,Buffer.from(url.slice('data:image/png;base64,'.length),'base64'));report.imageFiles.push(path.replace(root,''));return path.replace(root,'');});
   entry.url=base+'/?'+new URLSearchParams({mode:'3d',pcount:String(count),renderer:'ssfr',cameraangle:'outside'});process.stdout.write(entry.name+': boot\n');await page.goto(entry.url,{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>{const h=window.__gpuHealth?.();return h?.ready&&h.mode==='3d-pbf'&&window.__ink3D;},null,{timeout:120000});
   if(!await page.evaluate(()=>window.__gpuHealth().paused))await page.locator('#o_pause').click();await idle(page);
   await control(page,'o_auto',false);await control(page,'o_res',100);await control(page,'o_qual',1);await control(page,'o_water',100);await idle(page);
   await page.waitForFunction(n=>window.__simRef?.().N===n,count,{timeout:60000});
   state=await page.evaluateHandle(async({module,count,name})=>(await import(module)).appOperation({operation:'retain',count,name}),{module:browserModule,count,name:entry.name});
   entry.steps.initial=await op(page,state,'summary');entry.steps.injection=await op(page,state,'inject',{name:entry.name});entry.images.push(await screenshot(page,entry.name+'-injected-ui'));
   entry.steps.advance=await op(page,state,'advance',{value:50});entry.steps.native=await op(page,state,'capture',{name:entry.name+'-after100-water'});
   if(count===12000)entry.steps.growth=await op(page,state,'grow',{value:36000,name:entry.name});
   entry.steps.emitter=await op(page,state,'emitter',{value:1});await control(page,'o_tapOn',true);entry.steps.emissionBefore=await runtime(page);
   entry.steps.emission=await op(page,state,'advance',{value:10});await control(page,'o_tapOn',false);entry.steps.emissionAfter=await op(page,state,'snapshot');
   assert(entry.steps.emissionAfter.snapshot.ledger.emittedQ>0,'No genuinely colored births through real UI tap');entry.images.push(await screenshot(page,entry.name+'-emission-ui'));
   const ticks=await page.evaluate(()=>window.__gpuHealth().physicsTicks);await page.locator('#o_pause').click();
   await page.waitForFunction(t=>{const h=window.__gpuHealth?.();return h?.physicsTicks>=t+4&&!h.paused&&!h.queuePending;},ticks,{polling:10,timeout:60000});
   await page.locator('#o_pause').click();await idle(page);entry.steps.live=await op(page,state,'snapshot');
   entry.steps.renderer=await op(page,state,'switch',{name:entry.name});await idle(page);entry.images.push(await screenshot(page,entry.name+'-hybrid-ui'));
   const oldWidth=await page.locator('#c').evaluate(c=>c.width);await page.setViewportSize({width:1360,height:950});
   await page.waitForFunction(w=>document.getElementById('c').width!==w,oldWidth,{timeout:60000});await idle(page);
   entry.steps.resize=await op(page,state,'resize',{name:entry.name});
   if(count===12000){
    const resizedWidth=await page.locator('#c').evaluate(c=>c.width);await page.setViewportSize({width:3000,height:1700});
    await page.waitForFunction(w=>document.getElementById('c').width!==w,resizedWidth,{timeout:60000});await idle(page);
    entry.steps.captureBudget=await op(page,state,'captureBudget');const largeWidth=await page.locator('#c').evaluate(c=>c.width);
    await page.setViewportSize({width:1360,height:950});await page.waitForFunction(w=>document.getElementById('c').width!==w,largeWidth,{timeout:60000});await idle(page);
    entry.steps.heldReset=await op(page,state,'heldReset');entry.images.push(await screenshot(page,entry.name+'-reset-ui'));
    entry.steps.growthUiInterleaving=await op(page,state,'heldUiGrowth');entry.images.push(await screenshot(page,entry.name+'-latest-ui-reset'));
    await mode(page,'mode2d');await page.waitForFunction(()=>window.__gpuHealth?.()?.mode==='2d'&&window.__gpuHealth().ready,null,{timeout:120000});entry.steps.oldHandle=await op(page,state,'oldHandle');
    await mode(page,'mode3d');await page.waitForFunction(()=>window.__gpuHealth?.()?.mode==='3d-pbf'&&window.__gpuHealth().ready&&window.__ink3D,null,{timeout:120000});
    if(!await page.evaluate(()=>window.__gpuHealth().paused))await page.locator('#o_pause').click();await idle(page);entry.steps.return3D=await runtime(page);assert(!entry.steps.return3D.state.enabled,'Old composition silently restored across mode change');
   }
   entry.ok=true;process.stdout.write(entry.name+': application checks complete\n');
  }catch(e){entry.error={message:e.message,stack:e.stack};throw e;}finally{await state?.dispose();await context.close();currentPage=null;}
 }
 assert(report.pageErrors.length===0&&report.gpuErrors.length===0,'App page/GPU errors');report.ok=true;
}catch(e){report.error={message:e.message,stack:e.stack};if(currentPage)try{report.finalRuntime=await runtime(currentPage);}catch{}process.exitCode=1;}
finally{await browser?.close();report.finishedAt=new Date().toISOString();report.sourceBefore=before;report.sourceAfter=await hashes();report.sourcesUnchanged=JSON.stringify(report.sourceBefore)===JSON.stringify(report.sourceAfter);if(!report.sourcesUnchanged){report.ok=false;process.exitCode=1;}
 await archive(directory+'app-result.json');await writeFile(directory+'app-result.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({ok:report.ok,cases:report.cases.map(c=>({name:c.name,ok:c.ok,error:c.error?.message})),imageCount:report.imageFiles.length,sourcesUnchanged:report.sourcesUnchanged,error:report.error?.message}));}
