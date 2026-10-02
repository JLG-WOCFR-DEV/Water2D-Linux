import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { access, copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const directory=fileURLToPath(new URL('.',import.meta.url));
const runTag=Date.now().toString();const output=root+'output/playwright/ink-diffusion/';
const base=(process.argv[2]||'http://127.0.0.1:4186').replace(/\/$/,'');
const browserModule='/docs/reviews/2026-10-02-ink-diffusion/browser-app.mjs';
const assert=(v,m)=>{if(!v)throw Error(m);};
async function sourceFiles(folder){const files=[];for(const e of await readdir(folder,{withFileTypes:true})){
  const p=folder+'/'+e.name;if(e.isDirectory())files.push(...await sourceFiles(p));else if(/\.(ts|wgsl|mjs|html)$/.test(e.name))files.push(p);
}return files.sort();}
const files=[...await sourceFiles(root+'src'),directory+'app-probe.mjs',directory+'browser-app.mjs',root+'index.html',root+'docs/contracts/ink-appearance-m2-2026-10-02.md',root+'docs/contracts/fluid-material-ink-2026-10-02.md',root+'docs/contracts/ink-diffusion-m3-2026-10-02.md'];
async function hashes(){return Object.fromEntries(await Promise.all(files.map(async p=>[p.replace(root,''),createHash('sha256').update(await readFile(p)).digest('hex')])));}
async function archive(path){try{await access(path);}catch(e){if(e.code==='ENOENT')return;throw e;}
  for(let i=1;;i++){try{const target=path.slice(0,-5)+`-history-${i}.json`;await copyFile(path,target,constants.COPYFILE_EXCL);return target.replace(root,'');}catch(e){if(e.code!=='EEXIST')throw e;}}
}
const report={ok:false,base,startedAt:new Date().toISOString(),cases:[],pageErrors:[],gpuErrors:[],imageFiles:[],captureOutcomes:[],
  scope:"Actual app CPU/GPU x3200/12000 initial live counts,100 controlled diffusion substeps plus real UI stirring/emission. Numeric600 proof is separate. No free-trajectory parity, natural drainage, p95, other GPU or3D material qualification.",
  instrumentation:'HMR disabled; fresh contexts/localStorage cleared. Device uncaptured errors observed. Only cull fixture writes physical pv (or CPU x/y/v), never alive/material/index/A/B/I/T. Capture lifecycle delays after one real frame map completed, then releases after three rAF. No solver replacement.',
};
await mkdir(output,{recursive:true});const before=await hashes();let browser,currentPage,currentState;
const op=(page,state,operation,args={})=>page.evaluate(async({module,state,operation,args})=>{
  const {appOperation}=await import(module);return appOperation({state,operation,...args});
},{module:browserModule,state,operation,args});
const retain=(page,args)=>page.evaluateHandle(async({module,args})=>{const {appOperation}=await import(module);return appOperation({operation:'retain',...args});},{module:browserModule,args});
const runtime=page=>page.evaluate(async module=>(await import(module)).runtimeState(),browserModule);
async function idle(page){await page.waitForFunction(()=>{const h=window.__gpuHealth?.(),s=window.__simRef?.();return h?.ready&&h.mode==='2d'&&h.paused&&!h.queuePending&&!s?.materialBusy&&!s?.materialNeedsFlush;},null,{timeout:60000});}
async function render(page){await page.evaluate(async module=>(await import(module)).renderAppFrame(),browserModule);await idle(page);}
async function controls(page,changes){return page.evaluate(changes=>{
  const result={};for(const [id,value]of Object.entries(changes)){
    const el=document.getElementById(id);if(!(el instanceof HTMLInputElement||el instanceof HTMLSelectElement))throw Error('Missing control '+id);
    for(let parent=el.parentElement;parent;parent=parent.parentElement)if(parent instanceof HTMLDetailsElement)parent.open=true;
    if(el instanceof HTMLInputElement&&el.type==='checkbox')el.checked=!!value;
    else{if(el instanceof HTMLSelectElement&&!Array.from(el.options).some(o=>o.value===String(value)))throw Error('Unknown select value '+id);el.value=String(value);}
    el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
    result[id]=el.type==='checkbox'?el.checked:el.value;
  }return result;
},changes);}
async function qualifiedLighting(page){const options=await page.locator('#o_lightModel').evaluate(el=>Array.from(el.options,o=>({value:o.value,label:o.textContent})));
  const classic=options.find(o=>o.value!=='gi');assert(classic,'No legacy/classic light model');
  assert(await page.locator('#o_lightEl').evaluate(el=>Number(el.min)<=0),'Vertical source UI elevation inaccessible');
  return {options,applied:await controls(page,{o_lightModel:classic.value,o_lightAz:270,o_lightEl:0,o_lightKind:'dir',o_auto:false})};
}
async function step(page){const old=await page.evaluate(()=>window.__gpuHealth());await page.locator('#o_step').click();
  await page.waitForFunction(t=>window.__gpuHealth?.().physicsTicks>t&&!window.__gpuHealth().queuePending,old.physicsTicks,{timeout:60000});await idle(page);
  const next=await page.evaluate(()=>window.__gpuHealth());assert(next.physicsTicks===old.physicsTicks+1,'UI Pas advanced more than one host tick');return {before:old,after:next};
}
async function imageUi(page,name,allowPending=false){
  const path=output+'app-'+runTag+'-'+name+'.png';await page.bringToFront();if(!allowPending)await idle(page);
  const session=await page.context().newCDPSession(page);let timer;
  try{
    const screenshot=await Promise.race([session.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false}),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Native UI screenshot timeout (30000ms)')),30000);})]);
    await writeFile(path,Buffer.from(screenshot.data,'base64'));
  }finally{clearTimeout(timer);await session.detach();}
  report.imageFiles.push(path.replace(root,''));return path.replace(root,'');
}
async function selectTool(page,tool){if(['rock','duck','light','erase'].includes(tool)){if(!(await page.locator(`[data-tool="${tool}"]`).isVisible()))await page.locator('#addBtn').click();}
  await page.locator(`[data-tool="${tool}"]`).click();}
async function cleanupScene(page,name){
  // The product's default 2D scene includes bodies and a local lamp. Remove them
  // through the visible inspector, retaining the real material/physical source.
  const before=await runtime(page),pick=page.locator('#insp_pick'),toggle=page.locator('#inspToggle');
  const source=await page.evaluateHandle(async()=>{const sim=window.__simRef();return {sim,N:sim.N,
    snapshot:sim.materialEnabled?await sim.readMaterialSnapshot():null,health:window.__gpuHealth()};});
  const removals=[],images=[];
  try{
    images.push(await imageUi(page,name+'-default-scene'));
    if((await toggle.getAttribute('aria-expanded'))!=='true')await toggle.click();
    await pick.waitFor({state:'visible'});
    for(let attempts=0;attempts<64;attempts++){
      const objects=await pick.evaluate(el=>Array.from(el.options,o=>({value:o.value,label:o.textContent})).filter(o=>/^(body|rock|light):/.test(o.value)));
      if(objects.length===0)break;
      if(!(await pick.isVisible()))await toggle.click();
      await pick.waitFor({state:'visible'});
      const selected=objects[0];await pick.selectOption(selected.value);await page.locator('#insp_del').waitFor({state:'visible'});
      images.push(await imageUi(page,name+'-cleanup-'+attempts+'-inspector'));
      await page.locator('#insp_del').click();await render(page);
      const remaining=await pick.evaluate(el=>Array.from(el.options,o=>({value:o.value,label:o.textContent})).filter(o=>/^(body|rock|light):/.test(o.value)));
      assert(remaining.length===objects.length-1,'Inspector deletion did not remove exactly one scene item');
      removals.push({selected,remaining});
    }
    const remaining=await pick.evaluate(el=>Array.from(el.options,o=>({value:o.value,label:o.textContent})).filter(o=>/^(body|rock|light):/.test(o.value)));
    assert(remaining.length===0,'Scene retains a body, rock or local lamp');
    const after=await runtime(page);assert(after.simulation.bodies===0&&after.simulation.rocks===0&&!after.simulation.tap.on&&after.simulation.hole.w===0,'Recipe cleanup failed authoritative scene checks');
    const preservation=await page.evaluate(async source=>{
      const sim=window.__simRef(),h=window.__gpuHealth();if(sim!==source.sim||sim.N!==source.N||h.physicsTicks!==source.health.physicsTicks||h.simulationElapsedTime!==source.health.simulationElapsedTime)throw Error('UI cleanup moved owner/population/host time');
      if(!source.snapshot)return {materialEnabled:false,pausedPopulationConserved:true};
      const old=source.snapshot,next=await sim.readMaterialSnapshot(),same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
      if(old.epoch!==next.epoch||old.revision!==next.revision||old.QLive!==next.QLive||old.simulatedSeconds!==next.simulatedSeconds||!same(old.particleIds,next.particleIds)||!same(old.concentrations,next.concentrations)||!same(old.physical,next.physical))throw Error('UI cleanup changed paused physical/material source');
      return {materialEnabled:true,epoch:next.epoch,revision:next.revision,QLive:next.QLive,liveCount:next.liveCount,pausedPhysicalAndMaterialConserved:true};
    },source);
    // Keep subsequent water interactions unobstructed; this is the inspector's
    // actual collapse control, not a CSS or hidden-property mutation.
    if((await toggle.getAttribute('aria-expanded'))==='true')await toggle.click();
    await selectTool(page,'interact');
    return {method:'real inspector object selection and Supprimer button',before,removals,remaining,localLampCount:0,after,preservation,images};
  }finally{await source.dispose();}
}
async function switchMode(page,id){const target=page.locator('#'+id);let openedMore=false;
  if(!(await target.isVisible())){const more=page.locator('#modebarMore');assert(await more.isVisible(),'Hidden mode without menu');await more.click();openedMore=true;}
  await target.waitFor({state:'visible'});assert(await target.isEnabled(),'Disabled mode control');await target.click();return {id,openedMore};
}
async function wait2D(page){await page.waitForFunction(()=>{const h=window.__gpuHealth?.();return h?.ready&&h.mode==='2d'&&window.__benchmark2D&&window.__inkAppearance2D;},null,{timeout:120000});await page.evaluate(()=>window.__benchmark2D.setPaused(true));await idle(page);}
try{
  browser=await chromium.launch({headless:false,args:['--enable-unsafe-webgpu']});report.browserVersion=browser.version();
  for(const backend of ['cpu','gpu'])for(const count of [3200,12000]){
    const name=backend+'-'+count,viewport={width:1800,height:1500},context=await browser.newContext({viewport,deviceScaleFactor:1});let state;
    const entry={name,backend,countRequested:count,viewport,steps:{},images:[],applicationControlledSubsteps:100,numeric600QualificationSeparate:true};report.cases.push(entry);
    try{
      await context.exposeBinding('recordM3AppGpuError',(_,message)=>report.gpuErrors.push({case:name,message}));
      await context.addInitScript(()=>{try{localStorage.clear();}catch{}
        if(typeof GPUAdapter!=='undefined'){const original=GPUAdapter.prototype.requestDevice;
          GPUAdapter.prototype.requestDevice=async function(...args){const device=await original.apply(this,args);device.addEventListener('uncapturederror',event=>window.recordM3AppGpuError(event.error.message));return device;};}
      });
      const page=await context.newPage();currentPage=page;page.on('pageerror',error=>report.pageErrors.push({case:name,message:error.stack||error.message}));
      await page.route('**/@vite/client',route=>route.fulfill({contentType:'application/javascript',body:''}));
      await page.exposeFunction('saveM3AppImage',async(filename,url)=>{
        assert(/^[a-z0-9-]+\.png$/.test(filename)&&url.startsWith('data:image/png;base64,'),'Invalid native M3 archive');
        const path=output+'app-'+runTag+'-'+filename;await writeFile(path,Buffer.from(url.slice('data:image/png;base64,'.length),'base64'));report.imageFiles.push(path.replace(root,''));return path.replace(root,'');
      });
      const query=new URLSearchParams({mode:'2d',pcount:String(count),passiveInk:'1'});if(backend==='cpu')query.set('cpu','1');
      entry.url=base+'/?'+query;process.stdout.write(`M3 app ${name}: boot\n`);await page.goto(entry.url,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>{const h=window.__gpuHealth?.();return h?.fatalGpuError||h?.rendererError||h?.simulationError||(h?.ready&&window.__benchmark2D&&window.__inkAppearance2D&&window.__inkDiffusion2D);},null,{timeout:120000});
      await page.evaluate(()=>window.__benchmark2D.setPaused(true));await idle(page);
      entry.steps.fullWater={before:await runtime(page),applied:await controls(page,{o_water:100,o_auto:false,o_qual:'1',o_res:100})};await idle(page);await render(page);
      entry.steps.fullWater.after=await runtime(page);assert(entry.steps.fullWater.after.simulation.N===count,'UI full-water did not produce requested actual count');
      entry.steps.sceneCleanup=await cleanupScene(page,name);state=await retain(page,{backend,count});currentState=state;
      entry.steps.initial=await op(page,state,'summary');entry.steps.lighting=await qualifiedLighting(page);await render(page);
      entry.steps.appearance=await op(page,state,'admission');entry.steps.neutral=await op(page,state,'neutral',{name:name+'-neutral'});
      entry.steps.configuration=await op(page,state,'configure',{D:20});entry.steps.injection=await op(page,state,'inject');
      entry.steps.coloredPair=await op(page,state,'coloredPair',{name:name+'-rest'});
      for(const [mode,label]of [[0,'rest-native'],[1,'rest-concentration'],[2,'rest-tcam'],[3,'rest-tsource']])entry.images.push(await op(page,state,'capture',{name:name+'-'+label,mode}));
      await page.evaluate(()=>window.__inkAppearance2D.setDiagnostic(0));
      // Observe a genuinely live colored M2 frame before pausing; an old effective flag is insufficient.
      const liveBefore=await page.evaluate(()=>window.__gpuHealth());await page.locator('#o_pause').click();
      const liveFrameHandle=await page.waitForFunction(ticks=>{
        const h=window.__gpuHealth?.(),s=window.__simRef?.(),a=window.__inkAppearance2D?.state();
        const revision=s?.gpu?s?.ink?.submittedRevision:s?.ink?.executedRevision;
        if(!(h?.physicsTicks>=ticks+2&&!h.paused&&a?.effective&&!a.pending&&a.epoch===s?.ink?.epoch&&a.revision===revision))return false;
        // Strictly synchronous: predicate and retained values describe the same live frame.
        const canvas=document.getElementById('c');return {health:h,appearance:a,diffusion:window.__inkDiffusion2D.state(),
          matchedMaterialEpoch:s.ink.epoch,matchedMaterialRevision:revision,hud:document.getElementById('hud')?.textContent,
          viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},canvas:canvas?{width:canvas.width,height:canvas.height}:null,
          simulation:{W:s.W,H:s.H,N:s.N,maxN:s.maxN,gpu:!!s.gpu,materialEnabled:s.materialEnabled,materialBusy:s.materialBusy,
            bodies:s.bodies.length,rocks:s.obstN,tap:{...s.tap},hole:{...s.hole}},
          lighting:Object.fromEntries(['o_lightAz','o_lightEl','o_lightModel','o_lightKind','o_spotI','o_lightI','o_skyI','o_auto','o_res','o_qual'].map(id=>{
            const el=document.getElementById(id);return[id,el?.type==='checkbox'?el.checked:el?.value];}))};
      },liveBefore.physicsTicks,{polling:10,timeout:60000});
      try{entry.steps.liveColoredFrame=await liveFrameHandle.jsonValue();}finally{await liveFrameHandle.dispose();}
      assert(entry.steps.liveColoredFrame.appearance.effective&&!entry.steps.liveColoredFrame.appearance.pending&&entry.steps.liveColoredFrame.appearance.epoch===entry.steps.liveColoredFrame.matchedMaterialEpoch&&entry.steps.liveColoredFrame.appearance.revision===entry.steps.liveColoredFrame.matchedMaterialRevision,'No coherent real live effective M2 frame');
      await page.evaluate(()=>window.__benchmark2D.setPaused(true));await idle(page);entry.steps.livePlayback=await op(page,state,'m3observe');
      entry.images.push(await op(page,state,'capture',{name:name+'-live-then-paused-native',mode:0}));
      entry.steps.batches=[];
      for(let batch=0;batch<2;batch++)entry.steps.batches.push(await op(page,state,'m3advance',{dt:1/120,steps:50}));
      assert(entry.steps.batches.some(b=>b.changedSurvivingC>0),'Material concentrations did not change under D20');
      entry.images.push(await op(page,state,'capture',{name:name+'-after100-native',mode:0}));entry.images.push(await op(page,state,'capture',{name:name+'-after100-concentration',mode:1}));
      await page.evaluate(()=>window.__inkAppearance2D.setDiagnostic(0));
      await selectTool(page,'interact');await page.mouse.move(880,1040);await page.mouse.down();await page.mouse.move(1020,920,{steps:12});
      await idle(page); // Pointer remains down; wait for the real dirty drag render before the same two ticks.
      try{entry.steps.stirTicks=await op(page,state,'m3ticks',{steps:2});}finally{await page.mouse.up();}
      await idle(page);entry.steps.stir=await op(page,state,'m3observe');entry.steps.stir.uiTool='Agiter';entry.steps.stir.pointerDrag=[[880,1040],[1020,920]];
      entry.images.push(await op(page,state,'capture',{name:name+'-stir-native',mode:0}));entry.images.push(await op(page,state,'capture',{name:name+'-stir-concentration',mode:1}));
      await page.evaluate(()=>window.__inkAppearance2D.disable());await idle(page);
      entry.steps.renderOffAdvance=await op(page,state,'m3advance',{dt:1/120,steps:5});assert(!(await runtime(page)).appearance.requested,'Render off was silently re-enabled');
      assert(entry.steps.renderOffAdvance.after.requestedD===20,'Disabling appearance disabled physical diffusion');
      await page.evaluate(()=>window.__inkAppearance2D.enable());await render(page);entry.steps.afterOff=await op(page,state,'admission');
      entry.steps.D0=await op(page,state,'configure',{D:0});entry.steps.D20=await op(page,state,'configure',{D:20});
      entry.steps.refusedAdvance=await op(page,state,"refusedAdvance",{phase:"retain"});entry.steps.refusalHud=await imageUi(page,name+"-refusal-hud",true);entry.steps.retry=await op(page,state,"retryFlush");
      entry.steps.views=[];
      for(const [zoom,panX,panY]of [[.75,-40,25],[1.7,70,-35]]){
        const view={zoom,cx:900,cy:750,panX,panY};await page.evaluate(view=>window.__inkAppearance2D.setView(view),view);
        entry.steps.views.push({view,preservation:await op(page,state,"pausedCheck"),capture:await op(page,state,'capture',{name:name+'-zoom-'+String(zoom).replace('.',''),mode:0})});
      }
      await page.evaluate(()=>window.__inkAppearance2D.setView({zoom:1,cx:0,cy:0,panX:0,panY:0}));
      const cdp=await context.newCDPSession(page);await cdp.send('Emulation.setDeviceMetricsOverride',{width:1800,height:1500,deviceScaleFactor:2,mobile:false});
      await controls(page,{o_qual:'1',o_res:70});await render(page);entry.steps.dpr2={runtime:await runtime(page),snapshot:await op(page,state,"pausedCheck")};
      assert(entry.steps.dpr2.runtime.viewport.dpr===2,'DPR2 absent');assert(entry.steps.dpr2.runtime.diffusion.requestedD===20,'DPR changed D');
      entry.images.push(await op(page,state,'capture',{name:name+'-dpr2-native',mode:0}));
      await cdp.send('Emulation.setDeviceMetricsOverride',{width:1800,height:1500,deviceScaleFactor:1,mobile:false});await controls(page,{o_res:100});await render(page);
      await op(page,state,'snapshot');
      if(backend==='gpu'&&count===3200){
        entry.steps.captureConfiguration=await op(page,state,'captureConfiguration');
        entry.steps.resizeCaptureGate=await op(page,state,'beginCaptureGate',{phase:'resize'});
      }
      const resized={width:1860,height:1540};await page.setViewportSize(resized);
      if(backend==='gpu'&&count===3200)entry.steps.resizeCaptureResult=await op(page,state,'finishResizeCapture');
      await page.waitForFunction(size=>{const s=window.__simRef?.(),h=window.__gpuHealth?.();return s&&Math.abs(s.W-size.width)<=1e-9&&Math.abs(s.H-size.height)<=1e-9&&h.paused&&!h.queuePending&&!s.materialBusy;},resized,{timeout:60000});await render(page);
      entry.steps.resize=await op(page,state,'resize',{size:resized});assert(entry.steps.resize.runtime.diffusion.requestedD===20,'Physical resize changed D');
      entry.images.push(await op(page,state,'capture',{name:name+'-resized-native',mode:0}));
      entry.steps.emission=[];
      for(const phase of ['clear','colored']){
        entry.steps.emission.push({phase,cullFixture:await op(page,state,'prepareCull')});
        await op(page,state,'m3advance',{dt:1/120,steps:1});const cull=await op(page,state,'checkCull');
        const initial=await op(page,state,'setEmitter',{phase});await controls(page,{o_tapR:240,o_tapOn:true});
        const advanced=await op(page,state,'m3advance',{dt:1/120,steps:1});await controls(page,{o_tapOn:false});await render(page);
        entry.steps.emission.at(-1).emission={cull,initial,advanced}; // Preserve each checkpoint even if newborn validation fails.
        const result=await op(page,state,'checkEmitter',{phase});entry.steps.emission.at(-1).emission={cull,initial,advanced,result};
        entry.images.push(await op(page,state,'capture',{name:name+'-emitter-'+phase+'-native',mode:0}));
        entry.images.push(await op(page,state,'capture',{name:name+'-emitter-'+phase+'-concentration',mode:1}));
      }
      if(backend==='gpu'&&count===3200){
        entry.steps.budgetD0=await op(page,state,'configure',{D:0});await op(page,state,'snapshot');
        const memorySize={width:1800,height:4140};await page.setViewportSize(memorySize);
        await page.waitForFunction(size=>{const s=window.__simRef?.(),h=window.__gpuHealth?.();return s&&Math.abs(s.W-size.width)<=1e-9&&Math.abs(s.H-size.height)<=1e-9&&h.paused&&!h.queuePending&&!s.materialBusy;},memorySize,{timeout:60000});await render(page);
        entry.steps.budgetGeometry=await op(page,state,'resize',{size:memorySize});assert(entry.steps.budgetGeometry.runtime.appearance.effective,'D0 M2 base owner not valid near memory limit');
        entry.steps.budgetRationale={physicalViewport:memorySize,pixelCap:3000000,worldFieldTall:true,
          estimate:'shade1142x2626,ny764;cache13.96MB+AB2.07MB+M1.620MB+index.096MB≈16.74MB fits16MiB;M3+.326MB exceeds16MiB. Single-owner PNG≈12.1MB+snapshot.417MB fits32MiB; real retired+current M2 owners≈32.84MB fit32MiB, then PNG staging exceeds32MiB',actual:await runtime(page),hardwareOOMClaim:false};
        entry.steps.budgetRefusal=await op(page,state,'configure',{D:20,phase:'budget'});
        entry.steps.retiredCaptureBudget=await op(page,state,'retiredCaptureBudget');entry.steps.budgetHud=await imageUi(page,name+'-budget-hud');
        await page.setViewportSize(viewport);await page.waitForFunction(size=>{const s=window.__simRef?.(),h=window.__gpuHealth?.();return s&&Math.abs(s.W-size.width)<=1e-9&&Math.abs(s.H-size.height)<=1e-9&&h.paused&&!h.queuePending&&!s.materialBusy;},viewport,{timeout:60000});await render(page);
        entry.steps.restoreGeometry=await op(page,state,'resize',{size:viewport,phase:'deferred'});await page.evaluate(()=>window.__inkAppearance2D.enable());await render(page);
        entry.steps.restoreD20=await op(page,state,'configure',{D:20});entry.steps.restoredAdmission=await op(page,state,'admission');
        entry.steps.resetCaptureGate=await op(page,state,'beginCaptureGate',{phase:'reset'});await page.locator('#o_resetWater').click();
        entry.steps.resetCaptureResult=await op(page,state,'finishCaptureGate');await idle(page);await render(page);entry.steps.resetCaptureFresh=await op(page,state,'resetCheck');
        entry.steps.resetCaptureD20=await op(page,state,'configure',{D:20});await render(page);
        entry.steps.resetPendingRefusal=await op(page,state,"refusedAdvance",{phase:"retain"});entry.steps.resetPendingHud=await imageUi(page,name+"-reset-pending-refusal",true);
        await page.locator('#o_resetWater').click();await idle(page);await render(page);entry.steps.reset=await op(page,state,'resetCheck');
        entry.steps.resetHud=await imageUi(page,name+'-reset-fresh-epoch');
      }
      entry.steps.final=await op(page,state,'summary');
      if(backend==='gpu'&&count===3200){
        entry.steps.modeOwner=await op(page,state,'beforeMode');
        // Explicit bounded 3D fixture; no material transfer is requested by this URL.
        await page.evaluate(()=>{const u=new URL(location.href);u.searchParams.set('pcount','600');u.searchParams.delete('passiveInk');u.searchParams.delete('passiveInkRender');history.replaceState(null,'',u);});
        entry.steps.modeCaptureGate=await op(page,state,'beginCaptureGate',{phase:'mode'});entry.steps.modeUi=await switchMode(page,'mode3d');
        entry.steps.modeCaptureResult=await op(page,state,'finishCaptureGate');
        await page.waitForFunction(()=>{const h=window.__gpuHealth?.();return h?.ready&&h.mode==='3d-pbf'&&!h.queuePending&&window.__bootState?.mode==='pbf'&&window.__bootState.phase==='running';},null,{timeout:120000});
        assert(await page.evaluate(()=>window.__benchmark2D===undefined&&window.__inkDiffusion2D===undefined),'M3 app API survived real 3D teardown');entry.steps.threeD=await runtime(page);
        entry.steps.returnUi=await switchMode(page,'mode2d');await wait2D(page);entry.steps.returned=await op(page,state,'returned');
      }
      entry.ok=true;process.stdout.write(`M3 app ${name}: complete\n`);
    }catch(error){entry.failure=error.stack||String(error);if(currentPage){try{entry.failureRuntime=await runtime(currentPage);entry.failureImage=await imageUi(currentPage,name+'-failure',true);}catch{}}throw error;}
    finally{await state?.dispose();currentState=null;await context.close();currentPage=null;}
  }
  assert(report.cases.length===4&&report.cases.every(c=>c.ok),'Missing actual app cases');assert(!report.pageErrors.length&&!report.gpuErrors.length,'App/GPU error occurred');report.ok=true;
}catch(error){report.failure=error.stack||String(error);}
finally{await currentState?.dispose().catch(()=>{});await browser?.close();}
const after=await hashes();Object.assign(report,{sourceHashesBefore:before,sourceHashesAfter:after,sourcesUnchanged:JSON.stringify(before)===JSON.stringify(after),finishedAt:new Date().toISOString(),executedScope:'100 controlled app substeps plus UI playback/stir/emission; numeric600 separate'});
report.ok=Boolean(report.ok&&report.sourcesUnchanged&&!report.pageErrors.length&&!report.gpuErrors.length);
report.previousReportArchive=await archive(directory+'app-result.json');await writeFile(directory+'app-result.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({ok:report.ok,sourcesUnchanged:report.sourcesUnchanged,cases:report.cases.map(c=>({name:c.name,ok:c.ok})),imageFiles:report.imageFiles.length,pageErrors:report.pageErrors,gpuErrors:report.gpuErrors,failure:report.failure}));process.exitCode=report.ok?0:1;
