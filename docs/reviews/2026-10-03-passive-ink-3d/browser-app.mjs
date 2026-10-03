// Actual app operations. Retained owners are Playwright JSHandles, never globals.
const assert=(v,m)=>{if(!v)throw Error(m);};
const checked=r=>{assert(r.ok,'Material refusal: '+r.reason);return r;};
const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const bits=s=>new Uint32Array(s.concentrations.buffer,s.concentrations.byteOffset,s.concentrations.length);
const hash=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a.buffer.slice(a.byteOffset,a.byteOffset+a.byteLength)))).map(v=>v.toString(16).padStart(2,'0')).join('');
function health(){const h=window.__gpuHealth?.();assert(h?.ready&&h.mode==='3d-pbf'&&!h.fatalGpuError&&!h.rendererError&&!h.simulationError,'Unhealthy PBF app: '+JSON.stringify(h));return h;}
async function rendered(kind){const start=performance.now();for(;;){const h=window.__gpuHealth?.();assert(!h?.fatalGpuError&&!h?.rendererError&&!h?.simulationError&&!h?.rendererSwitchError,'Renderer failed: '+JSON.stringify(h));if(h?.ready&&h.rendererKind===kind&&!h.queuePending)return health();assert(performance.now()-start<60000,'First scheduled renderer frame absent: '+JSON.stringify(h));await new Promise(requestAnimationFrame);}}
function validate(s){assert(s.dimension===3&&s.version===1,'3D snapshot layout');assert(s.liveCount===s.particleIds.length&&new Set(s.particleIds).size===s.liveCount,'Live IDs not exhaustive/unique');
 let q=0;const cb=bits(s);for(let i=0;i<s.liveCount;i++){assert(s.particleIds[i]!==0&&Number.isFinite(s.concentrations[i])&&s.concentrations[i]>=0&&s.concentrations[i]<=1,'ID/concentration invalid');
  assert(s.material[i*4]===s.particleIds[i]&&s.material[i*4+2]===cb[i],'Canonical concentration bits differ');assert(s.positions.subarray(i*4,i*4+4).every(Number.isFinite)&&s.velocities.subarray(i*4,i*4+4).every(Number.isFinite),'Nonfinite 3D physical tuple');q+=s.concentrations[i];}
 assert(s.material.subarray(s.liveCount*4).every(v=>v===0),'Nonzero material tail');assert(q===s.QLive,'Independent f64 Q differs');const l=s.ledger;
 assert(Math.abs(q-(l.initialQ+l.injectedQ+l.emittedQ-l.removedQ))<=1e-5*Math.max(1,Math.abs(l.initialQ)+l.injectedQ+l.emittedQ+l.removedQ),'App ledger residual');}
async function summary(s){validate(s);return{epoch:s.epoch,revision:s.revision,capacity:s.capacity,liveCount:s.liveCount,QLive:s.QLive,spacing:s.spacing,simulatedSeconds:s.simulatedSeconds,
 ledger:s.ledger,hashes:{positions:await hash(s.positions),velocities:await hash(s.velocities),material:await hash(s.material),ids:await hash(s.particleIds)}};}
function sameMatter(a,b){assert(a.epoch===b.epoch&&a.liveCount===b.liveCount&&a.QLive===b.QLive,'Paused matter changed');const old=new Map(Array.from(a.particleIds,(id,i)=>[id,bits(a)[i]]));for(let i=0;i<b.liveCount;i++)assert(old.get(b.particleIds[i])===bits(b)[i],'c(id) changed');}
function unchangedTime(a,b){assert(a.physicsTicks===b.physicsTicks&&a.simulationElapsedTime===b.simulationElapsedTime,'Paused operation advanced host time');}
async function pixels(frame,name){assert(frame.rgba.length===frame.width*frame.height*4,'Frame layout');const c=document.createElement('canvas');c.width=frame.width;c.height=frame.height;
 const ctx=c.getContext('2d'),im=ctx.createImageData(frame.width,frame.height);im.data.set(frame.rgba);ctx.putImageData(im,0,0);
 return{name,path:await window.saveM4AppImage(name+'.png',c.toDataURL('image/png')),width:frame.width,height:frame.height,rgbaSha256:await hash(frame.rgba)};}
export function runtime(){const sim=window.__simRef?.();return{health:window.__gpuHealth?.(),state:window.__ink3D?.state(),hud:document.getElementById('hud')?.textContent,
 viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},simulation:sim?{N:sim.N,aliveN:sim.aliveN,CAP:sim.CAP,maxN:sim.maxN,tap:{...sim.tap},boxMin:[...sim.boxMin],boxMax:[...sim.boxMax],bodies:sim.bodies.length}:null};}
