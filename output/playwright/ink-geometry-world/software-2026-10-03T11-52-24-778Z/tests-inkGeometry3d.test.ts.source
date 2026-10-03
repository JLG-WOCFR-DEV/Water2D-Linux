import {afterEach,describe,expect,it,vi} from 'vitest';
import {inkGeometryResourcePlan3D,checkInkGeometryBudget3D,packInkGeometryQueries3D} from '../src/inkGeometry3d';
import {InkGeometryGpu3D} from '../src/inkGeometryGpu3d';
import {InkProxyGpu3D} from '../src/inkProxyGpu3d';
import type {InkProxyFrameInputs3D,InkProxyPublication3D} from '../src/inkProxyProducer3d';
import {materialFixture3D,deferred} from './passiveInk3dHelpers';

afterEach(()=>vi.unstubAllGlobals());
const zeroBudget=()=>({materialResidentBytes:0,materialSimultaneousBytes:0,otherResidentBytes:0,otherSimultaneousBytes:0});
function fixture(){
  const f=materialFixture3D(),loss=deferred();f.device.lost=loss.promise;
  f.device.createShaderModule=vi.fn(()=>({}));f.device.createComputePipeline=vi.fn(()=>({getBindGroupLayout:()=>({})}));
  f.device.createBuffer.mockImplementation(({size,usage,label}:any)=>Object.assign(f.buffer(size),{usage,label}));
  return {...f,loss};
}
async function prepared(queryCapacity=2){
  const f=fixture(),lease=await f.gate.acquire('geometry'),budget=zeroBudget(),plan=inkGeometryResourcePlan3D(8,{queryCapacity});
  const owner=await InkGeometryGpu3D.create(f.device,f.gate,lease,plan,()=>budget);let current=true;
  const b=(n:number)=>Object.assign(f.buffer(n),{usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}) as unknown as GPUBuffer;
  const sourceIdentity={sessionGeneration:0,ownerGeneration:1,materialEpoch:7,submittedMaterialRevision:0,physicalRevision:3,geometryRevision:4,renderProducerRevision:2,capacity:8};
  const inputs={capacity:8,kind:'ssfr',gate:f.gate,lease,source:{lease,identity:sourceIdentity,profile:{diffusionPerSecond:0},proxies:{ready:true},alive:b(32),materialStateGPU:b(64),isCurrent:()=>current},
    isCurrent:()=>current,canPrepare:()=>true,r:b(128),sph:b(64),env:b(128),parts:b(128),gdata:b(256),renderIndices:b(32),waveState:b(16),boundRanges:[],draw:{kind:0,args:[6,8,0,0],offset:0,stride:1}} as unknown as InkProxyFrameInputs3D;
  await owner.prepare(inputs);
  const packet={...inputs,identity:{source:sourceIdentity,renderer:{},allocationRevision:1,serial:1,kind:'ssfr',guideOwner:0,guideRevision:0,fw:32,fh:16,bw:32,bh:16},
    uniforms:{sph:[15,0,0,0,-100,0,-100,0,100,100,100,0,0,0,0,0],env:Array(32).fill(0),r:Array(32).fill(0)},frontPipeline:{},backPipeline:{},isCurrent:()=>current} as unknown as InkProxyPublication3D;
  const descriptor=b(256+80*8),encoder=f.device.createCommandEncoder();owner.encodeBuild(encoder,descriptor,packet);f.device.queue.submit([encoder.finish()]);owner.submitted(encoder);
  const data=(owner as any).data,words=new Uint32Array(data.data),stage=(owner as any).diagnosticStage;
  // Metadata only. The copy mock never evaluates build, intersection or union shaders.
  words.set([1,0,1,8,8,0,0,0,0,0,15,8,7,0,owner.geometryRevision,1]);
  f.device.queue.submit.mockClear();f.device.queue.writeBuffer.mockClear();f.device.createBuffer.mockClear();f.device.createBindGroup.mockClear();
  return {...f,owner,plan,lease,inputs,packet,descriptor,data,words,stage,budget,invalidate:()=>current=false};
}
function encodeBatch(f:Awaited<ReturnType<typeof prepared>>,id=10){
  const encoder=f.device.createCommandEncoder();f.owner.encodeQueries(encoder,[{p0:[-1,2,0],p1:[1,2,0],queryId:id}],f.lease);
  f.device.queue.submit([encoder.finish()]);f.owner.submitted(encoder);
  const out=(f.owner as any).queryOutput,words=new Uint32Array(out.data);words.fill(0);words[0]=1;words[8]=f.owner.geometryRevision;words[14]=(f.owner as any).queryRevision;words[15]=id;
  return {encoder,out,words};
}
describe('G1 plans and query admission (software)',()=>{
  it('accounts full non-power-of-two capacities, doubled buffers and optional zero batch',()=>{
    const small=inkGeometryResourcePlan3D(12000),grown=inkGeometryResourcePlan3D(36096),large=inkGeometryResourcePlan3D(100000);
    expect([small.leafCount,small.nodeCount,small.residentBytes]).toEqual([16384,32767,2009184]);
    expect(grown.residentBytes).toBe(7082592);expect(large.residentBytes).toBe(16389216);expect(small.queryInputBytes).toBe(0);
    const doubled=inkGeometryResourcePlan3D(12000,{queryCapacity:2,budgetScale:2});expect(doubled.componentCapacity).toBe(1024);expect(doubled.queryOutputBytes).toBe(65664);
    expect(doubled.residentBytes).toBe(small.residentBytes+128+65664);expect(Object.isFrozen(small)).toBe(true);
  });
  it('rejects unknown counts, partial budgets and a peak that omits live retired owners',()=>{
    for(const c of [0,1.5,100001,NaN])expect(()=>inkGeometryResourcePlan3D(c)).toThrow('invalid');
    expect(()=>inkGeometryResourcePlan3D(8,{queryCapacity:65})).toThrow('invalid');
    const p=inkGeometryResourcePlan3D(12000);
    expect(()=>checkInkGeometryBudget3D(p,{...zeroBudget(),materialResidentBytes:1})).toThrow('invalid');
    expect(()=>checkInkGeometryBudget3D(p,{...zeroBudget(),otherResidentBytes:32*1024*1024,otherSimultaneousBytes:32*1024*1024})).toThrow('budget');
    expect(()=>checkInkGeometryBudget3D(p,zeroBudget(),64*1024*1024)).toThrow('budget');
  });
  it('packs exact f32 segment inputs and bounded u32 controls without normalizing a direction',()=>{
    const p=inkGeometryResourcePlan3D(8,{queryCapacity:1}),words=packInkGeometryQueries3D(p,[{p0:[1.1,2,3],p1:[4,5,6],lambdaMin:.25,lambdaMax:.75,queryId:99}]);
    expect(Array.from(new Float32Array(words.buffer).slice(0,8))).toEqual([Math.fround(1.1),2,3,.25,4,5,6,.75]);
    expect(Array.from(words.slice(8))).toEqual([1,99,0,0,1048576,131072,512,48]);
    expect(()=>packInkGeometryQueries3D(p,[{p0:[NaN,0,0],p1:[0,0,0]}])).toThrow('invalid');
    expect(()=>packInkGeometryQueries3D(p,[{p0:[0,0,0],p1:[0,0,0],lambdaMin:.8,lambdaMax:.2}])).toThrow('invalid');
    expect(Array.from(packInkGeometryQueries3D(p,[{p0:[0,0,0],p1:[1,0,0],budgets:[1,17,2,3]}]).slice(12))).toEqual([1,17,2,3]);
    for(const budgets of [[0,17,2,3],[1,131073,2,3],[1,17,513,3],[1,17,2,49],[1.5,17,2,3]])expect(()=>packInkGeometryQueries3D(p,[{p0:[0,0,0],p1:[1,0,0],budgets:budgets as [number,number,number,number]}])).toThrow('invalid');
  });
});
describe('G1 owner transactions and delivery (compute is not evaluated)',()=>{
  it('validates limits and forged plan bytes before creating any private buffer',async()=>{
    const f=fixture(),lease=await f.gate.acquire('geometry'),p=inkGeometryResourcePlan3D(8);
    f.device.limits.maxStorageBufferBindingSize=1;await expect(InkGeometryGpu3D.create(f.device,f.gate,lease,p,zeroBudget)).rejects.toThrow('budget');
    f.device.limits.maxStorageBufferBindingSize=128*1024*1024;
    await expect(InkGeometryGpu3D.create(f.device,f.gate,lease,{...p,residentBytes:0},zeroBudget)).rejects.toThrow('invalid');
    expect(f.device.createBuffer).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('cleans a failed candidate and never destroys the canonical source buffers',async()=>{
    const f=fixture(),lease=await f.gate.acquire('geometry');f.device.createComputePipeline.mockImplementationOnce(()=>{throw new Error('candidate pipeline');});
    await expect(InkGeometryGpu3D.create(f.device,f.gate,lease,inkGeometryResourcePlan3D(8),zeroBudget)).rejects.toThrow('candidate pipeline');
    for(const b of f.made.filter(b=>b.label?.startsWith('ink3d.geometry.')))expect(b.destroy).toHaveBeenCalledOnce();expect(f.source.pv.destroy).not.toHaveBeenCalled();f.gate.release(lease);
  });
  it('creates a usable candidate before any packet and reuses private groups across source content revisions',async()=>{
    const f=await prepared(0);expect((f.owner as any).queryInput).toBeUndefined();
    await f.owner.prepare(f.inputs);f.owner.preflight(f.inputs);expect(f.device.createBindGroup).not.toHaveBeenCalled();expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();
    expect(()=>f.owner.validateCandidate(f.lease)).toThrow('busy');f.owner.destroy();f.gate.release(f.lease);
  });
  it('refuses crossed encoders and unsent publications before writes or readback stages',async()=>{
    const f=await prepared(),a=f.device.createCommandEncoder(),b=f.device.createCommandEncoder();f.owner.encodeBuild(a,f.descriptor,f.packet);f.device.queue.writeBuffer.mockClear();f.device.queue.submit.mockClear();
    expect(()=>f.owner.encodeBuild(b,f.descriptor,f.packet)).toThrow('busy');expect(()=>f.owner.encodeQueries(b,[{p0:[0,0,0],p1:[1,0,0]}],f.lease)).toThrow('busy');
    await expect(f.owner.readDiagnostics(f.lease)).rejects.toThrow('stale');expect(f.stage.getMappedRange).not.toHaveBeenCalled();expect(f.device.queue.submit).not.toHaveBeenCalled();expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();
    f.owner.destroy();f.gate.release(f.lease);
  });
  it('rejects a second pending query even in the same encoder and detects older executed batch tokens',async()=>{
    const f=await prepared(),first=encodeBatch(f),encoder=f.device.createCommandEncoder();f.owner.encodeQueries(encoder,[{p0:[0,0,0],p1:[2,0,0],queryId:11}],f.lease);
    expect(()=>f.owner.encodeQueries(encoder,[{p0:[0,0,0],p1:[3,0,0]}],f.lease)).toThrow('busy');
    f.device.queue.submit([encoder.finish()]);f.owner.submitted(encoder);
    await expect(f.owner.readQueries(f.lease)).rejects.toThrow('stale');expect(first.words[15]).toBe(10);f.owner.destroy();f.gate.release(f.lease);
  });
  it('blocks reentrant mutation and asynchronous delivery from a synchronous borrow',async()=>{
    const f=await prepared();f.owner.withGeometry(f.lease,()=>{expect(()=>f.owner.destroy()).toThrow('busy');expect(()=>f.owner.invalidateSource()).toThrow('busy');expect(()=>f.owner.encodeQueries(f.device.createCommandEncoder(),[{p0:[0,0,0],p1:[1,0,0]}],f.lease)).toThrow('busy');});
    expect(()=>f.owner.withGeometry(f.lease,()=>Promise.resolve())).toThrow('invalid');expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();f.owner.destroy();f.gate.release(f.lease);
  });
  it('rejects a stale completed map before mapped-range access',async()=>{
    const f=await prepared(),hold=deferred();f.stage.mapAsync.mockReturnValue(hold.promise);const read=f.owner.readDiagnostics(f.lease);f.invalidate();hold.resolve();
    await expect(read).rejects.toThrow('stale');expect(f.stage.getMappedRange).not.toHaveBeenCalled();f.owner.destroy();f.gate.release(f.lease);
  });
  it('keeps a held diagnostic stage alive until closure cleanup and rejects device loss',async()=>{
    const f=await prepared(),hold=deferred();f.stage.mapAsync.mockReturnValue(hold.promise);const read=f.owner.readDiagnostics(f.lease);f.loss.resolve();await Promise.resolve();
    expect(f.stage.destroy).not.toHaveBeenCalled();hold.resolve();await expect(read).rejects.toThrow('aborted');expect(f.stage.getMappedRange).not.toHaveBeenCalled();expect(f.stage.destroy).toHaveBeenCalledOnce();expect(f.owner.residentBytes).toBe(0);f.gate.release(f.lease);
  });
  it('latches a terminal query result only after matching its executed publication and IDs',async()=>{
    const f=await prepared(),batch=encodeBatch(f);batch.words[0]=5;batch.words[1]=7;
    await expect(f.owner.readQueries(f.lease)).rejects.toThrow('faulted');batch.words[0]=1;
    expect(f.owner.status).toBe('faulted');expect(()=>f.owner.preflight(f.inputs)).toThrow('faulted');f.owner.destroy();f.gate.release(f.lease);
  });
  it('checks the full requested staging budget before a diagnostic submission',async()=>{
    const f=await prepared();encodeBatch(f);f.device.queue.submit.mockClear();f.device.createBuffer.mockClear();f.budget.otherSimultaneousBytes=64*1024*1024;
    await expect(f.owner.readQueries(f.lease)).rejects.toThrow('budget');expect(f.device.queue.submit).not.toHaveBeenCalled();expect(f.device.createBuffer).not.toHaveBeenCalled();f.owner.destroy();f.gate.release(f.lease);
  });
  it('refuses an out-of-profile quota before any query write or dispatch reservation',async()=>{
    const f=await prepared(),encoder=f.device.createCommandEncoder();
    expect(()=>f.owner.encodeQueries(encoder,[{p0:[0,0,0],p1:[1,0,0],budgets:[1048577,131072,512,48]}],f.lease)).toThrow('invalid');
    expect(f.device.queue.writeBuffer).not.toHaveBeenCalled();expect(f.device.queue.submit).not.toHaveBeenCalled();
    encodeBatch(f);await expect(f.owner.readQueries(f.lease)).resolves.toMatchObject({count:1});f.owner.destroy();f.gate.release(f.lease);
  });
  it('stages actual capacity groups, validates before commit, and preserves them on ordinary prepare',async()=>{
    const f=await prepared(0),candidate=await InkProxyGpu3D.create(f.device,f.gate,f.lease,8,zeroBudget),i=f.inputs;
    const commit=candidate.stageCapacityBindings({...i,alive:i.source.alive,materialStateGPU:i.source.materialStateGPU},f.lease);
    commit.validate!();f.device.createBindGroup.mockClear();commit();await candidate.prepare(i);expect(f.device.createBindGroup).not.toHaveBeenCalled();candidate.preflight(i);
    const bad={...i,parts:Object.assign(f.buffer(128),{usage:1}) as unknown as GPUBuffer};expect(()=>candidate.preflight(bad)).toThrow('source-unavailable');
    candidate.destroy();f.owner.destroy();f.gate.release(f.lease);
  });
});
