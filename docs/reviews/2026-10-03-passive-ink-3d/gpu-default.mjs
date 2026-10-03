// Controlled neighbour-order diagnostic only; native OFF/OFF divergence is
// retained as an observation and never called a material regression.
import {Sim3D} from '/src/sim3d.ts';
import {copyObservedU32} from './gpu-readcopy.mjs';
const check=(v,m)=>{if(!v)throw Error(m);};
const PROFILE={schema:1,speciesId:1,reference:'artistic-dilute',absorptionPerUnitAtReference:[.04,.02,.01],diffusionPerSecond:0};
function randomSeed(seed){let state=seed>>>0;return()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};}
async function mapped(b){try{await b.mapAsync(GPUMapMode.READ);return b.getMappedRange().slice(0);}finally{try{b.unmap();}catch{}b.destroy();}}
async function readPhysical(sim){const C=sim.CAP,size=36*C,b=sim.device.createBuffer({label:'m4-oracle-default-physical',size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}),e=sim.device.createCommandEncoder();
  e.copyBufferToBuffer(sim.pvBuf,0,b,0,16*C);e.copyBufferToBuffer(sim.velBuf,0,b,16*C,16*C);e.copyBufferToBuffer(sim.aliveBuf,0,b,32*C,4*C);sim.device.queue.submit([e.finish()]);return mapped(b);}