export async function appOperation({operation,state,name,count,value}){
 if(operation==='retain'){const sim=window.__simRef(),api=window.__ink3D,h=health();assert(h.paused&&!h.queuePending&&api,'Retain requires paused idle app');assert(!sim.materialEnabled,'Default allocated material');
  const off=await api.capture();checked(await api.enable());const initial=await api.snapshot();validate(initial);assert(initial.liveCount===count&&initial.QLive===0,'Initial actual population/pure water');
  const on=await api.capture();unchangedTime(h,health());return{sim,api,count,initial,last:initial,initialImages:{off:await pixels(off,name+'-off'),on:await pixels(on,name+'-on')},offOnChangedBytes:off.rgba.reduce((n,v,i)=>n+(v!==on.rgba[i]),0)};}
 assert(state,'Missing retained state');const{sim,api}=state;
 if(operation==='summary')return{snapshot:await summary(state.last),runtime:runtime(),initialImages:state.initialImages,offOnChangedBytes:state.offOnChangedBytes};
 if(operation==='snapshot'){state.last=await api.snapshot();return{snapshot:await summary(state.last),runtime:runtime()};}
 if(operation==='inject'){const before=await api.snapshot(),h=health(),center=[...before.positions.subarray(Math.min(20,before.liveCount-1)*4,Math.min(20,before.liveCount-1)*4+3)];
  const result=checked(await api.inject({epoch:before.epoch,center,radius:72,dose01:.7})),next=await api.snapshot();validate(next);assert(next.QLive>before.QLive,'3D local injection did not reach real porters');
  assert(equal(before.positions,next.positions)&&equal(before.velocities,next.velocities),'Paused injection moved mechanical state');unchangedTime(h,health());state.last=next;
  return{result,command:{epoch:before.epoch,center,radius:72,dose01:.7},snapshot:await summary(next),capture:await pixels(await api.capture(),name+'-injected-water')};}
 if(operation==='advance'){const before=await api.snapshot(),result=await api.advance(value),next=await api.snapshot();validate(next);const old=new Map(Array.from(before.particleIds,(id,i)=>[id,bits(before)[i]]));
  let survivors=0;for(let i=0;i<next.liveCount;i++)if(old.has(next.particleIds[i])){survivors++;assert(old.get(next.particleIds[i])===bits(next)[i],'D0 changed surviving concentration');}
  assert(next.simulatedSeconds>before.simulatedSeconds,'No simulated time advanced');state.last=next;return{result,survivors,snapshot:await summary(next),runtime:runtime()};}
 if(operation==='capture'){const before=await api.snapshot(),h=health(),frame=await api.capture(),next=await api.snapshot();sameMatter(before,next);assert(equal(before.positions,next.positions)&&equal(before.velocities,next.velocities),'Capture moved 3D state');unchangedTime(h,health());state.last=next;return{image:await pixels(frame,name),snapshot:await summary(next),runtime:runtime()};}
 if(operation==='grow'){const before=await api.snapshot(),h=health(),result=await api.grow(value),next=await api.snapshot();sameMatter(before,next);
  assert(next.capacity>before.capacity&&equal(before.positions,next.positions.subarray(0,before.positions.length))&&equal(before.velocities,next.velocities.subarray(0,before.velocities.length)),'Growth changed physical carriers');
  assert(equal(before.material,next.material.subarray(0,before.material.length)),'Growth changed canonical full old CAP');unchangedTime(h,health());state.last=next;
  return{result,before:await summary(before),after:await summary(next),capture:await pixels(await api.capture(),name+'-growth-paused-water'),runtime:runtime()};}
 if(operation==='switch'){const before=await api.snapshot(),h=health(),control=document.getElementById('o_renderer3d');assert(control instanceof HTMLSelectElement&&!control.disabled,'Renderer UI unavailable');control.value='hybrid';control.dispatchEvent(new Event('change',{bubbles:true}));unchangedTime(h,await rendered('hybrid'));const next=await api.snapshot();sameMatter(before,next);assert(window.__simRef()===sim&&equal(before.positions,next.positions)&&equal(before.velocities,next.velocities),'Switch changed simulator/carriers');const frame=await api.capture();unchangedTime(h,health());state.last=next;return{trigger:'actual renderer UI change event',snapshot:await summary(next),runtime:runtime(),capture:await pixels(frame,name+'-hybrid')};}
 if(operation==='resize'){const before=state.last,h=health(),next=await api.snapshot();sameMatter(before,next);assert(equal(before.positions,next.positions)&&equal(before.velocities,next.velocities),'Resize moved source');unchangedTime(h,health());state.last=next;return{snapshot:await summary(next),runtime:runtime(),capture:await pixels(await api.capture(),name+'-resize')};}
 if(operation==='emitter'){const before=await api.snapshot();checked(await api.setEmitter(value));const next=await api.snapshot();sameMatter(before,next);state.last=next;return{emitter:value,snapshot:await summary(next)};}
 if(operation==='heldReset'){
  const before=await api.snapshot(),device=sim.device,create=device.createBuffer;let release,entered,selected=false;
  const held=new Promise(r=>{release=r;}),mapped=new Promise(r=>{entered=r;});device.createBuffer=function(descriptor){const b=create.call(device,descriptor);
   if(!selected&&(descriptor.usage&GPUBufferUsage.MAP_READ)&&descriptor.size>=48*sim.CAP){selected=true;const map=b.mapAsync.bind(b);b.mapAsync=async(...args)=>{await map(...args);entered();await held;};}return b;};
  const reading=api.snapshot().then(s=>({s}),e=>({error:{name:e.name,message:e.message}}));let timer;
  try{await Promise.race([mapped,reading.then(()=>{throw Error('Snapshot map not held');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Actual map gate timeout')),30000);})]);
   device.createBuffer=create;for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);const during=runtime(),resetting=api.reset();let resetDone=false;void resetting.then(()=>{resetDone=true;});
   await Promise.resolve();assert(!resetDone,'Reset wrote before snapshot reservation ended');release();const outcome=await reading;assert(outcome.error,'Snapshot delivered success after reset invalidation');await resetting;
   const next=await api.snapshot();validate(next);assert(next.epoch!==before.epoch&&next.QLive===0,'Reset did not publish pure new epoch');state.last=next;
   return{actualMapResolvedBeforeDelay:true,heldAnimationFrames:3,during,outcome,after:await summary(next),runtime:runtime()};
  }finally{clearTimeout(timer);device.createBuffer=create;release();await reading;}
 }
 if(operation==='captureBudget'){
  const before=await api.snapshot(),h=health(),d=sim.device,create=d.createBuffer,submit=d.queue.submit;let allocations=0,submissions=0,refusal;
  d.createBuffer=function(...args){allocations++;return create.apply(d,args);};d.queue.submit=function(...args){submissions++;return submit.apply(d.queue,args);};
  try{await api.capture();}catch(e){refusal={name:e.name,message:e.message};}finally{d.createBuffer=create;d.queue.submit=submit;}
  assert(refusal&&/budget/.test(refusal.message),'Large actual PNG staging was not refused');assert(allocations===0&&submissions===0,'Budget refusal allocated/submitted capture');
  const next=await api.snapshot();sameMatter(before,next);assert(equal(before.positions,next.positions)&&equal(before.velocities,next.velocities),'Capture budget refusal moved source');unchangedTime(h,health());state.last=next;
  return{classification:'software PNG staging-budget gate on actual viewport; no hardware OOM',refusal,allocations,submissions,rendererCanvas:{width:document.getElementById('c').width,height:document.getElementById('c').height},runtime:runtime()};
 }
 if(operation==='heldUiGrowth'){
  const before=await api.snapshot(),device=sim.device,pop=device.popErrorScope;let entered,release,selected=false;
  const scoped=new Promise(r=>{entered=r;}),held=new Promise(r=>{release=r;});device.popErrorScope=async function(...args){const result=await pop.apply(device,args);if(!selected){selected=true;entered();await held;}return result;};
  const pc=document.getElementById('o_pcount');assert(pc instanceof HTMLInputElement,'Population control missing');let timer;
  try{pc.value='40000';pc.dispatchEvent(new Event('input',{bubbles:true}));pc.dispatchEvent(new Event('change',{bubbles:true}));
   await Promise.race([scoped,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Growth did not enter actual completed scope gate')),30000);})]);
   device.popErrorScope=pop;const during=runtime();assert(during.health.queuePending,'Growth lease absent while scope delayed');pc.value='1000';pc.dispatchEvent(new Event('input',{bubbles:true}));
   for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);release();const start=performance.now();
   while(sim.N!==1000||window.__gpuHealth().queuePending){assert(performance.now()-start<60000,'Growth/reset population queue deadlock');await new Promise(requestAnimationFrame);}
   const next=await api.snapshot();validate(next);assert(next.liveCount===1000&&next.epoch!==before.epoch&&next.QLive===0,'Latest queued UI reset not applied');assert(Number(pc.value)===1000,'Population control lost latest UI request');state.last=next;
   return{actualScopeResolvedBeforeDelay:true,heldAnimationFrames:3,growthRequested:40000,latestPopulationRequested:1000,before:await summary(before),during,after:await summary(next),runtime:runtime()};
  }finally{clearTimeout(timer);device.popErrorScope=pop;release();}
 }
 if(operation==='oldHandle'){assert(api.state().closed,'Old material owner not closed after mode change');let rejected;try{await api.snapshot();}catch(e){rejected={name:e.name,message:e.message};}assert(rejected,'Old API delivered snapshot after teardown');return{oldState:api.state(),rejected};}
 throw Error('Unknown M4 app operation '+operation);
}
