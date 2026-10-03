import {afterEach,describe,expect,it,vi} from 'vitest';
import {Sim3D} from '../src/sim3d';
import {Render3D} from '../src/render3d';
import {HeightfieldSurface3D} from '../src/heightfieldSurface3d';
import {InkProxyGpu3D,inkProxyResourcePlan3D} from '../src/inkProxyGpu3d';
import type {InkProxyPublication3D} from '../src/inkProxyProducer3d';
import type {InkRenderSource3D} from '../src/inkRenderSource3d';
import {materialFixture3D,deferred} from './passiveInk3dHelpers';
afterEach(()=>vi.unstubAllGlobals());
const budget=()=>({materialResidentBytes:668352,materialSimultaneousBytes:668352,otherResidentBytes:0,otherSimultaneousBytes:0});
function fixture(capacity=8){
  const f=materialFixture3D(capacity);f.device.features=new Set();const loss=deferred();f.device.lost=loss.promise;
  f.device.createShaderModule=vi.fn(()=>({}));f.device.createComputePipeline=vi.fn(()=>({getBindGroupLayout:()=>({})}));
  vi.stubGlobal('navigator',{gpu:{getPreferredCanvasFormat:()=> 'bgra8unorm'}});
  const sim=Object.assign(Object.create(Sim3D.prototype),{device:f.device,CAP:capacity,N:capacity,aliveN:capacity,ink:f.owner,
    materialGate:f.gate,materialGeneration:0,materialClosed:false,materialActivating:false,materialIncomplete:false,materialSeconds:0,
    inkPhysicalRevision:4,inkGeometryRevision:9,inkRenderProducerRevision:3,inkProducerPhysicalRevision:4,renderProducerCurrent:true,
    _maxPass:99,_gen:0,flex:false,ipbf:false,aniso:true,tap:{on:false,rate:0,acc:0,x:.3},pour:null,
    boxMin:[-220,0,-220],boxMax:[220,300,220],bodies:[],rockN:0,renderSelectionActive:capacity>32000,spawnRenderDirty:false,_bodyDirty:false,_rockDirty:false,
    pvBuf:f.source.pv,aliveBuf:f.source.alive,statsBuf:f.source.counters,obstBuf:f.buffer(64),bOutBuf:f.buffer(64),
    outBuf:f.buffer(16*capacity),smoothBuf:f.buffer(16*capacity),gBuf:f.buffer(32*capacity),renderIndexBuf:f.buffer(4*capacity),renderIndirectBuf:f.buffer(16),indirectBuf:f.buffer(16),
  }) as Sim3D;
  const ren=new Render3D({getContext:()=>({})} as unknown as HTMLCanvasElement,f.device);
  Object.assign(ren,{aniso:true,bw:640,bh:480,fw:320,fh:240,L_cam:{},r3pBuf:f.buffer(128),sphBuf:f.buffer(64),envBuf:f.buffer(128),
    dummyHfBuf:f.buffer(16),icoBuf:f.buffer(16),particleBuf:sim.smoothBuf,gBuf:sim.gBuf,pipeSph:{},pipeBack:{},indirectBuf:sim.indirectBuf});
  if(capacity>32000)Object.assign(ren,{surfaceIndexBuf:sim.renderIndexBuf,surfaceIndirectBuf:sim.renderIndirectBuf,surfaceSelectedCount:capacity,surfaceParticleCount:capacity-1,surfaceInteriorStride:8});
  ren._rebuildSphBg();
  return {...f,sim,ren,loss};
}
async function prepared(withGuide=false){
  const f=fixture(),guide=withGuide?new HeightfieldSurface3D(f.device,{resolution:32}):undefined;
  if(guide){guide.stateBuffer=f.buffer(32*32*8) as unknown as GPUBuffer;f.ren.heightfieldSource=guide.renderSource();f.ren._rebuildSphBg();}
  const lease=await f.gate.acquire('proxy');let source!:InkRenderSource3D;
  const inputs=f.sim.withInkRenderSource(lease,s=>{source=s;return f.ren.withInkProxyInputs(8,f.gate,lease,s,i=>i);});
  const owner=await InkProxyGpu3D.create(f.device,f.gate,lease,8,budget);await owner.prepare(inputs);
  const packet:InkProxyPublication3D={...inputs,identity:Object.freeze({source:source.identity,renderer:f.ren,allocationRevision:1,serial:1,kind:'ssfr',guideOwner:0,guideRevision:0,fw:320,fh:240,bw:640,bh:480}),
    uniforms:Object.freeze({sph:Object.freeze(Array(16).fill(0)),env:Object.freeze(Array(32).fill(0)),r:Object.freeze(Array(32).fill(0))}),frontPipeline:f.ren.pipeSph,backPipeline:f.ren.pipeBack,isCurrent:inputs.isCurrent};
  owner.encode(f.device.createCommandEncoder(),packet);
  // Metadata simulation only: no producer, geometric value or kernel is evaluated.
  new Uint32Array((owner as any).data.data).set([1,0,1,8,8,0,0,0,0,0,0,8,7,0,3,0]);
  f.device.queue.submit.mockClear();f.device.queue.writeBuffer.mockClear();f.device.createBuffer.mockClear();f.device.createBindGroup.mockClear();
  return {...f,guide,lease,source,inputs,owner,packet,stage:(owner as any).diagnosticStage};
}
describe('M5-P source and real binding provenance (software)',()=>{
  it('invalidates source delivery after physics, reset request, disposal or owner replacement without another renderer frame',async()=>{
    const f=fixture(),lease=await f.gate.acquire('source');
    const read=()=>f.sim.withInkRenderSource(lease,s=>s);
    const physical=read();expect(physical.isCurrent(true)).toBe(true);(f.sim as any).inkPhysicalRevision++;expect(physical.isCurrent()).toBe(false);
    const reset=read();f.sim.invalidateMaterialReads();expect(reset.isCurrent()).toBe(false);
    const replaced=read(),other=materialFixture3D().owner;(f.sim as any).ink=other;expect(replaced.isCurrent()).toBe(false);(f.sim as any).ink=f.owner;
    const closed=read();f.sim.disposePassiveInk();expect(closed.isCurrent()).toBe(false);f.gate.release(lease);
  });
  it('tracks actual surface index/indirect references and selected provenance',async()=>{
    const f=fixture(),lease=await f.gate.acquire('source'),source=f.sim.withInkRenderSource(lease,s=>s);
    (f.sim as any).renderIndexBuf=f.buffer(32);expect(source.isCurrent(true)).toBe(false);expect(source.isCurrent()).toBe(true);f.gate.release(lease);
  });
  it('acquires the exact three historical draw branches without copying GPU buffers or submitting',async()=>{
    const f=fixture(36096),lease=await f.gate.acquire('proxy');
    const read=(count:number)=>f.sim.withInkRenderSource(lease,s=>f.ren.withInkProxyInputs(count,f.gate,lease,s,i=>i));
    const surface=read(36096);expect(surface.draw.kind).toBe(2);expect(surface.draw.buffer).toBe(f.sim.renderIndirectBuf);
    f.ren.particleLodStrideOverride=1;const full=read(36096);expect(full.draw.kind).toBe(1);expect(full.draw.buffer).toBe(f.sim.indirectBuf);
    f.ren.particleLodStrideOverride=2;const direct=read(36096);expect(direct.draw.kind).toBe(0);expect(direct.draw.args).toEqual([6,18048,0,0]);
    expect(f.device.queue.submit).not.toHaveBeenCalled();expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('rejects fields that differ from the entries of the actually published bgSph',async()=>{
    const f=fixture(),lease=await f.gate.acquire('proxy');
    f.ren.envBuf=f.buffer(128) as unknown as GPUBuffer;
    expect(()=>f.sim.withInkRenderSource(lease,s=>f.ren.withInkProxyInputs(8,f.gate,lease,s,i=>i))).toThrow('stale');
    expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('keeps an old preparation stale after rebind or draw option changes',async()=>{
    const f=fixture(),lease=await f.gate.acquire('proxy');const read=()=>f.sim.withInkRenderSource(lease,s=>f.ren.withInkProxyInputs(8,f.gate,lease,s,i=>i));
    const options=read();f.ren.setSurfaceSelectionCounts(3,2,8);expect(options.isCurrent()).toBe(false);
    const rebind=read();f.ren._rebuildSphBg();expect(rebind.isCurrent()).toBe(false);f.gate.release(lease);
  });
  it('refuses nested renderer writes before their effects',async()=>{
    const f=fixture(),lease=await f.gate.acquire('proxy');let resized!:Promise<void>;
    f.sim.withInkRenderSource(lease,s=>f.ren.withInkProxyInputs(8,f.gate,lease,s,()=>{
      expect(()=>f.ren.attachParticles(f.buffer(128) as unknown as GPUBuffer)).toThrow('busy');expect(()=>f.ren.setLights(new Float32Array(12),1)).toThrow('busy');
      resized=f.ren.resize(320,240,1);expect(()=>f.ren.frame(8,0,null)).toThrow('busy');
    }));
    await expect(resized).rejects.toThrow('busy');expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('refuses retained sources outside their synchronous borrow before callbacks or writes',async()=>{
    const f=fixture(),lease=await f.gate.acquire('proxy'),source=f.sim.withInkRenderSource(lease,s=>s),preflight=vi.fn(),encode=vi.fn();
    expect(()=>f.ren.withInkProxyInputs(8,f.gate,lease,source,vi.fn())).toThrow('busy');
    expect(()=>f.ren.frame(8,0,new Float32Array(32),99,{gate:f.gate,lease,source,preflight,encode})).toThrow('busy');
    expect(preflight).not.toHaveBeenCalled();expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();expect(f.device.queue.submit).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('refuses packed renderer token exhaustion and invalid depth dimensions before frame state changes',async()=>{
    const f=fixture(),lease=await f.gate.acquire('proxy'),preflight=vi.fn(),encode=vi.fn(),before=(f.ren as any)._maxPass;
    const frame=()=>f.sim.withInkRenderSource(lease,s=>f.ren.frame(8,0,new Float32Array(32),99,{gate:f.gate,lease,source:s,preflight,encode}));
    for(const field of ['proxySerial','proxyAllocationRevision']){const old=(f.ren as any)[field];(f.ren as any)[field]=0xffffffff;expect(frame).toThrow('budget');(f.ren as any)[field]=old;}
    for(const value of [0,1.5,0x100000000,NaN]){f.ren.fw=value;expect(frame).toThrow('invalid');}
    expect((f.ren as any)._maxPass).toBe(before);expect(preflight).not.toHaveBeenCalled();expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();expect(f.device.queue.submit).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('refuses incomplete producer passes before frame state or GPU effects',async()=>{
    const f=fixture(),lease=await f.gate.acquire('proxy'),preflight=vi.fn(),encode=vi.fn(),before=(f.ren as any)._maxPass;
    expect(()=>f.sim.withInkRenderSource(lease,s=>f.ren.frame(8,0,new Float32Array(32),98,{gate:f.gate,lease,source:s,preflight,encode}))).toThrow('unsupported');
    expect(preflight).not.toHaveBeenCalled();expect((f.ren as any)._maxPass).toBe(before);expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('rechecks the explicit gate after preflight before any historical write',async()=>{
    const f=fixture(),lease=await f.gate.acquire('proxy'),before=(f.ren as any)._maxPass;
    expect(()=>f.sim.withInkRenderSource(lease,s=>f.ren.frame(8,0,new Float32Array(32),99,{gate:f.gate,lease,source:s,
      preflight:()=>f.gate.release(lease),encode:vi.fn()}))).toThrow();
    expect((f.ren as any)._maxPass).toBe(before);expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();expect(f.device.queue.submit).not.toHaveBeenCalled();
  });
  it('refuses nonfinite guide data before ENV adaptations or frame writes',async()=>{
    const f=fixture(),lease=await f.gate.acquire('proxy'),guide=new HeightfieldSurface3D(f.device,{resolution:32}),preflight=vi.fn();
    guide.stateBuffer=f.buffer(32*32*8) as unknown as GPUBuffer;guide.waterLevel=NaN;f.ren.heightfieldSource=guide.renderSource();f.ren._rebuildSphBg();
    const env=new Float32Array(32),before=env.slice();
    expect(()=>f.sim.withInkRenderSource(lease,s=>f.ren.frame(8,0,env,99,{gate:f.gate,lease,source:s,preflight,encode:vi.fn()}))).toThrow('invalid');
    expect(env).toEqual(before);expect(preflight).not.toHaveBeenCalled();expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();expect(f.device.queue.submit).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('refuses unknown legacy ENV shadow and nonfinite effective camera before frame writes',async()=>{
    const f=fixture(),lease=await f.gate.acquire('proxy');(f.ren as any).proxyEnvDefault=false;
    const request=(s:InkRenderSource3D)=>({gate:f.gate,lease,source:s,preflight:vi.fn(),encode:vi.fn()});
    expect(()=>f.sim.withInkRenderSource(lease,s=>f.ren.frame(8,0,null,99,request(s)))).toThrow('source-unavailable');
    f.ren.flyEye=[NaN,0,0];expect(()=>f.sim.withInkRenderSource(lease,s=>f.ren.frame(8,0,new Float32Array(32),99,request(s)))).toThrow('invalid');
    expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();f.gate.release(lease);
  });
});
describe('M5-P guide publication (software)',()=>{
  it('tracks level/domain/reset independently of stepCount and blocks reentrant mutation',()=>{
    const f=fixture(),guide=new HeightfieldSurface3D(f.device,{resolution:32});
    Object.assign(guide,{stateBuffer:f.buffer(32*32*8),scratchBuffer:f.buffer(32*32*8)});
    const level=guide.withPublication(p=>p);guide.waterLevel=151;expect(level.isCurrent()).toBe(false);
    const domain=guide.withPublication(p=>p);guide.setDomain(-220,100,-220,220);expect(domain.isCurrent()).toBe(false);
    const reset=guide.withPublication(p=>p);guide.reset();expect(reset.isCurrent()).toBe(false);expect(guide.stepCount).toBe(0);
    f.device.queue.writeBuffer.mockClear();guide.withPublication(()=>{
      expect(()=>guide.waterLevel=140).toThrow('busy');expect(()=>guide.reset()).toThrow('busy');expect(()=>guide.step(.01)).toThrow('busy');expect(()=>guide.destroy()).toThrow('busy');
    });expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();guide.destroy();expect(guide.renderSource().withPublication).toBeDefined();
  });
  it('includes resolution and closure in an outstanding publication',()=>{
    const f=fixture(),guide=new HeightfieldSurface3D(f.device,{resolution:32});guide.stateBuffer=f.buffer(32*32*8) as unknown as GPUBuffer;
    const resolution=guide.withPublication(p=>p);(guide as any).resolution=64;expect(resolution.isCurrent()).toBe(false);
    const closed=guide.withPublication(p=>p);guide.destroy();expect(closed.isCurrent()).toBe(false);
  });
});
describe('M5-P owner scopes, pure preflight and retained maps (software, no kernels evaluated)',()=>{
  it('declares exact resident and exhaustive staging bytes',()=>{
    expect(inkProxyResourcePlan3D(12000).residentBytes).toBe(960576);expect(inkProxyResourcePlan3D(36096).residentBytes).toBe(2888256);
    expect(inkProxyResourcePlan3D(100000).packageBytes).toBe(8000256);
  });
  it('refuses budget before allocation and preserves unrelated resources',async()=>{
    const f=fixture(),lease=await f.gate.acquire('proxy');
    await expect(InkProxyGpu3D.create(f.device,f.gate,lease,8,()=>({...budget(),otherResidentBytes:32*1024*1024,otherSimultaneousBytes:32*1024*1024}))).rejects.toThrow('budget');
    expect(f.device.createBuffer).not.toHaveBeenCalled();expect((f.sim.pvBuf as any).destroy).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('refuses scoped preparation while a source callback is still borrowed',async()=>{
    const f=await prepared();let preparation!:Promise<void>;
    f.sim.withInkRenderSource(f.lease,()=>{preparation=f.owner.prepare(f.inputs);});
    await expect(preparation).rejects.toThrow('busy');expect(f.device.createBindGroup).not.toHaveBeenCalled();expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();f.owner.destroy();f.gate.release(f.lease);
  });
  it('refuses scoped preparation from an independent active guide publication',async()=>{
    const f=await prepared(true);let preparation!:Promise<void>;
    f.guide!.withPublication(()=>{preparation=f.owner.prepare(f.inputs);});
    await expect(preparation).rejects.toThrow('busy');expect(f.device.createBindGroup).not.toHaveBeenCalled();expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();f.owner.destroy();f.gate.release(f.lease);
  });
  it('cleans up only candidate resources when pipeline creation fails',async()=>{
    const f=fixture(),lease=await f.gate.acquire('proxy'),before=f.made.length;
    f.device.createComputePipeline.mockImplementationOnce(()=>{throw new Error('pipeline failure');});
    await expect(InkProxyGpu3D.create(f.device,f.gate,lease,8,budget)).rejects.toThrow();
    expect(f.made.slice(before)).toHaveLength(3);for(const resource of f.made.slice(before))expect(resource.destroy).toHaveBeenCalledOnce();
    expect((f.sim.pvBuf as any).destroy).not.toHaveBeenCalled();expect(f.sim.materialEnabled).toBe(true);f.gate.release(lease);
  });
  it('reuses validated resource groups with current content tokens and performs no work during preflight',async()=>{
    const f=await prepared();f.owner.preflight(f.inputs);
    expect(f.device.createBuffer).not.toHaveBeenCalled();expect(f.device.createBindGroup).not.toHaveBeenCalled();expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();expect(f.device.queue.submit).not.toHaveBeenCalled();
    (f.sim as any).inkPhysicalRevision++;(f.sim as any).inkProducerPhysicalRevision++;
    const next=f.sim.withInkRenderSource(f.lease,s=>f.ren.withInkProxyInputs(8,f.gate,f.lease,s,i=>i));expect(()=>f.owner.preflight(next)).not.toThrow();f.owner.destroy();f.gate.release(f.lease);
  });
  it('does not publish a preparation invalidated during scope validation',async()=>{
    const f=await prepared(),hold=deferred();f.device.popErrorScope.mockReturnValueOnce(hold.promise);
    const pending=f.owner.prepare(f.inputs);f.ren.setSurfaceSelectionCounts(1,1,8);hold.resolve();await expect(pending).rejects.toThrow('stale');
    const current=f.sim.withInkRenderSource(f.lease,s=>f.ren.withInkProxyInputs(8,f.gate,f.lease,s,i=>i));expect(()=>f.owner.preflight(current)).not.toThrow();f.owner.destroy();f.gate.release(f.lease);
  });
  it('reserves full descriptor staging budget before even its diagnostic copy',async()=>{
    const f=await prepared();(f.owner as any).budget=()=>({...budget(),otherSimultaneousBytes:64*1024*1024-f.owner.plan.residentBytes-budget().materialSimultaneousBytes-f.owner.plan.packageBytes+1});
    await expect(f.owner.readDescriptors(f.lease)).rejects.toThrow('budget');expect(f.device.queue.submit).not.toHaveBeenCalled();expect(f.device.createBuffer).not.toHaveBeenCalled();f.owner.destroy();f.gate.release(f.lease);
  });
  it('keeps maps exclusive and invalidates reset delivery before accessing mapped bytes',async()=>{
    const f=await prepared(),hold=deferred();f.stage.mapAsync.mockReturnValue(hold.promise);
    const read=f.owner.readDescriptors(f.lease);await expect(f.owner.readDiagnostics(f.lease)).rejects.toThrow('busy');expect(()=>f.owner.preflight(f.inputs)).toThrow('busy');
    f.sim.invalidateMaterialReads();hold.resolve();await expect(read).rejects.toThrow('stale');expect(f.stage.getMappedRange).not.toHaveBeenCalled();expect(f.owner.simultaneousBytes).toBe(f.owner.plan.residentBytes);f.owner.destroy();f.gate.release(f.lease);
  });
  it('preserves faulted status across an old zero and rejects healthy package delivery',async()=>{
    const f=await prepared(),words=new Uint32Array((f.owner as any).data.data);words[1]=1024;
    expect((await f.owner.readDiagnostics(f.lease)).status).toBe('faulted');words[1]=0;expect((await f.owner.readDiagnostics(f.lease)).status).toBe('faulted');
    await expect(f.owner.readDescriptors(f.lease)).rejects.toThrow('faulted');expect(()=>f.owner.preflight(f.inputs)).toThrow('faulted');f.owner.destroy();f.gate.release(f.lease);
  });
  it('closes immediately on device loss but retains owned resources until held map cleanup',async()=>{
    const f=await prepared(),hold=deferred();f.stage.mapAsync.mockReturnValue(hold.promise);const read=f.owner.readDiagnostics(f.lease);
    f.loss.resolve();await Promise.resolve();expect(f.owner.status).toBe('closed');expect(f.owner.residentBytes).toBe(f.owner.plan.residentBytes);
    expect(f.stage.destroy).not.toHaveBeenCalled();hold.resolve();await expect(read).rejects.toThrow('aborted');expect(f.stage.getMappedRange).not.toHaveBeenCalled();expect(f.owner.residentBytes).toBe(0);f.gate.release(f.lease);
  });
});