function equal(a,b){return a.byteLength===b.byteLength&&new Uint32Array(a).every((v,i)=>v===new Uint32Array(b)[i]);}
export async function physicalRun(device,enabled,replay,kernelOverrides){const random=Math.random,seed=0x3d00cafe;let sim;
  try{Math.random=randomSeed(seed);sim=await Sim3D.create(device,{capacity:12000,aniso:true});sim.maxN=600;await sim.fitBoxForParticleCount(600);sim.spawn(1);}
  finally{Math.random=random;}
  // Diagnostic-only replacement of the three real operator pipelines. Existing
  // layouts/bind groups and all physical data remain owned by the real Sim.
  if(kernelOverrides)for(const [property,code]of Object.entries(kernelOverrides)){check(['kCompactB','kCompactVelB','kRenderPack'].includes(property),'Unexpected diagnostic kernel replacement');device.pushErrorScope('validation');let error;try{const module=device.createShaderModule({label:'m4-oracle-guard-complement-'+property,code}),info=await module.getCompilationInfo();check(!info.messages.some(m=>m.type==='error'),'Guard complement shader failed');sim[property].pipe=await device.createComputePipelineAsync({label:'m4-oracle-guard-complement-'+property,layout:device.createPipelineLayout({bindGroupLayouts:[sim[property].layout]}),compute:{module,entryPoint:'main'}});}finally{error=await device.popErrorScope();}check(!error,'Guard complement pipeline validation: '+error?.message);}
  const proof={enabled,seed,steps:20,actualInitialN:sim.N,defaultOwnerAbsent:!sim.ink,initial:await readPhysical(sim),states:[],orders:[],sourceStates:[],nativeOrders:[],costs:[],storageReadBridgeBytes:[],controlledNeighborOrder:!!replay};
  if(enabled){const result=await sim.enablePassiveInk(PROFILE);check(result.ok,'c0 activation refused');}
  const replayBuffer=replay?device.createBuffer({label:'m4-oracle-replayed-observed-order',size:sim.CAP*4+sim._gstart.size,usage:GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST}):undefined;
  try{for(let step=1;step<=20;step++){let sourceStage,effectiveStage;const bridges=[];let bridgeBytes=0;const pass=sim._pass,create=device.createBuffer,write=device.queue.writeBuffer,cost={nativeBuffers:0,nativeBufferBytes:0,writes:0};
      if(replay){check(replay.orders[step-1].byteLength===replayBuffer.size,'Replayed actual cell topology/length differs');device.queue.writeBuffer(replayBuffer,0,replay.orders[step-1]);}
      device.createBuffer=function(desc){if(!String(desc.label||'').startsWith('m4-oracle-')){cost.nativeBuffers++;cost.nativeBufferBytes+=desc.size;}return create.call(device,desc);};
      device.queue.writeBuffer=function(...args){cost.writes++;return write.apply(device.queue,args);};
      sim._pass=function(e,name,...args){if(name==='gridReorderA'){const C=sim.CAP,orderBytes=C*4+sim._gstart.size;
        sourceStage=create.call(device,{label:'m4-oracle-default-before-A',size:36*C+orderBytes,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
        e.copyBufferToBuffer(sim.pvBuf,0,sourceStage,0,16*C);e.copyBufferToBuffer(sim.velBuf,0,sourceStage,16*C,16*C);e.copyBufferToBuffer(sim.aliveBuf,0,sourceStage,32*C,4*C);
        e.copyBufferToBuffer(sim.sidxBuf,0,sourceStage,36*C,C*4);bridgeBytes+=copyObservedU32(device,e,sim._gstart,sourceStage,40*C,sim._gstart.size,bridges);
        if(replay){e.copyBufferToBuffer(replayBuffer,0,sim.sidxBuf,0,C*4);e.copyBufferToBuffer(replayBuffer,C*4,sim._gstart,0,sim._gstart.size);}
        effectiveStage=create.call(device,{label:'m4-oracle-default-effective-order',size:orderBytes,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});e.copyBufferToBuffer(sim.sidxBuf,0,effectiveStage,0,C*4);bridgeBytes+=copyObservedU32(device,e,sim._gstart,effectiveStage,C*4,sim._gstart.size,bridges);
      }return pass.call(this,e,name,...args);};
      try{sim.step(1/120,false,true);}finally{sim._pass=pass;device.createBuffer=create;device.queue.writeBuffer=write;}
      check(sourceStage&&effectiveStage,'Actual before-A source/order not observed');const source=await mapped(sourceStage),physical=source.slice(0,36*sim.CAP),effective=await mapped(effectiveStage);
      for(const b of bridges)b.destroy();proof.storageReadBridgeBytes.push(bridgeBytes);proof.sourceStates.push(physical);proof.nativeOrders.push(source.slice(36*sim.CAP));proof.orders.push(effective);proof.states.push(await readPhysical(sim));proof.costs.push(cost);
      if(replay){check(equal(physical,replay.sourceStates[step-1]),'Controlled replay source differs from actual recorded source before A');check(equal(effective,replay.orders[step-1]),'Real before-A copy did not replay observed cell order');}
      if(!enabled)check(!sim.ink&&!sim.materialEnabled&&sim.materialState.residentBytes===0&&cost.nativeBuffers===0,'Default path acquired matter owner/buffer cost');
    }
    if(enabled){const snapshot=await sim.getMaterialSnapshot();check(snapshot.QLive===0&&snapshot.concentrations.every(c=>Object.is(c,0)),'c0 D0 replay acquired concentration');proof.material={Q:snapshot.QLive,actualLiveCount:snapshot.liveCount,residentBytes:sim.materialState.residentBytes};}
    return proof;
  }finally{replayBuffer?.destroy();sim.disposePassiveInk();}}
async function signature(a){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a)),v=>v.toString(16).padStart(2,'0')).join('');}
export async function defaultAndZeroReplay(device){const off1=await physicalRun(device,false),offNative2=await physicalRun(device,false),offReplay=await physicalRun(device,false,off1),onReplay=await physicalRun(device,true,off1);
  check(equal(off1.initial,offNative2.initial)&&equal(off1.initial,offReplay.initial)&&equal(off1.initial,onReplay.initial),'Seed fixture did not reproduce initial physical source exactly');const comparisons=[];
  for(let i=0;i<20;i++){check(equal(off1.states[i],offReplay.states[i])&&equal(off1.states[i],onReplay.states[i]),'Controlled OFF/OFF or OFF/c0 changed physics under actual recorded neighbour order');
    check(JSON.stringify(off1.costs[i])===JSON.stringify(offNative2.costs[i])&&JSON.stringify(off1.costs[i])===JSON.stringify(offReplay.costs[i]),'Default OFF repeat acquired extra native GPU activity');
    comparisons.push({step:i+1,nativeOrderEqual:equal(off1.orders[i],offNative2.orders[i]),nativePhysicalEqual:equal(off1.states[i],offNative2.states[i]),nativeSecondOrderSha256:await signature(offNative2.orders[i]),nativeSecondStateSha256:await signature(offNative2.states[i]),
      replayOrderEqual:true,replaySourceBitExact:true,controlledPvVelAliveBitExact:true,recordedOrderSha256:await signature(off1.orders[i]),recordedStateSha256:await signature(off1.states[i]),offActivity:off1.costs[i],c0Activity:onReplay.costs[i]});}
  return{ok:true,scope:'seeded spawn and explicit real OFF1 sidx/gstart replay before A, with exact source verification; no free trajectory parity',seed:off1.seed,steps:20,actualInitialN:off1.actualInitialN,defaultOwnerAbsent:off1.defaultOwnerAbsent&&offNative2.defaultOwnerAbsent&&offReplay.defaultOwnerAbsent,defaultResidentBytes:0,material:onReplay.material,
    replayInstrumentation:{onlyObservedSidxAndGstart:true,sourceMaterialWrites:0,sourcePVVelocityWrites:0,orderUploadBytesPerStep:off1.orders[0].byteLength,diagnosticStorageBridgeBytesPerStep:off1.storageReadBridgeBytes[0],copiesBeforePhysicalA:true,excludedFromNativeActivityCounts:true},
    nativeOffOffDivergenceObserved:comparisons.some(c=>!c.nativeOrderEqual||!c.nativePhysicalEqual),initialSha256:await signature(off1.initial),comparisons};}
