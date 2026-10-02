// Real app page operations. Retained state is a Playwright JSHandle, not a global.
// No optical/source/index/alive/material buffer is ever overwritten by the probe.
const assert = (v, message) => { if (!v) throw Error(message); };
const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const noAdvance = (a, b) => assert(a.physicsTicks === b.physicsTicks && a.simulationElapsedTime === b.simulationElapsedTime, 'Paused operation advanced host time');
const checked = (r) => { assert(r.ok, `Material refusal: ${r.reason}`); return r; };
const hash = async (array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', array.buffer.slice(array.byteOffset, array.byteOffset + array.byteLength)))).map(v => v.toString(16).padStart(2, '0')).join('');
const bits = s => new Uint32Array(s.concentrations.buffer, s.concentrations.byteOffset, s.concentrations.length);

// Observe idle and request the frame in one browser task, so a dirty UI frame
// cannot start between two remote Playwright calls.
export async function renderAppFrame() {
  const started = performance.now();
  while (true) {
    const h = window.__gpuHealth?.(), sim = window.__simRef?.();
    assert(!h?.fatalGpuError && !h?.rendererError && !h?.simulationError, 'Unhealthy render admission');
    if (h?.ready && h.mode === '2d' && h.paused && !h.queuePending && !sim?.materialBusy && !sim?.materialNeedsFlush) break;
    assert(performance.now() - started < 60000, 'Render admission idle timeout');
    await new Promise(requestAnimationFrame);
  }
  return await window.__benchmark2D.renderCurrent();
}

// Admission and invocation share one browser task. This waits only before nominal
// work; deliberate busy/budget/source-refusal probes call their APIs directly.
async function invokeAtAppIdle(startOperation){
  const started=performance.now();
  while(true){
    const h=window.__gpuHealth?.(),sim=window.__simRef?.();
    assert(!h?.fatalGpuError&&!h?.rendererError&&!h?.simulationError,'Unhealthy nominal material admission');
    if(h?.ready&&h.mode==='2d'&&h.paused&&!h.queuePending&&!sim?.materialBusy&&!sim?.materialNeedsFlush)return startOperation();
    assert(performance.now()-started<60000,'Nominal material admission idle timeout');
    await new Promise(requestAnimationFrame);
  }
}
async function observeHostCountCheckpoint(sim){
  const sample=()=>({hostN:sim.N,gpu:!!sim.gpu,pollBusy:!!sim._pollBusy,hasPollPromise:!!sim.pollPromise,
    materialBusy:!!sim.materialBusy,queuePending:!!window.__gpuHealth?.().queuePending,tap:{...sim.tap}});
  const before=sample(),after=await invokeAtAppIdle(sample);
  return{method:'passive host/poll observation after ordinary app idle; no forced poll or N assignment',before,after};
}
export function runtimeState() {
  const sim = window.__simRef?.(), canvas = document.getElementById('c');
  return { diffusion:window.__inkDiffusion2D?.state(),health: window.__gpuHealth?.(), boot: window.__bootState, appearance: window.__inkAppearance2D?.state(),
    hud: document.getElementById('hud')?.textContent, viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
    canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
    simulation: sim ? { W: sim.W, H: sim.H, N: sim.N, maxN: sim.maxN, gpu: !!sim.gpu, materialEnabled: sim.materialEnabled,
      materialBusy: sim.materialBusy, bodies: sim.bodies.length, rocks: sim.obstN, tap: { ...sim.tap }, hole: { ...sim.hole } } : null,
    lighting: Object.fromEntries(['o_lightAz','o_lightEl','o_lightModel','o_lightKind','o_spotI','o_lightI','o_skyI','o_auto','o_res','o_qual'].map(id => {
      const el = document.getElementById(id); return [id, el?.type === 'checkbox' ? el.checked : el?.value]; })) };
}
function health() {
  const h = window.__gpuHealth?.();
  assert(h?.ready && h.mode === '2d' && !h.fatalGpuError && !h.rendererError && !h.simulationError, 'Unhealthy real 2D app'); return h;
}
function validate(s) {
  assert(s.version === 1 && s.dimension === 2, 'Snapshot version/dimension');
  assert(s.liveCount === s.particleIds.length && s.liveCount === s.concentrations.length, 'Authoritative snapshot arrays');
  assert(new Set(s.particleIds).size === s.liveCount, 'Duplicate live ID'); const cb = bits(s); let q = 0;
  for (let i = 0; i < s.liveCount; i++) {
    const c = s.concentrations[i]; assert(s.particleIds[i] !== 0 && Number.isFinite(c) && c >= 0 && c <= 1, 'Invalid c/ID');
    assert(s.material[i*4] === s.particleIds[i] && s.material[i*4+2] === cb[i], 'Material/physical concentration alignment');
    assert(s.physical.subarray(i*4,i*4+4).every(Number.isFinite), 'Nonfinite physical state'); q += c;
  }
  assert(q === s.QLive, 'Quantity differs from independent f64 sum'); const l = s.ledger;
  assert(Math.abs(q-(l.initialQ+l.injectedQ+l.emittedQ-l.removedQ)) <= 1e-5*Math.max(1,l.initialQ+l.injectedQ+l.emittedQ+l.removedQ), 'Material balance');
}
async function summary(s) {
  validate(s); return { epoch:s.epoch, revision:s.revision, capacity:s.capacity, liveCount:s.liveCount, QLive:s.QLive,
    simulatedSeconds:s.simulatedSeconds, spacing:s.spacing, profile:s.profile, ledger:s.ledger,
    hashes:{ physical:await hash(s.physical), material:await hash(s.material), ids:await hash(s.particleIds), concentration:await hash(s.concentrations) } };
}
function sameMatter(a,b) {
  assert(a.epoch === b.epoch && a.liveCount === b.liveCount, 'Epoch/population changed');
  const ab=bits(a), bb=bits(b), old=new Map(Array.from(a.particleIds,(id,i)=>[id,ab[i]]));
  for(let i=0;i<b.liveCount;i++) assert(old.get(b.particleIds[i])===bb[i], 'Concentration changed by ID');
  assert(a.QLive===b.QLive, 'Quantity changed without source/sink');
}
async function savePixels(frame,name) {
  assert(frame.rgba.length===frame.width*frame.height*4, 'Owned capture layout');
  const canvas=document.createElement('canvas'); canvas.width=frame.width; canvas.height=frame.height;
  const ctx=canvas.getContext('2d'), image=ctx.createImageData(frame.width,frame.height); image.data.set(frame.rgba); ctx.putImageData(image,0,0);
  const path=await window.saveM3AppImage(name+'.png',canvas.toDataURL('image/png'));
  return {name,path,width:frame.width,height:frame.height,byteLength:frame.rgba.byteLength,sha256:await hash(frame.rgba)};
}
async function legacyOperation({operation,state,backend,count,name,mode,size,phase}) {
  if(operation==='retain') {
    const sim=window.__simRef(),api=window.__inkAppearance2D,h=health();
    assert(h.paused&&!h.queuePending&&!sim.materialBusy,'Retain requires paused idle'); assert(!!sim.gpu===(backend==='gpu'),'Wrong actual backend');
    assert(sim.materialEnabled,'M1 URL activation absent'); const initial=await sim.readMaterialSnapshot(); validate(initial);
    assert(initial.liveCount===count&&initial.QLive===0,'Requested count not genuinely alive/pure');
    assert(sim.bodies.length===0&&sim.obstN===0&&!sim.tap.on&&sim.hole.w===0,'Fresh scene unexpected objects/emitter/hole');
    return {sim,api,backend,count,initial,last:initial,viewport:[sim.W,sim.H]};
  }
  assert(state,'Missing retained application'); const {sim,api}=state;
  if(operation==='summary') return {snapshot:await summary(state.last),runtime:runtimeState()};
  if(operation==='snapshot') {state.last=await sim.readMaterialSnapshot();state.viewport=[sim.W,sim.H]; return {snapshot:await summary(state.last),runtime:runtimeState()};}
  if(operation==='snapshotResizeBusy') {
    assert(sim.gpu,'Snapshot reservation proof requires real GPU');
    await renderAppFrame();const before=runtimeState(),old=state.last,device=sim.device,original=device.createBuffer;
    let release,entered,selected=false;
    const held=new Promise(resolve=>{release=resolve;}),mapped=new Promise(resolve=>{entered=resolve;});
    device.createBuffer=function(descriptor){const buffer=original.call(device,descriptor);
      if(!selected&&(descriptor.usage&GPUBufferUsage.MAP_READ)&&descriptor.size>=128*1024&&descriptor.size<1024*1024){
        selected=true;const map=buffer.mapAsync.bind(buffer);buffer.mapAsync=async(...args)=>{await map(...args);entered();await held;};
      }return buffer;
    };
    const reading=sim.readMaterialSnapshot().then(snapshot=>({snapshot}),error=>({error}));let timer;
    try {
      await Promise.race([mapped,reading.then(()=>{throw Error('Snapshot did not enter real map gate');}),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Snapshot map gate timeout')),30000);})]);
      device.createBuffer=original;assert(sim.materialBusy,'Snapshot does not own M1 reservation');
      const control=document.getElementById('o_auto');assert(control instanceof HTMLInputElement&&!control.checked,'Expected manual resolution');
      // The real UI handler schedules resize after 100 ms even at the same resolution.
      control.dispatchEvent(new Event('change',{bubbles:true}));const started=performance.now();let frames=0;
      do{await new Promise(requestAnimationFrame);frames++;assert(performance.now()-started<30000,'Snapshot resize hold timeout');}while(performance.now()-started<200);
      const during=runtimeState();assert(sim.materialBusy,'Reservation released before resize timer');
      assert(during.appearance.ownerGeneration===before.appearance.ownerGeneration&&during.appearance.reason!=='allocation','Busy snapshot poisoned M2 owner');
      release();const outcome=await reading;if(outcome.error)throw outcome.error;
      const retryStarted=performance.now();
      while(api.state().ownerGeneration===before.appearance.ownerGeneration){
        const h=health();assert(h.paused,'Deferred resize resumed playback');
        assert(performance.now()-retryStarted<60000,'Deferred resize did not publish a fresh owner');await new Promise(requestAnimationFrame);
      }
      await renderAppFrame();const next=await sim.readMaterialSnapshot(),after=runtimeState();sameMatter(old,next);assert(equal(old.physical,next.physical),'Deferred same-size resize moved particles');
      noAdvance(before.health,after.health);assert(after.appearance.effective&&!after.appearance.pending&&!after.appearance.reason,'Paused resize did not resume after snapshot');state.last=next;
      return {actualMapCompletedBeforeDelay:true,heldAcrossResizeTimer:true,observedAnimationFrames:frames,before,during,after,snapshot:await summary(next)};
    }finally{clearTimeout(timer);device.createBuffer=original;release();await reading;}
  }
  if(operation==='refusedBudget' || operation==='memoryFallback') {
    const old=await sim.readMaterialSnapshot(),h0=health();assert(old.QLive>0,'Refusal proof needs genuinely colored material');
    const reason=operation==='refusedBudget'?'unresolved':'budget';
    const admission=operation==='refusedBudget'?await api.enable({sourceCellBudget:1}):api.state();
    const assertRefused=()=>{const s=api.state();assert(s.requested&&!s.pending&&!s.effective&&s.reason===reason,`Refusal ${reason} not settled/sticky: ${JSON.stringify(s)}`);return s;};
    assertRefused();const subsequent=[];
    for(let i=0;i<2;i++){await renderAppFrame();subsequent.push(assertRefused());}
    const refused=await api.capture();const refusedState=assertRefused();await api.disable();
    assert(!api.state().requested&&!api.state().effective&&api.state().residentBytes===0,'Refusal comparison off owner persists');
    const off=await api.capture();assert(refused.width===off.width&&refused.height===off.height,'Refusal fallback dimensions');
    let changedBytes=0,maxByteError=0;for(let i=0;i<off.rgba.length;i++){const e=Math.abs(refused.rgba[i]-off.rgba[i]);changedBytes+=e!==0;maxByteError=Math.max(maxByteError,e);}
    assert(changedBytes===0,'Refused native frame differs from whole historical water fallback');
    const restored=await api.enable();
    if(operation==='refusedBudget')assert(restored.requested&&!restored.pending&&restored.effective,'Default source budget did not restore effective image');
    else assertRefused();
    const next=await sim.readMaterialSnapshot();sameMatter(old,next);assert(equal(old.physical,next.physical),'Refusal/capture/re-enable moved paused source');noAdvance(h0,health());state.last=next;
    return {proofKind:operation==='refusedBudget'?'real optical-budget exhaustion':'software resident-budget gate, no hardware OOM',
      requestedSourceCellBudget:operation==='refusedBudget'?1:undefined,admission,subsequent,refusedState,
      fallback:await savePixels(refused,name+'-refused'),waterOff:await savePixels(off,name+'-water-off'),changedBytes,maxByteError,
      restored,snapshot:await summary(next),health:health()};
  }
  if(operation==='admission') {
    const before=runtimeState(),old=await sim.readMaterialSnapshot(),admission=await api.enable(),after=runtimeState();
    if(phase==='refused') {
      assert(admission.requested&&!admission.effective&&admission.reason==='unsupported-lighting','Oblique admission not explicit');
      assert(JSON.stringify(before.lighting)===JSON.stringify(after.lighting),'Activation changed lighting intentions');
      const hud=document.getElementById('hud'),rect=hud.getBoundingClientRect();
      assert(hud.textContent.trim().length>0&&rect.width>0&&getComputedStyle(hud).display!=='none','Refusal HUD hidden');
    } else assert(admission.requested&&admission.effective,`Qualified appearance refused: ${admission.reason}`);
    const next=await sim.readMaterialSnapshot(); sameMatter(old,next); assert(equal(old.physical,next.physical),'Admission moved paused source');
    noAdvance(before.health,after.health); state.last=next; return {before,after,admission,snapshot:await summary(next)};
  }
  if(operation==='expectAdmission') {
    await renderAppFrame(); const appearance=api.state();
    assert(appearance.requested&&!appearance.effective&&appearance.reason===phase,`Expected ${phase}, got ${appearance.reason}`);
    const next=await sim.readMaterialSnapshot();sameMatter(state.last,next);assert(equal(state.last.physical,next.physical),'Refusal moved source');state.last=next;
    return {appearance,runtime:runtimeState(),snapshot:await summary(next)};
  }
  if(operation==='capture') {
    const old=await sim.readMaterialSnapshot(),h0=health();if(mode!==undefined)await api.setDiagnostic(mode);
    const frame=await api.capture(),result=await savePixels(frame,name),next=await sim.readMaterialSnapshot();
    sameMatter(old,next);assert(equal(old.physical,next.physical),'Capture moved source');noAdvance(h0,health());state.last=next;
    return {...result,diagnostic:mode??0,appearance:api.state(),snapshot:await summary(next),health:health()};
  }
  if(operation==='neutral') {
    const old=await sim.readMaterialSnapshot();assert(old.QLive===0,'Neutral snapshot contains ink');
    await api.disable();const offState=api.state();assert(!offState.requested&&!offState.effective&&offState.residentBytes===0,'Off retains M2 resources');
    const off=await api.capture();await api.enable();const onState=api.state();assert(onState.effective,'Neutral unavailable');const on=await api.capture();
    assert(off.width===on.width&&off.height===on.height,'Neutral image dimensions');let changedBytes=0,maxByteError=0;
    for(let i=0;i<on.rgba.length;i++){const e=Math.abs(on.rgba[i]-off.rgba[i]);changedBytes+=e!==0;maxByteError=Math.max(maxByteError,e);}
    assert(changedBytes===0,'Native c=0 off/on pixels differ');const next=await sim.readMaterialSnapshot();sameMatter(old,next);assert(equal(old.physical,next.physical),'Neutral source moved');state.last=next;
    return {off:await savePixels(off,name+'-off'),on:await savePixels(on,name+'-on'),changedBytes,maxByteError,offState,onState,snapshot:await summary(next)};
  }
  if(operation==='coloredPair') {
    const old=await sim.readMaterialSnapshot(),h0=health();assert(old.QLive>0,'Colored comparison needs real ink');
    await api.setDiagnostic(0);const on=await api.capture();await api.disable();const off=await api.capture();await api.enable();
    assert(on.width===off.width&&on.height===off.height,'Colored native dimensions differ');let changedPixels=0,maxByteError=0;
    const bounds=[on.width,on.height,-1,-1];
    for(let y=0;y<on.height;y++)for(let x=0;x<on.width;x++){
      const i=(y*on.width+x)*4;let changed=false;for(let channel=0;channel<3;channel++){
        const error=Math.abs(on.rgba[i+channel]-off.rgba[i+channel]);maxByteError=Math.max(maxByteError,error);changed||=error!==0;
      }
      if(changed){changedPixels++;bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);}
    }
    assert(changedPixels>0,'Actual colored ink has no effect on native pixels');
    const next=await sim.readMaterialSnapshot();sameMatter(old,next);assert(equal(old.physical,next.physical),'Colored comparison moved source');noAdvance(h0,health());state.last=next;
    return {on:await savePixels(on,name+'-ink-on'),off:await savePixels(off,name+'-water-off'),changedPixels,maxByteError,bounds,snapshot:await summary(next)};
  }
  if(operation==='inject') {
    const old=await sim.readMaterialSnapshot(),h0=health(),sorted=Array.from({length:old.liveCount},(_,i)=>i).sort((a,b)=>old.physical[a*4+1]-old.physical[b*4+1]);
    const picks=[sorted[Math.floor(sorted.length*.12)],sorted[Math.floor(sorted.length*.88)]],commands=[];
    for(const index of picks){const command={epoch:old.epoch,center:[old.physical[index*4],old.physical[index*4+1]],radius:old.spacing*6,dose01:.65};commands.push({command,result:checked(await api.inject(command))});}
    const next=await sim.readMaterialSnapshot();assert(next.QLive>old.QLive,'Injection not applied');assert(equal(old.physical,next.physical)&&equal(old.particleIds,next.particleIds),'Dose moved/replaced carriers');
    noAdvance(h0,health());assert(next.simulatedSeconds===old.simulatedSeconds,'Injection advanced backend');assert(api.state().effective&&api.state().epoch===next.epoch&&api.state().revision===next.revision,'Injection image stale');state.last=next;
    return {commands,before:await summary(old),after:await summary(next),appearance:api.state(),health:health()};
  }
  if(operation==='advance') {
    const old=state.last,next=await sim.readMaterialSnapshot();sameMatter(old,next);assert(next.simulatedSeconds>old.simulatedSeconds,'UI playback did not advance backend');
    assert(!equal(old.physical,next.physical),'Playback did not move carriers');state.last=next;return {before:await summary(old),after:await summary(next),appearance:api.state(),health:health()};
  }
  if(operation==='toggle') {
    const old=await sim.readMaterialSnapshot(),h0=health();await api.disable();const disabled=api.state();assert(!disabled.requested&&disabled.residentBytes===0,'Disable retained M2 allocation');
    const mid=await sim.readMaterialSnapshot();sameMatter(old,mid);assert(equal(old.physical,mid.physical),'Disable moved source');await api.enable();assert(api.state().effective,'Re-enable failed');
    const next=await sim.readMaterialSnapshot();sameMatter(old,next);assert(equal(old.physical,next.physical),'Re-enable moved source');noAdvance(h0,health());state.last=next;
    return {disabled,enabled:api.state(),snapshot:await summary(next)};
  }
  if(operation==='resize') {
    const old=state.last,next=await sim.readMaterialSnapshot();sameMatter(old,next);const ratios=[sim.W/state.viewport[0],sim.H/state.viewport[1]];let maxError=0;
    for(let i=0;i<next.liveCount;i++)for(let axis=0;axis<4;axis++){const expected=old.physical[i*4+axis]*ratios[axis%2],e=Math.abs(next.physical[i*4+axis]-expected);maxError=Math.max(maxError,e);assert(e<=4*2**-23*Math.max(1,Math.abs(expected)),`Resize f32 physical scale bound: ${JSON.stringify({index:i,id:next.particleIds[i],axis,old:old.physical[i*4+axis],expected,actual:next.physical[i*4+axis],error:e,ratios,from:state.viewport,to:[sim.W,sim.H]})}`);}
    assert(Math.abs(sim.W-size.width)<=1e-9&&Math.abs(sim.H-size.height)<=1e-9,'Actual physical resize missing');if(phase==='budget')assert(api.state().requested&&!api.state().pending&&!api.state().effective&&api.state().reason==='budget','Resize did not refuse resident budget');else if(phase!=='deferred')assert(api.state().effective&&!api.state().pending&&api.state().epoch===next.epoch&&api.state().revision===next.revision,'Resize mixed image revisions');
    assert(next.simulatedSeconds===old.simulatedSeconds,'Resize advanced backend');state.viewport=[sim.W,sim.H];state.last=next;return {ratios,maxError,snapshot:await summary(next),runtime:runtimeState()};
  }
  if(operation==='prepareCull') {
    const before=await sim.readMaterialSnapshot(),n=Math.min(32,before.liveCount);
    if(sim.gpu){const pv=before.physical.slice(0,n*4);for(let i=0;i<n;i++)pv.set([sim.W+240+i,-80,0,0],i*4);sim.device.queue.writeBuffer(sim.pvBuf,0,pv);await sim.device.queue.onSubmittedWorkDone();}
    else for(let i=0;i<n;i++){sim.px[i]=sim.W+240+i;sim.py[i]=-80;sim.vx[i]=sim.vy[i]=0;}
    state.preCull=before;state.cullCount=n;return {physicalSlotsMoved:n,location:'x>W+240,y=-80,velocity=0',wroteOnlyPhysicalPositionsAndVelocities:true,naturalHoleDrainageQualified:false,before:await summary(before)};
  }
  if(operation==='checkCull') {
    const next=await sim.readMaterialSnapshot();assert(next.liveCount===state.preCull.liveCount-state.cullCount,'Real cull count');const removed=new Set(state.preCull.particleIds.slice(0,state.cullCount));
    assert(next.particleIds.every(id=>!removed.has(id)),'Culled IDs remain alive');state.last=next;return {after:await summary(next),appearance:api.state()};
  }
  if(operation==='setEmitter') {
    const old=await sim.readMaterialSnapshot();checked(sim.setEmitterConcentration(phase==='clear'?0:1));checked(await sim.flushMaterialCommands());state.preEmission=old;
    return {concentration:phase==='clear'?0:1,before:await summary(old)};
  }
  if(operation==='checkEmitter') {
    const next=await sim.readMaterialSnapshot(),old=state.preEmission,ids=new Set(old.particleIds),births=Array.from(next.particleIds,(id,index)=>({id,index})).filter(p=>!ids.has(p.id));
    assert(births.length>0,'Real tap emitted no new IDs');assert(births.every(p=>next.concentrations[p.index]===(phase==='clear'?0:1)),'Emitter c/ID mapping');
    const ob=bits(old),nb=bits(next),previous=new Map(Array.from(old.particleIds,(id,i)=>[id,ob[i]]));for(let i=0;i<next.liveCount;i++)if(previous.has(next.particleIds[i]))assert(nb[i]===previous.get(next.particleIds[i]),'Emitter changed existing c');
    state.last=next;return {phase,newIdCount:births.length,newIds:births.map(p=>p.id),snapshot:await summary(next),appearance:api.state()};
  }
  if(operation==='beginCaptureGate') {
    assert(sim.gpu,'Mapped lifecycle requires real GPU');const device=sim.device,original=device.createBuffer;let release,entered,selected=false;
    const wait=new Promise(r=>{release=r;}),mapped=new Promise(r=>{entered=r;}),gate={device,original,release,mapped,before:runtimeState(),phase};
    device.createBuffer=function(d){const buffer=original.call(device,d);if(!selected&&(d.usage&GPUBufferUsage.MAP_READ)&&d.size>=1024*1024){selected=true;const map=buffer.mapAsync.bind(buffer);buffer.mapAsync=async(...args)=>{await map(...args);entered();await wait;};}return buffer;};
    gate.pending=api.capture().then(()=>({ok:true}),error=>({ok:false,name:error.name,reason:error.reason,message:error.message}))
      .then(async outcome=>{if(phase==='home')await window.recordM2AppCaptureOutcome({phase,outcome});return outcome;});state.gate=gate;let timer;
    try{await Promise.race([mapped,gate.pending.then(()=>{throw Error('Capture did not enter map gate');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Capture map gate timeout')),30000);})]);
      if(phase==='mode'){gate.originalDestroy=device.destroy;gate.deviceDestroyCalls=0;device.destroy=function(...args){gate.deviceDestroyCalls++;return gate.originalDestroy.apply(this,args);};}}
    catch(error){release();await gate.pending;throw error;}finally{clearTimeout(timer);device.createBuffer=original;}
    return {phase,actualMapCompletedBeforeDelay:true,gateHeld:true,before:gate.before};
  }
  if(operation==='startDisable') {state.gate.disable=api.disable();const immediate=api.state();assert(!immediate.requested&&!immediate.effective,'Disable did not invalidate immediately');return {immediate};}
  if(operation==='finishCaptureGate') {
    const gate=state.gate;assert(gate,'Missing capture gate');
    let lostTimer;
    try{for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);gate.release();const outcome=await gate.pending;if(gate.disable)await gate.disable;assert(!outcome.ok&&outcome.name==='AbortError','Old capture invalidation outcome: '+JSON.stringify(outcome));
      let deviceLost;
      if(gate.phase==='mode'){
        const info=await Promise.race([gate.device.lost,new Promise((_,reject)=>{lostTimer=setTimeout(()=>reject(Error('Destroyed device loss not observed')),30000);})]);
        deviceLost={reason:info.reason,message:info.message};assert(gate.deviceDestroyCalls===1&&info.reason==='destroyed','Mode teardown did not destroy the real device');
      }
      return {phase:gate.phase,actualMapCompletedBeforeDelay:true,observedAnimationFrames:3,outcome,deviceDestroyCalls:gate.deviceDestroyCalls,deviceLost,before:gate.before,after:runtimeState()};}
    finally{clearTimeout(lostTimer);gate.device.createBuffer=gate.original;if(gate.originalDestroy)gate.device.destroy=gate.originalDestroy;gate.release();state.gate=null;}
  }
  if(operation==='resetCheck') {
    const next=await sim.readMaterialSnapshot();assert(next.epoch!==state.last.epoch&&next.QLive===0&&next.liveCount===state.count,'Reset not fresh pure epoch');state.last=next;return {snapshot:await summary(next),appearance:api.state(),health:health()};
  }
  if(operation==='returned') {
    const next=window.__simRef(),current=window.__inkAppearance2D;assert(next!==sim&&!next.materialEnabled&&!current.state().requested&&current.state().residentBytes===0,'2D return transferred old matter');let oldRefusal;
    try{await sim.readMaterialSnapshot();}catch(error){oldRefusal={name:error.name,reason:error.reason};}assert(oldRefusal&&(oldRefusal.name==='AbortError'||oldRefusal.reason==='aborted'),'Old owner remained live');return {freshDistinctOwner:true,oldRefusal,runtime:runtimeState()};
  }
  throw Error(`Unknown app operation ${operation}`);
}

// New M3 operations; copied M2 pause/capture/view utilities above are local to this file.
async function rawBuffer(device,source,bytes){
  const stage=device.createBuffer({size:bytes,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  try{const e=device.createCommandEncoder();e.copyBufferToBuffer(source,0,stage,0,bytes);device.queue.submit([e.finish()]);
    await stage.mapAsync(GPUMapMode.READ);return stage.getMappedRange().slice(0);}
  finally{try{stage.unmap();}catch{}stage.destroy();}
}
async function rawSource(sim){
  let pv,mat;if(sim.gpu){
    const reads=[rawBuffer(sim.device,sim.pvBuf,12000*16),rawBuffer(sim.device,sim.ink.current,12000*16)];
    const buffers=await Promise.all(reads);pv=new Uint32Array(buffers[0]);mat=new Uint32Array(buffers[1]);
  }else{pv=new Float32Array(12000*4);for(let i=0;i<sim.N;i++)pv.set([sim.px[i],sim.py[i],sim.vx[i],sim.vy[i]],i*4);mat=sim.ink.copyWords();}
  return{physical:await hash(pv),material:await hash(mat),bytes:pv.byteLength+mat.byteLength};
}
function controllerState(sim){const h=health(),ink=sim.ink;return{
  physicsTicks:h.physicsTicks,simulationElapsedTime:h.simulationElapsedTime,simulatedSeconds:sim.simulatedSeconds,N:sim.N,
  tap:{...sim.tap},mouse:{...sim.mouse},hole:{...sim.hole},profile:ink.profile,epoch:ink.epoch,
  revision:ink.revision,submittedRevision:ink.submittedRevision,executedRevision:ink.executedRevision,nextId:ink.nextId,
  commands:ink.commands.map(c=>({...c,center:[...c.center]})),journalCount:ink.journalCount,ledger:ink.ledger()};}
function samePaused(old,next){sameMatter(old,next);assert(equal(old.physical,next.physical),'Paused operation moved physical carriers');assert(old.simulatedSeconds===next.simulatedSeconds,'Paused operation advanced simulated time');}
export async function appOperation(args){
  const {operation,state,name,D,steps,dt,phase}=args;
  if(operation==='retain'){const s=await legacyOperation(args);s.diff=window.__inkDiffusion2D;assert(s.diff&&typeof s.diff.configure==='function'&&typeof s.diff.advance==='function','M3 app API absent');return s;}
  assert(state,'Missing M3 retained owner');const {sim,api,diff}=state;
  if(operation==='configure'){
    const old=await sim.readMaterialSnapshot(),h=health(),before=diff.state(),device=sim.gpu?sim.device:null,create=device?.createBuffer;let allocations=0,result;
    if(device&&phase==="budget")device.createBuffer=function(descriptor){allocations++;return create.call(device,descriptor);};
    try{result=await (phase==="budget"?diff.configure(D):invokeAtAppIdle(()=>diff.configure(D)));}finally{if(device&&phase==="budget")device.createBuffer=create;}
    const next=await sim.readMaterialSnapshot();samePaused(old,next);noAdvance(h,health());
    if(phase==='budget'){assert(allocations===0,"Budget refusal allocated candidate GPU buffers");assert(!result.ok&&result.reason==='budget','Expected actual coordinated M3 budget refusal');assert(next.profile.diffusionPerSecond===old.profile.diffusionPerSecond,'Refused config changed D');}
    else{checked(result);assert(next.profile.diffusionPerSecond===D&&diff.state().requestedD===D,'D profile publication missing');}
    state.last=next;return{result,allocations,before,after:diff.state(),snapshot:await summary(next),runtime:runtimeState()};
  }
  if(operation==='inject'){
    const old=await sim.readMaterialSnapshot(),h=health(),i=Math.floor(old.liveCount*.45);
    const command={epoch:old.epoch,center:[old.physical[i*4],old.physical[i*4+1]],radius:old.spacing*2,dose01:.9};
    const result=checked(await api.inject(command)),next=await sim.readMaterialSnapshot();
    assert(next.QLive>old.QLive&&equal(old.physical,next.physical)&&equal(old.particleIds,next.particleIds),'Injection missing or moved carriers');
    noAdvance(h,health());state.last=next;return{command,result,before:await summary(old),after:await summary(next),diffusion:diff.state()};
  }
  if(operation==='m3ticks'){
    const old=await sim.readMaterialSnapshot();validate(old);
    const result=await invokeAtAppIdle(()=>diff.stepTicks(steps??2));
    return{ticks:steps??2,result,admissionAndInvocationSameBrowserTask:true,sourceBefore:await summary(old)};
  }
  if(operation==='m3advance'){
    const old=await sim.readMaterialSnapshot(),before=diff.state();assert(old.profile.diffusionPerSecond>0,'D20 advance requires active diffusion');
    const result=await invokeAtAppIdle(()=>diff.advance(dt??1/120,steps??1));await diff.diagnostics();
    const next=await sim.readMaterialSnapshot();validate(next);
    assert(next.simulatedSeconds>old.simulatedSeconds&&!equal(old.physical,next.physical),'Real material/mechanical substeps did not advance');
    assert(diff.state().requestedD===20&&diff.state().state==='validated','M3 result not genuinely validated');
    const oldMap=new Map(Array.from(old.particleIds,(id,i)=>[id,bits(old)[i]]));let changedSurvivingC=0;
    const nb=bits(next);for(let i=0;i<next.liveCount;i++)if(oldMap.has(next.particleIds[i])&&oldMap.get(next.particleIds[i])!==nb[i])changedSurvivingC++;
    state.last=next;return{steps:steps??1,dt:dt??1/120,result,before,after:diff.state(),changedSurvivingC,
      snapshots:{before:await summary(old),after:await summary(next)},runtime:runtimeState(),trajectoryParityClaim:false};
  }
  if(operation==='m3observe'){
    await diff.diagnostics();const old=state.last,next=await sim.readMaterialSnapshot();validate(next);
    assert(next.simulatedSeconds>old.simulatedSeconds,'Real UI playback/stir did not advance');state.last=next;
    return{before:await summary(old),after:await summary(next),diffusion:diff.state(),runtime:runtimeState()};
  }
  if(operation==='refusedAdvance'){
    const old=await sim.readMaterialSnapshot(),rawBefore=await rawSource(sim);
    const command={epoch:old.epoch,center:[old.physical[0],old.physical[1]],radius:old.spacing*2,dose01:.05};checked(sim.addInk(command));
    const before=controllerState(sim),device=sim.gpu?sim.device:null,counters={write:0,submit:0};let error;
    const write=device?.queue.writeBuffer.bind(device.queue),submit=device?.queue.submit.bind(device.queue);
    if(device){device.queue.writeBuffer=(...a)=>{counters.write++;return write(...a);};device.queue.submit=(...a)=>{counters.submit++;return submit(...a);};}
    try{await diff.advance(100,1);}catch(e){error={name:e.name,message:e.message,reason:e.reason};}
    finally{if(device){device.queue.writeBuffer=write;device.queue.submit=submit;}}
    const after=controllerState(sim),refusal=diff.state();
    assert(error&&refusal.refusal?.reason==='budget'&&refusal.refusal.kCap>64,'Huge dt did not expose durable Kcap refusal');
    assert(JSON.stringify(before)===JSON.stringify(after),'Refused advance consumed pending command/controller/profile/time');
    assert(counters.write===0&&counters.submit===0,'Refused advance wrote or submitted GPU');
    const rawAfter=await rawSource(sim);assert(JSON.stringify(rawBefore)===JSON.stringify(rawAfter),'Refused advance changed raw carriers');
    // An independent retry admits the normal UI timestep. Subsequent explicit flush may apply the pending dose.
    if(phase==="retain"){state.pendingRefusal=true;return{dt:100,steps:1,command,before,after,error,refusal,counters,rawBefore,rawAfter,pendingCommandRetained:true};}
    checked(diff.retry());checked(await sim.flushMaterialCommands());state.last=await sim.readMaterialSnapshot();validate(state.last);
    return{dt:100,steps:1,command,before,after,error,refusal,counters,rawBefore,rawAfter,retry:diff.state(),snapshot:await summary(state.last)};
  }
  if(operation==='checkCull'){
    const countCheckpoint=await observeHostCountCheckpoint(sim),result=await legacyOperation(args);
    assert(sim.N===state.last.liveCount,'Actual host N disagrees with authoritative culled snapshot');
    state.cullCountCheckpoint=countCheckpoint;return{...result,countCheckpoint,authoritativeLiveCount:state.last.liveCount,hostN:sim.N};
  }
  if(operation==='checkEmitter'){
    const countCheckpoint=await observeHostCountCheckpoint(sim),old=state.preEmission,next=await sim.readMaterialSnapshot(),ids=new Set(old.particleIds),births=Array.from(next.particleIds,(id,index)=>({id,index})).filter(p=>!ids.has(p.id));
    validate(next);const expected=phase==='clear'?0:1,mismatches=births.filter(p=>next.concentrations[p.index]!==expected).map(p=>({id:p.id,index:p.index,concentration:next.concentrations[p.index],expected}));
    const evidence={phase,expected,oldLive:old.liveCount,newLive:next.liveCount,hostN:sim.N,newIdCount:births.length,
      tap:{...sim.tap},countCheckpoint,cullCountCheckpoint:state.cullCountCheckpoint,mismatches:mismatches.slice(0,64)};
    assert(births.length>0,'Real tap emitted no new IDs after one substep: '+JSON.stringify(evidence));
    assert(mismatches.length===0,'Newborn concentration differs after one substep: '+JSON.stringify(evidence));
    state.last=next;return{phase,newIdCount:births.length,newIds:births.slice(0,64).map(p=>p.id),evidence,snapshot:await summary(next),diffusion:diff.state()};
  }
  if(operation==='captureConfiguration'){
    assert(sim.gpu,'Configuration capture gate requires GPU');const old=await sim.readMaterialSnapshot(),before=diff.state();
    await legacyOperation({...args,operation:'beginCaptureGate',phase:'configuration'});const gate=state.gate;let settled=false;
    const configuration=diff.configure(0).then(result=>{settled=true;return result;},error=>{settled=true;throw error;});
    try{
      for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);
      const held=diff.state();assert(!settled&&held.requestedD===20&&held.configurationRevision===before.configurationRevision,'Configuration published while actual capture map retained');
      gate.release();const outcome=await gate.pending;assert(outcome.ok,'Non-invalidated capture failed during queued configuration');
      const result=checked(await configuration),next=await sim.readMaterialSnapshot();samePaused(old,next);assert(next.profile.diffusionPerSecond===0,'Queued D0 not published after capture');
      checked(await diff.configure(20));state.last=await sim.readMaterialSnapshot();samePaused(old,state.last);
      return{actualMapCompletedBeforeDelay:true,observedAnimationFrames:3,configurationStayedPending:true,before,held,outcome,result,after:diff.state(),snapshot:await summary(state.last)};
    }finally{gate.device.createBuffer=gate.original;gate.release();state.gate=null;}
  }
  if(operation==='finishResizeCapture'){
    const gate=state.gate;assert(gate?.phase==='resize','Missing retained resize capture');
    try{for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);
      assert(sim.W===state.viewport[0]&&sim.H===state.viewport[1],'Resize mutated source during capture map');
      gate.release();const outcome=await gate.pending;assert(outcome.ok,'Deferred resize invalidated certified old frame');
      return{phase:'resize',actualMapCompletedBeforeDelay:true,observedAnimationFrames:3,outcome,before:gate.before,after:runtimeState(),resizeDeferredUntilCaptureRelease:true};
    }finally{gate.device.createBuffer=gate.original;gate.release();state.gate=null;}
  }
  if(operation==='returned'){
    const result=await legacyOperation(args),next=window.__simRef(),fresh=window.__inkDiffusion2D?.state();
    assert(next!==sim&&fresh?.requestedD===0&&fresh.residentBytes===0&&!fresh.refusal,'Fresh 2D return inherited old M3 owner/profile/refusal');
    return{...result,diffusion:fresh,oldDiffusionBeforeMode:state.beforeModeDiffusion};
  }
  if(operation==='beforeMode'){
    state.beforeModeDiffusion=diff.state();assert(state.beforeModeDiffusion.requestedD===20&&state.beforeModeDiffusion.residentBytes>0,'Mode gate did not own live M3 allocation');return state.beforeModeDiffusion;
  }
  if(operation==='retiredCaptureBudget'){
    assert(sim.gpu,'Retired owner budget requires GPU');const {InkField2D}=await import('/src/inkField2d.ts');
    const checkedAppearance=s=>{assert(s.requested&&s.effective&&!s.pending,"Actual M2 owner refused: "+s.reason);return s;};const prototype=InkField2D.prototype,original=prototype.readDiagnostics;let lastOwner,oldOwner,originalMap,release,reading,timer,proof;
    prototype.readDiagnostics=function(...args){lastOwner=this;return original.apply(this,args);};
    try{
      checkedAppearance(await api.enable({}));assert(lastOwner,'Real current M2 owner not observed through diagnostics');oldOwner=lastOwner;
      assert(!oldOwner.diagnosticBusy,'Current owner diagnostic already busy before controlled map');
      const stage=oldOwner.diagnosticStagingBuffer;originalMap=stage.mapAsync;let entered;
      const held=new Promise(resolve=>{release=resolve;}),mapped=new Promise(resolve=>{entered=resolve;});
      stage.mapAsync=async function(...args){await originalMap.apply(stage,args);entered();await held;};
      reading=oldOwner.readDiagnostics().then(words=>({ok:true,wordCount:words.length}),error=>({ok:false,name:error.name,message:error.message}));
      await Promise.race([mapped,reading.then(()=>{throw Error('Retired owner did not reach real diagnostic map');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Retired diagnostic map timeout')),30000);})]);clearTimeout(timer);
      assert(oldOwner.diagnosticBusy,'Actual mapped old owner was not retained busy');
      checkedAppearance(await api.enable({}));const currentOwner=lastOwner;
      assert(currentOwner!==oldOwner&&oldOwner.diagnosticBusy,'Normal M2 candidate did not retire mapped old owner');
      const current=api.state(),canvas=document.getElementById('c'),rgbaStaging=Math.ceil(canvas.width*4/256)*256*canvas.height;
      const materialBytes=sim.inkMaterialResidentBytes,ownerBytes=materialBytes+oldOwner.residentBytes+currentOwner.residentBytes;
      const possibleM1Snapshot=oldOwner.options.capacity*32+32832;
      assert(ownerBytes<=32*1024*1024&&ownerBytes+rgbaStaging+possibleM1Snapshot>32*1024*1024,'Actual retired/current owner byte arithmetic does not discriminate capture peak');
      assert(current.effective&&current.transitionBytes>=ownerBytes,'Current image or retired-owner transition ledger missing');
      const capture=await appOperation({...args,operation:'captureBudget'});
      return proof={actualDiagnosticMapCompletedBeforeHold:true,oldOwner:{generation:oldOwner.generation,residentBytes:oldOwner.residentBytes,diagnosticBusy:oldOwner.diagnosticBusy},
        currentOwner:{generation:currentOwner.generation,residentBytes:currentOwner.residentBytes},materialBytes,ownerBytes,rgbaStaging,possibleM1Snapshot,
        capturePeakBytes:ownerBytes+rgbaStaging+possibleM1Snapshot,current,capture,geometryAndCanonicalSourceUnmodified:true};
    }finally{clearTimeout(timer);release?.();if(reading){const released=await reading;if(proof)proof.releasedDiagnosticRead=released;}if(oldOwner&&originalMap)oldOwner.diagnosticStagingBuffer.mapAsync=originalMap;prototype.readDiagnostics=original;}
  }
  if(operation==='captureBudget'){
    assert(sim.gpu,'GPU budget proof requires actual GPU');const before=await sim.readMaterialSnapshot(),device=sim.device,original=device.createBuffer,write=device.queue.writeBuffer,createEncoder=device.createCommandEncoder;
    let mapReadAllocations=0,mapCalls=0,pngCopies=0,queueWrites=0,otherReadbackAllocations=0,error;
    device.createBuffer=function(d){const b=original.call(device,d);if(d.usage&GPUBufferUsage.MAP_READ){
      if(d.size>=1024*1024){mapReadAllocations++;const map=b.mapAsync.bind(b);b.mapAsync=(...args)=>{mapCalls++;return map(...args);};}else otherReadbackAllocations++;
    }return b;};
    device.createCommandEncoder=function(...args){const e=createEncoder.apply(device,args),copy=e.copyTextureToBuffer.bind(e);e.copyTextureToBuffer=(source,destination,size)=>{
      if((destination.buffer.usage&GPUBufferUsage.MAP_READ)&&destination.buffer.size>=1024*1024)pngCopies++;
      return copy(source,destination,size);
    };return e;};
    device.queue.writeBuffer=function(...args){queueWrites++;return write.apply(device.queue,args);};
    try{await api.capture();}catch(e){error={name:e.name,reason:e.reason,message:e.message};}
    finally{device.createBuffer=original;device.createCommandEncoder=createEncoder;device.queue.writeBuffer=write;}
    assert(error&&(error.reason==='budget'||/budget/i.test(error.message)),'Oversized capture did not refuse software peak budget');
    assert(mapReadAllocations===0&&mapCalls===0&&pngCopies===0,'Peak-budget PNG refusal allocated staging, copied, or mapped');
    const next=await sim.readMaterialSnapshot();samePaused(before,next);state.last=next;
    return{error,mapReadAllocations,mapCalls,pngCopies,queueWrites,otherReadbackAllocations,
      counterScope:'PNG MAP_READ buffers >=1MiB; render/settle uniform writes observed separately before PNG preflight',
      before:await summary(before),after:await summary(next),runtime:runtimeState(),hardwareOOMClaim:false};
  }
  if(operation==='resetCheck'){
    const result=await legacyOperation(args);assert(diff.state().epoch===state.last.epoch&&!diff.state().refusal,'Reset did not invalidate old refusal/diagnostic epoch');return{...result,diffusion:diff.state()};
  }
  if(operation==='retryFlush'){
    assert(state.pendingRefusal&&diff.state().refusal?.reason==='budget'&&sim.ink.commands.length>0,'Refusal did not remain durable with pending command through UI frame');
    const before=controllerState(sim);checked(diff.retry());checked(await sim.flushMaterialCommands());
    state.last=await sim.readMaterialSnapshot();validate(state.last);state.pendingRefusal=false;
    return{before,after:controllerState(sim),diffusion:diff.state(),snapshot:await summary(state.last)};
  }
  if(operation==='pausedCheck'){
    const old=state.last,next=await sim.readMaterialSnapshot();samePaused(old,next);
    assert(next.profile.diffusionPerSecond===old.profile.diffusionPerSecond&&diff.state().requestedD===20,'View/DPR changed D');
    state.last=next;state.viewport=[sim.W,sim.H];return{snapshot:await summary(next),diffusion:diff.state(),runtime:runtimeState(),worldCarriersUnchanged:true};
  }
  return await legacyOperation(args);
}
