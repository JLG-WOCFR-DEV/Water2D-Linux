import {afterEach,describe,expect,it,vi} from 'vitest';
import {ellipsoidProgram} from '../src/shaders/3d/ssfrPass';
import {InkNativeFrontGpu3D,inkNativeFrontResourcePlan3D,restoreInkNativeFrontSource3D,type InkNativeFrontRendererTargets3D} from '../src/inkNativeFrontGpu3d';
import type {InkProxyFrameInputs3D,InkProxyPublication3D} from '../src/inkProxyProducer3d';
import {materialFixture3D,deferred} from './passiveInk3dHelpers';
afterEach(()=>vi.unstubAllGlobals());
const budget=()=>({materialResidentBytes:668352,materialSimultaneousBytes:668352,otherResidentBytes:0,otherSimultaneousBytes:0});
function fixture(){
  const f=materialFixture3D(),loss=deferred(),textures:any[]=[];
  vi.stubGlobal('GPUTextureUsage',{RENDER_ATTACHMENT:1,TEXTURE_BINDING:2,COPY_SRC:4});
  Object.assign(f.device.limits,{maxColorAttachments:8,maxColorAttachmentBytesPerSample:32,maxInterStageShaderVariables:16,maxTextureDimension2D:8192});
  f.device.lost=loss.promise;
  f.device.createShaderModule=vi.fn(()=>({}));f.device.createComputePipeline=vi.fn(()=>({getBindGroupLayout:()=>({})}));
  f.device.createRenderPipeline=vi.fn(()=>({getBindGroupLayout:()=>({})}));f.device.createPipelineLayout=vi.fn(()=>({}));
  f.device.createTexture=vi.fn(({size,format,usage,label}:any)=>{const t={width:size[0],height:size[1],format,usage,label,sampleCount:1,createView:vi.fn(()=>({})),destroy:vi.fn()};textures.push(t);return t;});
  return {...f,loss,textures};
}
async function prepared(){
  const f=fixture(),lease=await f.gate.acquire('native'),plan=inkNativeFrontResourcePlan3D(8,32,16),owner=await InkNativeFrontGpu3D.create(f.device,f.gate,lease,plan,budget);
  let current=true;
  const buffer=(n:number)=>f.buffer(n) as unknown as GPUBuffer;
  const identity={ownerGeneration:1,materialEpoch:7,submittedMaterialRevision:0,physicalRevision:3,geometryRevision:4,renderProducerRevision:2,capacity:8,sourceGeneration:0};
  const inputs={capacity:8,kind:'ssfr',gate:f.gate,lease,source:{lease,identity,profile:{diffusionPerSecond:0},proxies:{ready:true},materialStateGPU:buffer(64),isCurrent:()=>current},
    isCurrent:()=>current,canPrepare:()=>true,r:buffer(128),sph:buffer(64),env:buffer(128),parts:buffer(128),gdata:buffer(256),renderIndices:buffer(32),waveState:buffer(16),
    boundRanges:[],draw:{kind:0,args:[6,8,0,0],offset:0,stride:1}} as unknown as InkProxyFrameInputs3D;
  const legacy={getBindGroupLayout:()=>({})} as unknown as GPURenderPipeline,bg={} as GPUBindGroup;
  await owner.prepare(inputs,legacy,bg);
  const packet={...inputs,identity:{source:identity,renderer:{},allocationRevision:1,serial:1,kind:'ssfr',guideOwner:0,guideRevision:0,fw:32,fh:16,bw:32,bh:16},
    uniforms:{sph:Array(16).fill(0),env:Array(32).fill(0),r:Array(32).fill(0)},frontPipeline:legacy,backPipeline:legacy,isCurrent:()=>current} as unknown as InkProxyPublication3D;
  const targets={width:32,height:16,legacyPipeline:legacy,bg,target0:f.device.createTexture({size:[32,16],format:'rgba16float',usage:4}),target0View:{},
    depth:f.device.createTexture({size:[32,16],format:'depth24plus',usage:1}),depthView:{},isCurrent:()=>current} as unknown as InkNativeFrontRendererTargets3D;
  const request=owner.frameRequest([{pixel:[3,5]},{pixel:[-1,6]}]),publication=request.begin(packet,targets);request.submitted(publication);
  // Only diagnostic metadata is simulated. No shader, raster or geometry is evaluated.
  const header=(owner as any).header,words=new Uint32Array(header.data);words[8]=512;words[9]=7;
  f.device.queue.writeBuffer.mockClear();f.device.queue.submit.mockClear();f.device.createBuffer.mockClear();f.device.createBindGroup.mockClear();f.device.createTexture.mockClear();
  return {...f,lease,plan,owner,inputs,legacy,bg,targets,request,publication,header,words,stage:(owner as any).diagnosticStage,sparse:(owner as any).sparseStage,invalidate:()=>current=false};
}
describe('native observed front resource transaction and delivery (software only)',()=>{
  it('restores the entire historical shader and counts every resident allocation',()=>{
    expect(restoreInkNativeFrontSource3D()).toBe(ellipsoidProgram);
    expect(inkNativeFrontResourcePlan3D(12000,640,480).residentBytes).toBe(13519424);
    expect(inkNativeFrontResourcePlan3D(65536,640,480).capacity).toBe(65536);
    expect(()=>inkNativeFrontResourcePlan3D(65537,640,480)).toThrow('invalid');
  });
  it('specializes the fragment capacity without exposing vertex-only parts to the fragment',async()=>{
    const f=await prepared(),descriptor=f.device.createRenderPipeline.mock.calls[0][0];
    expect(descriptor.fragment.constants).toEqual({nativeCapacity:8});expect(descriptor.fragment.targets).toEqual([{format:'rgba16float'},{format:'rgba32uint'}]);
    expect(descriptor.depthStencil).toEqual({format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'});
    f.owner.destroy();f.gate.release(f.lease);
  });
  it('refuses device limits and shared memory before any allocation',async()=>{
    const f=fixture(),lease=await f.gate.acquire('native'),plan=inkNativeFrontResourcePlan3D(8,32,16);
    f.device.limits.maxColorAttachmentBytesPerSample=23;
    await expect(InkNativeFrontGpu3D.create(f.device,f.gate,lease,plan,budget)).rejects.toThrow('budget');
    f.device.limits.maxColorAttachmentBytesPerSample=32;
    await expect(InkNativeFrontGpu3D.create(f.device,f.gate,lease,plan,()=>({...budget(),otherResidentBytes:32*1024*1024,otherSimultaneousBytes:32*1024*1024}))).rejects.toThrow('budget');
    expect(f.device.createTexture).not.toHaveBeenCalled();expect(f.device.createBuffer).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('destroys a partial candidate without destroying the physical source',async()=>{
    const f=fixture(),lease=await f.gate.acquire('native');f.device.createBuffer.mockImplementationOnce(()=>{throw new Error('candidate allocation');});
    await expect(InkNativeFrontGpu3D.create(f.device,f.gate,lease,inkNativeFrontResourcePlan3D(8,32,16),budget)).rejects.toThrow('candidate allocation');
    for(const t of f.textures)expect(t.destroy).toHaveBeenCalledOnce();expect(f.source.pv.destroy).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('checks resized targets and bindings in pure preflight before writes',async()=>{
    const f=await prepared();expect(()=>f.request.preflight(f.inputs,{...f.targets,width:33})).toThrow('stale');
    expect(()=>f.request.preflight(f.inputs,{...f.targets,bg:{} as GPUBindGroup})).toThrow('stale');
    expect(()=>f.request.preflight(f.inputs,f.targets)).not.toThrow();
    expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();expect(f.device.createBindGroup).not.toHaveBeenCalled();expect(f.device.queue.submit).not.toHaveBeenCalled();f.owner.destroy();f.gate.release(f.lease);
  });
  it('retains outside queries in the denominator and reports parity differences explicitly',async()=>{
    const f=await prepared();f.words[10]=2;
    const result=await f.owner.readQueries(f.lease);expect(result.diagnostics.neutrality).toBe('different');
    expect(result.queries).toHaveLength(2);expect(result.queries[1].status).toBe('out-of-viewport');
    expect(result.queries[1].target0HalfWords).toEqual(new Uint32Array(2));f.owner.destroy();f.gate.release(f.lease);
  });
  it('does not read bytes from a frame that was never submitted',async()=>{
    const f=await prepared();f.request.begin(f.publication.packet,f.targets);
    await expect(f.owner.readDiagnostics(f.lease)).rejects.toThrow('stale');
    expect(f.stage.getMappedRange).not.toHaveBeenCalled();expect(f.device.queue.submit).not.toHaveBeenCalled();f.owner.destroy();f.gate.release(f.lease);
  });
  it('keeps diagnostics sticky after a later zero and blocks new frames',async()=>{
    const f=await prepared();f.words[1]=2;expect((await f.owner.readDiagnostics(f.lease)).status).toBe('faulted');f.words[1]=0;
    await expect(f.owner.readQueries(f.lease)).rejects.toThrow('faulted');expect(()=>f.request.preflight(f.inputs,f.targets)).toThrow('faulted');f.owner.destroy();f.gate.release(f.lease);
  });
  it('rejects a stale completed map before mapped access',async()=>{
    const f=await prepared(),hold=deferred();f.stage.mapAsync.mockReturnValue(hold.promise);const read=f.owner.readQueries(f.lease);
    f.invalidate();hold.resolve();await expect(read).rejects.toThrow('stale');expect(f.stage.getMappedRange).not.toHaveBeenCalled();f.owner.destroy();f.gate.release(f.lease);
  });
  it('reserves both maps for the entire query operation and releases only after cleanup',async()=>{
    const f=await prepared(),hold=deferred();f.sparse.mapAsync.mockReturnValue(hold.promise);const read=f.owner.readQueries(f.lease);
    await Promise.resolve();await Promise.resolve();
    await expect(f.owner.readDiagnostics(f.lease)).rejects.toThrow('busy');expect(()=>f.request.preflight(f.inputs,f.targets)).toThrow('busy');
    hold.resolve();await read;expect(f.owner.diagnosticBusy).toBe(false);expect(f.sparse.unmap).toHaveBeenCalled();f.owner.destroy();f.gate.release(f.lease);
  });
  it('retains private resources on closure until held map cleanup and never delivers old success',async()=>{
    const f=await prepared(),hold=deferred();f.stage.mapAsync.mockReturnValue(hold.promise);const read=f.owner.readDiagnostics(f.lease);
    f.owner.destroy();expect(f.stage.destroy).not.toHaveBeenCalled();expect(f.owner.residentBytes).toBe(f.plan.residentBytes);
    hold.resolve();await expect(read).rejects.toThrow('aborted');expect(f.stage.getMappedRange).not.toHaveBeenCalled();expect(f.stage.destroy).toHaveBeenCalledOnce();expect(f.owner.residentBytes).toBe(0);f.gate.release(f.lease);
  });
  it('closes on device loss even when the shared gate remains open',async()=>{
    const f=await prepared(),hold=deferred();f.stage.mapAsync.mockReturnValue(hold.promise);const read=f.owner.readDiagnostics(f.lease);
    f.loss.resolve();await Promise.resolve();hold.resolve();await expect(read).rejects.toThrow('aborted');expect(f.stage.getMappedRange).not.toHaveBeenCalled();expect(f.owner.status).toBe('closed');f.gate.release(f.lease);
  });
});
