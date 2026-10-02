import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { access, copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const directory=fileURLToPath(new URL('.',import.meta.url));
const runTag=Date.now().toString();const output=root+'output/playwright/ink-appearance/';
const base=(process.argv[2]||'http://127.0.0.1:4186').replace(/\/$/,'');
const browserModule='/docs/reviews/2026-10-02-ink-appearance/browser-app.mjs';
const assert=(v,m)=>{if(!v)throw Error(m);};
async function sourceFiles(folder){const files=[];for(const e of await readdir(folder,{withFileTypes:true})){
  const p=folder+'/'+e.name;if(e.isDirectory())files.push(...await sourceFiles(p));else if(/\.(ts|wgsl|mjs|html)$/.test(e.name))files.push(p);
}return files.sort();}
const files=[...await sourceFiles(root+'src'),directory+'app-probe.mjs',directory+'browser-app.mjs',root+'index.html',root+'docs/contracts/ink-appearance-m2-2026-10-02.md',root+'docs/contracts/fluid-material-ink-2026-10-02.md'];
async function hashes(){return Object.fromEntries(await Promise.all(files.map(async p=>[p.replace(root,''),createHash('sha256').update(await readFile(p)).digest('hex')])));}
async function archive(path){try{await access(path);}catch(e){if(e.code==='ENOENT')return;throw e;}
  for(let i=1;;i++){try{const target=path.slice(0,-5)+`-history-${i}.json`;await copyFile(path,target,constants.COPYFILE_EXCL);return target.replace(root,'');}catch(e){if(e.code!=='EEXIST')throw e;}}
}
const report={ok:false,base,startedAt:new Date().toISOString(),cases:[],pageErrors:[],gpuErrors:[],imageFiles:[],captureOutcomes:[],
  scope:'Actual 2D CPU/GPU appearance at authoritative 3200/12000 living carriers. Native paused images and lifecycle. No free-trajectory parity, natural-hole drainage, diffusion, p95, other GPU, 3D material or deployment qualification.',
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
async function imageUi(page,name){
  const path=output+'app-'+runTag+'-'+name+'.png';await page.bringToFront();await idle(page);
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
    const name=`${backend}-${count}`,viewport={width:1800,height:1500},context=await browser.newContext({viewport,deviceScaleFactor:1});let state;
    const entry={name,backend,countRequested:count,viewport,steps:{},images:[]};report.cases.push(entry);
    try{
      await context.exposeBinding('recordM2AppGpuError',(_,message)=>report.gpuErrors.push({case:name,message}));
      await context.exposeBinding('recordM2AppCaptureOutcome',(_,event)=>report.captureOutcomes.push({case:name,...event}));
      await context.addInitScript(()=>{
        try{localStorage.clear();}catch{}
        if(typeof GPUAdapter!=='undefined'){const original=GPUAdapter.prototype.requestDevice;
          GPUAdapter.prototype.requestDevice=async function(...args){const device=await original.apply(this,args);
            device.addEventListener('uncapturederror',event=>window.recordM2AppGpuError(event.error.message));return device;};}
      });
      const page=await context.newPage();currentPage=page;
      page.on('pageerror',error=>report.pageErrors.push({case:name,message:error.stack||error.message}));
      await page.route('**/@vite/client',route=>route.fulfill({contentType:'application/javascript',body:''}));
      await page.exposeFunction('saveM2AppImage',async(filename,url)=>{
        if(!/^[a-z0-9-]+\.png$/.test(filename)||!url.startsWith('data:image/png;base64,'))throw Error('Invalid native image output');
        const path=output+'app-'+runTag+'-'+filename;await writeFile(path,Buffer.from(url.slice('data:image/png;base64,'.length),'base64'));report.imageFiles.push(path.replace(root,''));return path.replace(root,'');
      });
      const query=new URLSearchParams({mode:'2d',pcount:String(count),passiveInk:'1'});if(backend==='cpu')query.set('cpu','1');if(backend==='gpu'&&count===12000)query.set('passiveInkRender','1');entry.urlAppearanceOptIn=query.has('passiveInkRender');
      entry.url=base+'/?'+query;process.stdout.write(`M2 app ${name}: boot\n`);await page.goto(entry.url,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>{const h=window.__gpuHealth?.();return h?.fatalGpuError||h?.rendererError||h?.simulationError||(h?.ready&&window.__benchmark2D&&window.__inkAppearance2D);},null,{timeout:120000});
      await page.evaluate(()=>window.__benchmark2D.setPaused(true));await idle(page);
      entry.steps.fullWater={before:await runtime(page),applied:await controls(page,{o_water:100,o_auto:false,o_qual:'1',o_res:100})};await idle(page);await render(page);
      entry.steps.fullWater.after=await runtime(page);assert(entry.steps.fullWater.after.simulation.N===count,'UI full-water request not actual population');
      assert(entry.steps.fullWater.before.health.physicsTicks===entry.steps.fullWater.after.health.physicsTicks,'Paused fill advanced host');
      entry.steps.sceneCleanup=await cleanupScene(page,name);state=await retain(page,{backend,count});currentState=state;entry.steps.initial=await op(page,state,'summary');if(entry.urlAppearanceOptIn)assert(entry.steps.initial.runtime.appearance.requested&&!entry.steps.initial.runtime.appearance.effective&&entry.steps.initial.runtime.appearance.reason==='unsupported-lighting','URL opt-in silently qualified oblique light');
      entry.steps.defaultLightingRefusal=await op(page,state,'admission',{phase:'refused'});
      entry.steps.fallbackCapture=await op(page,state,'capture',{name:name+'-fallback',mode:0});
      entry.steps.fallbackHudImage=await imageUi(page,name+'-fallback-hud');
      entry.steps.qualifiedLighting=await qualifiedLighting(page);await render(page);
      entry.steps.qualifiedAdmission=await op(page,state,'admission');
      entry.steps.neutral=await op(page,state,'neutral',{name:name+'-neutral'});
      if(backend==='gpu')entry.steps.snapshotResizeBusy=await op(page,state,'snapshotResizeBusy');
      entry.steps.pauseInjection=await op(page,state,'inject');entry.steps.coloredPair=await op(page,state,'coloredPair',{name:name+'-colored'});
      entry.steps.refusedSourceBudget=await op(page,state,'refusedBudget',{name:name+'-source-budget'});
      for(const [mode,label]of [[0,'rest-native'],[1,'rest-concentration'],[2,'rest-tcam'],[3,'rest-tsource'],[4,'rest-direct']])
        entry.images.push(await op(page,state,'capture',{name:name+'-'+label,mode}));
      await page.evaluate(()=>window.__inkAppearance2D.setDiagnostic(0));
      entry.steps.singleStepUi=await step(page);entry.steps.singleStep=await op(page,state,'advance');
      await selectTool(page,'interact');const playBefore=await page.evaluate(()=>window.__gpuHealth());
      await page.locator('#o_pause').click();await page.mouse.move(880,1040);await page.mouse.down();await page.mouse.move(1020,920,{steps:12});
      await page.waitForFunction(t=>window.__gpuHealth().physicsTicks>=t+3,playBefore.physicsTicks,{timeout:60000});
      await page.mouse.up();await page.evaluate(()=>window.__benchmark2D.setPaused(true));await idle(page);
      entry.steps.stirPlayback={uiTool:'Agiter',pointerDrag:[[880,1040],[1020,920]],...await op(page,state,'advance')};
      entry.images.push(await op(page,state,'capture',{name:name+'-stir-native',mode:0}));
      entry.steps.toggle=await op(page,state,'toggle');
      // Admission changes preserve the exact material/physical source in pause.
      entry.steps.giControls=await controls(page,{o_lightModel:'gi'});await render(page);
      entry.steps.giRefusal=await op(page,state,'expectAdmission',{phase:'unsupported-lighting'});
      await qualifiedLighting(page);await render(page);entry.steps.afterGiRestore=await op(page,state,'admission');
      await controls(page,{o_lightAz:240});await render(page);entry.steps.obliqueRefusal=await op(page,state,'expectAdmission',{phase:'unsupported-lighting'});
      await qualifiedLighting(page);await render(page);await op(page,state,'admission');
      await selectTool(page,'rock');await page.mouse.click(1060,1080);await render(page);
      const rock=await runtime(page);assert(rock.simulation.rocks===1,'Real rock placement absent');assert(rock.appearance.effective,'Supported circle refused');entry.steps.rock=rock;
      entry.images.push(await op(page,state,'capture',{name:name+'-opaque-rock-native',mode:0}));
      await selectTool(page,'duck');await page.mouse.click(990,600);await render(page);
      entry.steps.bodyRefusal=await op(page,state,'expectAdmission',{phase:'unsupported-geometry'});
      assert((await runtime(page)).simulation.bodies===1,'Real duck placement absent');await page.locator('#insp_del').click();await render(page);
      assert((await runtime(page)).simulation.bodies===0,'Real body deletion failed');await op(page,state,'admission');
      await selectTool(page,'light');await page.mouse.click(1150,450);await render(page);
      entry.steps.localLightRefusal=await op(page,state,'expectAdmission',{phase:'unsupported-lighting'});
      await page.locator('#insp_del').click();await render(page);await qualifiedLighting(page);await op(page,state,'admission');
      entry.steps.views=[];
      for(const [zoom,panX,panY]of [[.75,-40,25],[1.7,70,-35]]){
        const view={zoom,cx:900,cy:750,panX,panY};await page.evaluate(view=>window.__inkAppearance2D.setView(view),view);
        entry.steps.views.push({view,capture:await op(page,state,'capture',{name:name+'-zoom-'+String(zoom).replace('.',''),mode:0})});
      }
      await page.evaluate(()=>window.__inkAppearance2D.setView({zoom:1,cx:0,cy:0,panX:0,panY:0}));
      // DPR changes are renderer-only; keep the declared quality cap within M2 memory budget.
      const cdp=await context.newCDPSession(page);await cdp.send('Emulation.setDeviceMetricsOverride',{width:1800,height:1500,deviceScaleFactor:2,mobile:false});
      await controls(page,{o_qual:'1',o_res:70});await idle(page);await render(page);
      entry.steps.dpr2={actual:await runtime(page),capture:await op(page,state,'capture',{name:name+'-dpr2-res70',mode:0})};
      assert(entry.steps.dpr2.actual.viewport.dpr===2,'DPR2 emulation absent');
      await cdp.send('Emulation.setDeviceMetricsOverride',{width:1800,height:1500,deviceScaleFactor:1,mobile:false});await controls(page,{o_res:100});await render(page);
      // Clearing CDP metrics here can restore the native browser window size,
      // creating an undeclared intermediate physical resize. Keep DPR=1 at
      // the declared CSS size until the next explicit Playwright viewport.
      await page.waitForFunction(size=>{const s=window.__simRef?.(),h=window.__gpuHealth?.();return innerWidth===size.width&&innerHeight===size.height&&s&&Math.abs(s.W-size.width)<1e-8&&Math.abs(s.H-size.height)<1e-8&&h.paused&&!h.queuePending&&!s.materialBusy;},viewport,{timeout:60000});
      await render(page);entry.steps.resizeBaseline=await op(page,state,'snapshot');const resized={width:1860,height:1540};await page.setViewportSize(resized);
      await page.waitForFunction(size=>{const s=window.__simRef?.(),h=window.__gpuHealth?.();return s&&Math.abs(s.W-size.width)<1e-8&&Math.abs(s.H-size.height)<1e-8&&h.paused&&!h.queuePending&&!s.materialBusy;},resized,{timeout:60000});await render(page);
      entry.steps.resize=await op(page,state,'resize',{size:resized});entry.images.push(await op(page,state,'capture',{name:name+'-resized-native',mode:0}));
      entry.steps.cullFixture=await op(page,state,'prepareCull');entry.steps.cullStep=await step(page);entry.steps.cull=await op(page,state,'checkCull');
      entry.steps.emission=[];
      for(const phase of ['clear','colored']){
        const initial=await op(page,state,'setEmitter',{phase});await controls(page,{o_tapR:240,o_tapOn:true});
        const tick=await step(page);await controls(page,{o_tapOn:false});await render(page);
        entry.steps.emission.push({phase,initial,tick,result:await op(page,state,'checkEmitter',{phase}),
          capture:await op(page,state,'capture',{name:name+'-emitter-'+phase,mode:0})});
      }
      await selectTool(page,'interact');
      if(backend==='gpu'&&count===3200){
        process.stdout.write(`M2 app ${name}: actual resident-budget resize refusal\n`);
        const memorySize={width:1800,height:6000};await op(page,state,'snapshot');
        await page.setViewportSize(memorySize);
        await page.waitForFunction(size=>{const s=window.__simRef?.(),h=window.__gpuHealth?.();return s&&Math.abs(s.W-size.width)<1e-8&&Math.abs(s.H-size.height)<1e-8&&h.paused&&!h.queuePending&&!s.materialBusy;},memorySize,{timeout:60000});await render(page);
        entry.steps.memoryResize=await op(page,state,'resize',{size:memorySize,phase:'budget'});
        entry.steps.memoryFallback=await op(page,state,'memoryFallback',{name:name+'-resident-budget'});
        entry.steps.memoryRefusalHud=await imageUi(page,name+'-resident-budget-hud');
        const memoryRestore={width:1800,height:1500};await page.setViewportSize(memoryRestore);
        await page.waitForFunction(size=>{const s=window.__simRef?.(),h=window.__gpuHealth?.();return s&&Math.abs(s.W-size.width)<1e-8&&Math.abs(s.H-size.height)<1e-8&&h.paused&&!h.queuePending&&!s.materialBusy;},memoryRestore,{timeout:60000});await render(page);
        entry.steps.memoryRestoreGeometry=await op(page,state,'resize',{size:memoryRestore,phase:'deferred'});
        entry.steps.memoryRestoreAdmission=await op(page,state,'admission');
        entry.images.push(await op(page,state,'capture',{name:name+'-resident-budget-restored',mode:0}));
        const rockPoint=await page.evaluate(()=>[window.__simRef().obst[0],window.__simRef().obst[1]]);await selectTool(page,'erase');await page.mouse.click(rockPoint[0],rockPoint[1]);await render(page);assert((await runtime(page)).simulation.rocks===0,'Rock deletion before fresh lifecycle failed');
        process.stdout.write(`M2 app ${name}: mapped capture lifecycle\n`);
        entry.steps.resetGate=await op(page,state,'beginCaptureGate',{phase:'reset'});await page.locator('#o_resetWater').click();
        entry.steps.resetGateResult=await op(page,state,'finishCaptureGate');await idle(page);await render(page);entry.steps.reset=await op(page,state,'resetCheck');
        entry.steps.disableGate=await op(page,state,'beginCaptureGate',{phase:'disable'});entry.steps.disableImmediate=await op(page,state,'startDisable');
        entry.steps.disableGateResult=await op(page,state,'finishCaptureGate');await idle(page);await op(page,state,'admission');
        // Bound the 3D teardown, and test the documented fresh pure-water 2D return.
        await page.evaluate(()=>{const u=new URL(location.href);u.searchParams.set('pcount','600');u.searchParams.delete('passiveInk');u.searchParams.delete('passiveInkRender');history.replaceState(null,'',u);});
        await page.setViewportSize({width:960,height:720});await page.waitForFunction(()=>Math.abs(window.__simRef().W-960)<1e-8&&!window.__gpuHealth().queuePending,null,{timeout:60000});await render(page);
        entry.steps.modeGate=await op(page,state,'beginCaptureGate',{phase:'mode'});entry.steps.modeUi=await switchMode(page,'mode3d');entry.steps.modeGateResult=await op(page,state,'finishCaptureGate');
        await page.waitForFunction(()=>{const h=window.__gpuHealth?.();return h?.ready&&h.mode==='3d-pbf'&&!h.queuePending&&window.__bootState?.mode==='pbf'&&window.__bootState.phase==='running';},null,{timeout:120000});
        assert(await page.evaluate(()=>window.__benchmark2D===undefined),'2D benchmark survived teardown');entry.steps.threeD=await runtime(page);
        entry.steps.returnUi=await switchMode(page,'mode2d');await wait2D(page);entry.steps.returned=await op(page,state,'returned');entry.steps.returnCleanup=await cleanupScene(page,name+'-returned');
        // Scene persistence can restore the previous 2D count; make the small
        // lifecycle fixture explicit through a supported range-control value.
        await controls(page,{o_pcount:600,o_water:100});await render(page);entry.steps.returnFullWater=await runtime(page);
        await qualifiedLighting(page);await page.evaluate(()=>window.__inkAppearance2D.enable());await render(page);
        const fresh=await retain(page,{backend,count:600});
        try{entry.steps.homeGate=await op(page,fresh,'beginCaptureGate',{phase:'home'});entry.steps.homeUi=await switchMode(page,'bootHome');
          await page.waitForFunction(()=>document.body.classList.contains('menu')&&window.__inkAppearance2D===undefined,null,{timeout:60000});
          let oldContextError;try{await fresh.evaluate(state=>state.api.state());}catch(error){oldContextError=error.message;}
          assert(oldContextError,'Old application handle survived home navigation');
          const outcomes=report.captureOutcomes.filter(event=>event.case===name&&event.phase==='home');assert(!outcomes.some(event=>event.outcome.ok),'Old capture delivered during home navigation');
          entry.steps.homeNavigation={proofKind:'Browser document replaced; old handle invalidated and no successful old capture callback. API AbortError is qualified separately by mode teardown.',captureOutcomeObserved:outcomes.length>0,oldContextError,outcomes,runtime:await runtime(page)};
        }finally{await fresh.dispose();}
      }
      entry.ok=true;process.stdout.write(`M2 app ${name}: complete\n`);
    }catch(error){entry.failure=error.stack||String(error);if(currentPage){try{entry.failureRuntime=await runtime(currentPage);entry.failureImage=await imageUi(currentPage,name+'-failure');}catch{}}
      throw error;
    }finally{await state?.dispose();currentState=null;await context.close();currentPage=null;}
  }
  assert(report.cases.length===4&&report.cases.every(c=>c.ok),'Missing completed actual app case');
  assert(report.pageErrors.length===0&&report.gpuErrors.length===0,'App/GPU error occurred');report.ok=true;
}catch(error){report.failure=error.stack||String(error);}
finally{await currentState?.dispose().catch(()=>{});await browser?.close();}
const after=await hashes();Object.assign(report,{sourceHashesBefore:before,sourceHashesAfter:after,sourcesUnchanged:JSON.stringify(before)===JSON.stringify(after),finishedAt:new Date().toISOString()});
report.ok=Boolean(report.ok&&report.sourcesUnchanged&&report.pageErrors.length===0&&report.gpuErrors.length===0);
if(!report.sourcesUnchanged)report.failure??='Source changed during actual app campaign';
report.previousReportArchive=await archive(directory+'app-result.json');await writeFile(directory+'app-result.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({ok:report.ok,sourcesUnchanged:report.sourcesUnchanged,cases:report.cases.map(c=>({name:c.name,ok:c.ok})),imageFiles:report.imageFiles.length,pageErrors:report.pageErrors,gpuErrors:report.gpuErrors,failure:report.failure}));
process.exitCode=report.ok?0:1;
