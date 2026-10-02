/** New diagnostic follow-up. Expected values come only from the frozen independent f64 oracle. */
import { SimGPU } from '/src/simGpu.ts';
import { gpuDeviceDescriptor } from '/src/renderSafety.ts';
import { InkDiffusionGpu2D } from '/src/inkDiffusionGpu2d.ts';
import { LIMITS,NOMINAL,coefficient,pairedGraph,evolve,cliqueExpected,measures,maxError,byId,errorById } from './oracle.mjs';
import { PROFILE,CAPACITY } from './oracle-cases.mjs';
const check=(condition,message)=>{if(!condition)throw Error(message);};
const accept=result=>{check(result?.ok,'Unexpected refusal: '+JSON.stringify(result));return result;};
const context0={externalResidentBytes:0,externalTransitionBytes:0};
const outcomeError=error=>({ok:false,name:error?.name,reason:error?.reason,message:error?.message||String(error)});
const outcome=async operation=>{try{const value=await operation();return {ok:true,value};}catch(error){return outcomeError(error);}};
const frames=async count=>{for(let i=0;i<count;i++)await new Promise(resolve=>requestAnimationFrame(resolve));};
async function archive(name,view){
 const bytes=new Uint8Array(view.buffer,view.byteOffset,view.byteLength);let binary='';
 for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
 return globalThis.saveM3FollowupVector?.(name,btoa(binary))??{saved:false,bytes:bytes.length};
}
async function readBuffer(device,buffer,bytes){
 const stage=device.createBuffer({size:bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
 try{const encoder=device.createCommandEncoder();encoder.copyBufferToBuffer(buffer,0,stage,0,bytes);device.queue.submit([encoder.finish()]);
  await stage.mapAsync(GPUMapMode.READ);return stage.getMappedRange().slice(0);}
 finally{try{stage.unmap();}catch{}stage.destroy();}
}
async function freshDevice(name,reference){
 const adapter=await navigator.gpu.requestAdapter();check(adapter,'No WebGPU adapter');
 const info=Object.fromEntries(['vendor','architecture','device','description'].map(k=>[k,adapter.info[k]]));
 if(reference)check(JSON.stringify(info)===JSON.stringify(reference),'Adapter family changed between follow-up gates');
 const device=await adapter.requestDevice(gpuDeviceDescriptor(adapter));
 const events=[],deliveries=[],context={expectedLoss:false,cleanup:false},emit=event=>{events.push(event);
  const delivery=globalThis.recordM3FollowupGpuEvent?.(event);if(delivery)deliveries.push(Promise.resolve(delivery));};
 device.addEventListener('uncapturederror',event=>{
  const message=event.error.message;
  const expected=context.expectedLoss&&/destroyed|device.*lost|lost.*device|mapped.*range|unmap/i.test(message);
  emit({gate:name,type:'uncapturederror',message,expected,phase:context.expectedLoss?'intentional-device-loss':'normal'});
 });
 device.lost.then(info=>emit({gate:name,type:'device-lost',reason:info.reason,message:info.message,
  expected:info.reason==='destroyed'&&(context.expectedLoss||context.cleanup),phase:context.expectedLoss?'intentional-device-loss':context.cleanup?'cleanup':'normal'}));
 return {device,info,context,events,async dispose(sim){
  try{sim?.destroyPassiveInk();}catch{}if(!context.expectedLoss)try{await device.queue.onSubmittedWorkDone();}catch{}
  context.cleanup=true;device.destroy();await device.lost;await Promise.all(deliveries);
 }};
}
async function freshSim(device){
 const sim=await SimGPU.create(1024,768,device);sim.maxN=2;sim.spawn();sim.tap.on=false;sim.wwScale=0;sim.bodies=[];sim.obstN=0;
 check(sim.N===2&&sim.CAP===CAPACITY,'True SimGPU pair/CAP fixture differs');
 const y=sim.tank.floor-100,physical=new Float32Array([500,y,0,0,511,y,0,0]);
 // Physical fixture only. Alive, IDs and material slots are always born through spawn/M1.
 device.queue.writeBuffer(sim.pvBuf,0,physical);
 accept(await sim.enablePassiveInk({...PROFILE,diffusionPerSecond:0}));
 let snapshot=await sim.readMaterialSnapshot();
 accept(sim.addInk({epoch:snapshot.epoch,center:[500,y],radius:1,dose01:.8}));
 snapshot=await sim.readMaterialSnapshot();check(snapshot.liveCount===2,'M1 pair census differs');
 check(snapshot.concentrations[0]===Math.fround(.8)&&snapshot.concentrations[1]===0,'M1 injection did not seed pair');
 accept(await sim.configureInkDiffusion(20,context0));
 return {sim,initial:snapshot,y,physical};
}
function carriers(snapshot){return Array.from(snapshot.particleIds,(id,i)=>({id,x:snapshot.physical[i*4],y:snapshot.physical[i*4+1],c:snapshot.concentrations[i]}));}
function fixedGeometry(sim,rock){
 const {L,R,top,floor}=sim.tank,w=9;
 return [{kind:'aabb',minX:L-w,minY:top,maxX:L,maxY:floor},
  {kind:'aabb',minX:R,minY:top,maxX:R+w,maxY:floor},
  {kind:'aabb',minX:L-w,minY:floor,maxX:R+w,maxY:floor+w},
  ...(rock?[{kind:'disk',x:rock[0],y:rock[1],radius:rock[2]}]:[])];
}
function compareEvolution(before,after,sim,dt,solids){
 const state=sim.inkDiffusionState,graph=pairedGraph(carriers(before),{D:20,beta:state.effectiveCoefficient,solids});
 const expected=evolve(graph,{dt:state.effectiveDt??Math.fround(dt)});
 const expectedById=byId(graph.particles,expected.c),error=errorById(carriers(after),after.concentrations,expectedById);
 check(error.error<=LIMITS.oneCycle,'True SimGPU exchange differs from independent pair graph: '+error.error);
 check(state.kActual===expected.kActual,'True SimGPU actual K differs from oracle');
 const a=measures(before.concentrations),b=measures(after.concentrations);
 check(Math.abs(b.Q-a.Q)<=LIMITS.conservation*Math.max(1,a.Q),'True SimGPU pair Q drift');
 check(b.variance-a.variance<=LIMITS.variance*Math.max(1,a.variance),'True SimGPU pair variance rose');
 return {error,before:a,after:b,expectedK:expected.kActual,status:state,reference:'f64 exhaustive unordered-pair oracle'};
}
export async function runGpuRock(device){
 const {sim,initial,y}=await freshSim(device);const dt=.001;
 try{
  sim.obstN=1;sim._rockDirty=false;sim.rockHeld=-1;
  sim.obst.set([200,100,3,0]); // Deliberately stale host obstacle, far away.
  const opaque=new Float32Array([505.5,y,3,0]);device.queue.writeBuffer(sim.obstBuf,0,opaque);
  const before=await sim.readMaterialSnapshot();accept(sim.preflightMaterialBatch(1,dt));sim.step(dt,false,false);
  const blocked=await sim.readMaterialSnapshot(),blockedCheck=compareEvolution(before,blocked,sim,dt,fixedGeometry(sim,opaque));
  check(blocked.concentrations.every((c,i)=>c===before.concentrations[i]),'GPU-only opaque rock leaked exchange');
  check(sim.obst[0]===200&&sim._rockDirty===false,'Host obstacle unexpectedly refreshed');
  const blockedRock=new Float32Array(await readBuffer(device,sim.obstBuf,16));
  const moved=new Float32Array([800,100,3,0]);device.queue.writeBuffer(sim.obstBuf,0,moved);
  const unblockedBefore=await sim.readMaterialSnapshot();accept(sim.preflightMaterialBatch(1,dt));sim.step(dt,false,false);
  const unblocked=await sim.readMaterialSnapshot(),unblockedCheck=compareEvolution(unblockedBefore,unblocked,sim,dt,fixedGeometry(sim,moved));
  check(maxError(unblocked.concentrations,unblockedBefore.concentrations).error>1e-6,'Moved GPU-only rock did not reopen diffusion');
  check(sim.obst[0]===200&&sim._rockDirty===false,'Moving GPU rock changed stale host obstacle');
  return {name:'true-simgpu-authoritative-rock',pass:true,capacity:sim.CAP,particles:2,dt,
   fixture:'PV-only pair above floor; IDs/alive from spawn, c from M1 injection; GPU rock buffer authoritative',
   staleHostRock:Array.from(sim.obst.subarray(0,4)),blockedGpuRock:Array.from(blockedRock),movedGpuRock:Array.from(moved),
   blocked:blockedCheck,unblocked:unblockedCheck,initialEpoch:initial.epoch,
   vectors:{before:await archive('rock-before',before.material),blocked:await archive('rock-blocked',blocked.material),unblocked:await archive('rock-unblocked',unblocked.material)},
   mechanicalRollbackClaim:false};
 }finally{sim.destroyPassiveInk();}
}
function rawClique(device,capacity){
 const pv=new Float32Array(capacity*4),alive=new Uint32Array(capacity),material=new Uint32Array(capacity*4),c=new Float32Array(material.buffer);
 for(let i=0;i<capacity;i++){pv[i*4]=500;pv[i*4+1]=400;alive[i]=1;material[i*4]=i+1;c[i*4+2]=i<capacity/2?1:0;}
 const buffers=[];const make=data=>{const b=device.createBuffer({size:data.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC});
  device.queue.writeBuffer(b,0,data);buffers.push(b);return b;};
 return {source:{pv:make(pv),alive:make(alive),material:make(material)},initial:Float32Array.from({length:capacity},(_,i)=>c[i*4+2]),material,buffers};
}
/** Harness-only storage-u32 read: product indirect usage/pipeline/ledger are unchanged. */
async function readIndirect(device,buffer){
 const bytes=64*12,storage=device.createBuffer({size:bytes,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),stage=device.createBuffer({size:bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
 const module=device.createShaderModule({code:`@group(0) @binding(0) var<storage,read> source:array<u32>;
  @group(0) @binding(1) var<storage,read_write> readout:array<u32>;
  @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) i:vec3u){if(i.x<192u){readout[i.x]=source[i.x];}}`});
 const pipe=device.createComputePipeline({layout:'auto',compute:{module,entryPoint:'main'}});
 const group=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer}},{binding:1,resource:{buffer:storage}}]});
 try{const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass({label:'harness.indirect-read-u32'});
  pass.setPipeline(pipe);pass.setBindGroup(0,group);pass.dispatchWorkgroups(3);pass.end();encoder.copyBufferToBuffer(storage,0,stage,0,bytes);device.queue.submit([encoder.finish()]);
  await stage.mapAsync(GPUMapMode.READ);return new Uint32Array(stage.getMappedRange()).slice();
 }finally{try{stage.unmap();}catch{}stage.destroy();storage.destroy();}
}
export async function runGpuClique(device,{capacity=CAPACITY,high=false,pair=false}={}){
 const raw=rawClique(device,capacity);let owner;const dt=pair ? .89/coefficient(20).beta32 : 1/120;
 const D=pair?20:high?63.2*.9*NOMINAL.rationalNominal/(dt*(capacity-1)):1.6*.9*NOMINAL.rationalNominal/(dt*(capacity-1));
 const name=pair?'pair-oscillating-f089':high?'dense12000-k64':'dense12000-k2';
 try{
  owner=await InkDiffusionGpu2D.create(device,{capacity,D,epoch:31,configurationRevision:1,source:raw.source});
  const encoder=device.createCommandEncoder(),encoded=[];const begin=encoder.beginComputePass.bind(encoder);
  encoder.beginComputePass=descriptor=>{const pass=begin(descriptor),dispatch=pass.dispatchWorkgroupsIndirect.bind(pass);
   pass.dispatchWorkgroupsIndirect=(buffer,offset)=>{encoded.push({label:descriptor?.label,offset,productBuffer:buffer===owner.indirect});return dispatch(buffer,offset);};return pass;};
  owner.encode(encoder,raw.source,dt,[],1);device.queue.submit([encoder.finish()]);await owner.validateSubmission();
  const status=owner.state,diagnostic=await owner.readDiagnostics(),data=await readBuffer(device,raw.source.material,capacity*16);
  const words=new Uint32Array(data),floats=new Float32Array(data),actual=Float32Array.from({length:capacity},(_,i)=>floats[i*4+2]);
  const expected=cliqueExpected(raw.initial,status.effectiveCoefficient,status.effectiveDt),error=maxError(actual,expected.c);
  const tolerance=expected.kActual===1?LIMITS.oneCycle:LIMITS.manySteps;
  check(error.error<=tolerance,name+' independent Euler-clique error '+error.error+' / '+tolerance);
  check(status.kActual===expected.kActual&&status.kActual<=status.kCap&&status.kCap<=64,'Invalid actual/majorant cycles');
  check(status.kActual===(pair?1:high?64:2),name+' did not exercise requested actual cycle count');
  if(high)check(status.kCap===64,'High-cycle gate did not admit exactly Kcap64');
  check(diagnostic[0]===0&&diagnostic[7]===capacity,'Clique census/fault diagnostic failed');
  for(let i=0;i<capacity;i++)check(words[i*4]===i+1&&words[i*4+1]===0&&words[i*4+3]===0,'Clique modified identity fields');
  const before=measures(raw.initial),after=measures(actual);
  check(after.min>=0&&after.max<=1,'Clique canonical concentration bounds');
  check(Math.abs(after.Q-before.Q)<=LIMITS.conservation*Math.max(1,before.Q),'Clique Q drift');
  check(after.variance-before.variance<=LIMITS.variance*Math.max(1,before.variance),'Clique variance rose');
  if(pair)check(actual[0]<actual[1]&&after.variance<before.variance,'f089 pair did not reverse contrast while reducing variance');
  const indirect=await readIndirect(device,owner.indirect);
  for(let i=0;i<64;i++)check(indirect[i*3]===(i<status.kActual?Math.ceil(capacity/64):0)&&indirect[i*3+1]===1&&indirect[i*3+2]===1,'Indirect buffer differs from active-cycle census');
  check(encoded.length===status.kCap&&encoded.every((entry,i)=>entry.productBuffer&&entry.offset===i*12),'Encoded updates do not use product indirect dispatch');
  return {name,pass:true,scope:'real isolated operator; canonical raw carriers initialized only before owner encode, no physical simulation',
   capacity,liveCount:capacity,requestedD:D,requestedDt:dt,status,diagnostic:Array.from(diagnostic),reference:'frozen f64 closed Euler clique',error,tolerance,toleranceBasis:expected.kActual===1?'one-cycle':'multiple-cycles',before,after,
   indirect:{words:Array.from(indirect),encoded,active:status.kActual,zeroDispatches:status.kCap-status.kActual},
   harnessResources:{sourceBytes:capacity*36,materialReadStagingBytes:capacity*16,indirectReadStorageBytes:768,indirectReadStagingBytes:768,
    auxiliaryPipelines:1,separateFromProductLedger:true},productResidentBytes:owner.residentBytes,
   vectors:{actual:await archive(name+'-actual',actual),indirect:await archive(name+'-indirect',indirect)}};
 }finally{owner?.destroy();for(const buffer of raw.buffers)buffer.destroy();}
}
async function rejection(operation){const result=await outcome(operation);check(!result.ok,'Terminal owner delivered success');return result;}
export async function runSimFault(device,{material=false}={}){
 const {sim,physical}=await freshSim(device);const dt=.001,name=material?'true-simgpu-c-nonfinite':'true-simgpu-pv-nonfinite';
 let release,restore;try{
  accept(sim.preflightMaterialBatch(1,dt));sim.step(dt,false,false);const good=await sim.readMaterialSnapshot();
  const diffusion=sim.ink.diffusion;check(diffusion,'Real M3 owner absent');
  const map=diffusion.staging.mapAsync.bind(diffusion.staging);let mark;const held=new Promise(resolve=>{release=resolve;}),entered=new Promise(resolve=>{mark=resolve;});
  diffusion.staging.mapAsync=async(...args)=>{await map(...args);mark();await held;};restore=()=>{diffusion.staging.mapAsync=map;};
  // Deliberate diagnostic-only concurrent stale read; bypasses the public M1 lease solely to test identity rejection.
  const oldRead=diffusion.readDiagnostics();await Promise.race([entered,oldRead.then(()=>{throw Error('Old positive did not reach a held real map');})]);
  const preflight=sim.preflightMaterialBatch(1,dt);accept(preflight);
  if(material)device.queue.writeBuffer(sim.ink.current,8,new Float32Array([NaN]));
  else device.queue.writeBuffer(sim.pvBuf,0,new Float32Array([NaN]));
  // Source corruption happens after admission; this is a terminal post-submit fault, never a rollback test.
  sim.step(dt,false,false);await device.queue.onSubmittedWorkDone();
  const currentRaw=new Uint32Array(await readBuffer(device,diffusion.diagnostics,64));check(currentRaw[0]!==0,'Real shader did not report source fault');
  release();const oldValues=await oldRead;restore();restore=undefined;
  check(oldValues[0]===0&&oldValues[2]===good.revision,'Held older good diagnostic was not an actual prior copy');
  check(sim.inkDiffusionState.validatedRevision!==sim.inkDiffusionState.submittedRevision,'Old good read certified the corrupted newer step');
  const terminal=await sim.refreshInkDiffusionDiagnostics();check(terminal.state==='faulted','Real SimGPU fault was not latched');
  const refusals={snapshot:await rejection(()=>sim.readMaterialSnapshot()),flush:await sim.flushMaterialCommands(),
   configure:await sim.configureInkDiffusion(0,context0),renderBorrow:await outcome(()=>sim.withInkRenderSource(()=>({delivered:true})))};
  check(refusals.flush.ok===false&&refusals.flush.reason==='faulted','Flush did not propagate terminal fault');
  check(refusals.configure.ok===false&&refusals.configure.reason==='faulted','Configuration erased fault');check(!refusals.renderBorrow.ok,'Render source delivered terminal attributes');
  sim.pollFrameTelemetry();await sim.pollPromise;check(sim.inkDiffusionState.state==='faulted','An old/telemetry poll cleared terminal status');
  // Reset is the recovery boundary; it creates fresh physical carriers/IDs and a new epoch through product APIs.
  await sim.resetPassiveInkWater(1);const fresh=await sim.readMaterialSnapshot();check(fresh.epoch!==good.epoch,'Reset did not create a new material epoch');
  check(sim.inkDiffusionState.state==='ready'&&fresh.concentrations.every(c=>c===0),'Reset did not clear the terminal epoch safely');
  accept(sim.preflightMaterialBatch(1,dt));sim.step(dt,false,false);const healthy=await sim.readMaterialSnapshot();
  check(sim.inkDiffusionState.state==='validated'&&healthy.epoch===fresh.epoch,'New epoch did not validate a genuine diffusion step');
  return {name,pass:true,capacity:sim.CAP,particles:2,preflight,expectedFault:'nonfinite source after host admission',
   oldGood:{realMapHeld:true,revision:oldValues[2],diagnostic:Array.from(oldValues)},currentFaultRaw:Array.from(currentRaw),terminal,refusals,
   reset:{oldEpoch:good.epoch,newEpoch:fresh.epoch,validatedEpoch:healthy.epoch,status:sim.inkDiffusionState},
   originalPhysicalFixture:Array.from(physical),noCanonicalExpectedResultInjected:true,mechanicalRollbackClaim:false};
 }finally{release?.();restore?.();sim.destroyPassiveInk();}
}
export async function runDeviceLoss(fixture){
 const {device,context}=fixture,{sim}=await freshSim(device);let release;const create=device.createBuffer.bind(device);
 try{
  sim.step(.001,false,false);await sim.readMaterialSnapshot();
  let mark,selected=false;const held=new Promise(resolve=>{release=resolve;}),entered=new Promise(resolve=>{mark=resolve;});
  device.createBuffer=descriptor=>{const buffer=create(descriptor);
   if(!selected&&(descriptor.usage&GPUBufferUsage.MAP_READ)&&descriptor.size>=CAPACITY*32){selected=true;const map=buffer.mapAsync.bind(buffer);
    buffer.mapAsync=async(...args)=>{await map(...args);mark();await held;};}return buffer;};
  const reading=sim.readMaterialSnapshot().then(snapshot=>({ok:true,epoch:snapshot.epoch,revision:snapshot.revision,liveCount:snapshot.liveCount}),outcomeError);
  await Promise.race([entered,reading.then(()=>{throw Error('Snapshot did not reach a completed held real GPU map');})]);
  context.expectedLoss=true;device.destroy();const lost=await device.lost;
  check(lost.reason==='destroyed','Intentional device loss was not observed before releasing the mapped snapshot');
  await frames(3);release();const oldRead=await reading;device.createBuffer=create;
  if(oldRead.ok){const error=new Error('Old M1 snapshot delivered success after known real device loss: '+JSON.stringify(oldRead));
   error.gateEvidence={actualMapCompletedBeforeDestroy:true,lossObservedBeforeMapRelease:true,retainedFrames:3,loss:{reason:lost.reason,message:lost.message},oldRead,state:sim.inkDiffusionState};throw error;}
  const diagnostic=await outcome(()=>sim.refreshInkDiffusionDiagnostics());
  const state=sim.inkDiffusionState;
  check(state.state==='faulted'||!diagnostic.ok,'Destroyed device accepted a diagnostic success');
  const afterRead=await rejection(()=>sim.readMaterialSnapshot()),configuration=await sim.configureInkDiffusion(0,context0);
  check(!configuration.ok,'Destroyed device accepted reconfiguration');
  return {name:'real-device-loss-after-completed-map',pass:true,loss:{reason:lost.reason,message:lost.message},
   actualMapCompletedBeforeDestroy:true,lossObservedBeforeMapRelease:true,retainedFrames:3,oldRead,diagnostic,state,afterRead,configuration,
   mechanicalRollbackClaim:false,hardwareOOMClaim:false,expectedDeviceLoss:true};
 }finally{release?.();device.createBuffer=create;sim.destroyPassiveInk();}
}
export async function runGpuFollowup({dense64=false}={}){
 const cases=[],failures=[];let reference;
 const gates=[['rock',fixture=>runGpuRock(fixture.device)],['dense-k2',fixture=>runGpuClique(fixture.device)],
  ['pair-f089',fixture=>runGpuClique(fixture.device,{capacity:2,pair:true})],
  ...(dense64?[['dense-k64',fixture=>runGpuClique(fixture.device,{high:true})]]:[]),
  ['fault-pv',fixture=>runSimFault(fixture.device)],['fault-c',fixture=>runSimFault(fixture.device,{material:true})],
  ['device-loss',fixture=>runDeviceLoss(fixture)]];
 for(const [name,run] of gates){let fixture;
  try{console.log('M3 GPU follow-up '+name);fixture=await freshDevice(name,reference);reference??=fixture.info;
   const result=await run(fixture);cases.push({gate:name,...result,deviceEvents:fixture.events});}
  catch(error){const failure={gate:name,name,pass:false,failure:error.stack||String(error),evidence:error.gateEvidence,deviceEvents:fixture?.events??[]};cases.push(failure);failures.push(failure);}
  finally{await fixture?.dispose();}
 }
 const passed=name=>cases.some(c=>c.gate===name&&c.pass);
 return {ok:failures.length===0,adapter:reference,cases,failures,dense64,
  coverage:{trueSimGpuAuthoritativeRock:passed('rock'),fullCapacityCliqueActualK2:passed('dense-k2'),pairOscillating:passed('pair-f089'),
   fullCapacityCliqueActualK64:dense64&&passed('dense-k64'),trueSimGpuTerminalSourceFault:passed('fault-pv')&&passed('fault-c'),realDeviceLossAfterRealMap:passed('device-loss')},
  scope:'New follow-up gates only; coverage labels require corresponding passing cases; no prior600 rerun',
  mechanicalRollbackClaim:false,hardwareOOMClaim:false,performanceQualification:false};
}
