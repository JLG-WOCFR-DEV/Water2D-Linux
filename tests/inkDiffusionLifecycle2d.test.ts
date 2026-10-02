import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimGPU } from '../src/simGpu';
import { PassiveInkGpu } from '../src/fluidMaterialGpu';
import { InkDiffusionGpu2D } from '../src/inkDiffusionGpu2d';
import { inkDiffusionLayout2D, offInkDiffusionStatus } from '../src/inkDiffusion2d';
import type { InkProfile } from '../src/fluidMaterial';
const profile:InkProfile={schema:1,speciesId:1,reference:'artistic-dilute',absorptionPerUnitAtReference:[.04,.02,.01],diffusionPerSecond:0};
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
function materialOwner(){
 const buffer={size:12000*16} as GPUBuffer;
 const queue={onSubmittedWorkDone:vi.fn().mockResolvedValue(undefined),writeBuffer:vi.fn(),submit:vi.fn()};
 const device={limits:{minUniformBufferOffsetAlignment:256},queue} as unknown as GPUDevice;
 const owner=new PassiveInkGpu(7,profile,device,12000,{pv:buffer,alive:buffer,aliveDst:buffer,counters:buffer});
 Object.assign(owner,{current:buffer});return {owner,device,queue};
}
function candidate(){
 return {residentBytes:326000,faulted:false,validateSubmission:vi.fn().mockResolvedValue(undefined),destroy:vi.fn(),
  state:{...offInkDiffusionStatus(7,1),requestedD:20,state:'ready',residentBytes:326000}} as unknown as InkDiffusionGpu2D;
}

describe('M3 GPU lifecycle and resource admissions with doubles, no WGSL execution',()=>{
 it('checks both obstacle capacities with a clean GPU-owned obstacle state before writes or step effects',()=>{
  for(const [count,bufferSlots,accepted] of [[25,24,false],[24,23,false],[24,24,true]] as const){
   const queue={writeBuffer:vi.fn(),submit:vi.fn()};
   const sim=Object.assign(Object.create(SimGPU.prototype),{
    ink:{profile:{...profile,diffusionPerSecond:.1},configurationRevision:1,canBatch:vi.fn().mockReturnValue(true)},
    inkClosed:false,inkActivating:false,N:3200,device:{queue},bodies:[],obst:new Float32Array(24*4),obstN:count,
    obstBuf:{size:bufferSlots*16},_rockDirty:false,tank:{L:10,R:390,top:30,floor:290},hole:{w:0,x:.5},tap:{on:false,rate:0,acc:.2},
   }) as SimGPU;
   const admission=sim.preflightMaterialBatch(1,.01);expect(admission.ok).toBe(accepted);
   if(!accepted){expect(admission).toEqual({ok:false,reason:'unsupported',detail:'geometry'});expect(()=>sim.step(.01,false,false)).toThrow();}
   expect(queue.writeBuffer).not.toHaveBeenCalled();expect(queue.submit).not.toHaveBeenCalled();
   expect(sim.N).toBe(3200);expect(sim.tap.acc).toBe(.2);
  }
 });
 it('refuses current+retired M2 transition memory before candidate creation or queue work',async()=>{
  const {owner,queue}=materialOwner();const create=vi.spyOn(InkDiffusionGpu2D,'create');
  const revision=owner.revision;
  expect(await owner.configureDiffusion(20,{externalResidentBytes:1,externalTransitionBytes:32*1024*1024})).toEqual({ok:false,reason:'budget'});
  expect(create).not.toHaveBeenCalled();expect(queue.onSubmittedWorkDone).not.toHaveBeenCalled();
  expect(owner.profile.diffusionPerSecond).toBe(0);expect(owner.revision).toBe(revision);expect(owner.residentBytes).toBe(620288);
 });
 it('does not consume queued commands, IDs or revision on a busy configuration',async()=>{
  const {owner,queue}=materialOwner();owner.add({epoch:7,center:[0,0],radius:1,dose01:.5});
  const revision=owner.revision,id=owner.nextId;
  expect(await owner.configureDiffusion(20)).toEqual({ok:false,reason:'busy'});
  expect(owner.commands).toHaveLength(1);expect(owner.revision).toBe(revision);expect(owner.nextId).toBe(id);
  expect(queue.writeBuffer).not.toHaveBeenCalled();expect(queue.submit).not.toHaveBeenCalled();
 });
 it('destroys only the aborted candidate and preserves the old profile/configuration',async()=>{
  const {owner}=materialOwner(),next=candidate(),abort=new AbortController();
  let finish!:(value:InkDiffusionGpu2D)=>void;
  const created=new Promise<InkDiffusionGpu2D>(resolve=>{finish=resolve;});
  let entered!:()=>void;const enteredPromise=new Promise<void>(resolve=>{entered=resolve;});
  vi.spyOn(InkDiffusionGpu2D,'create').mockImplementation(()=>{entered();return created;});
  const configuring=owner.configureDiffusion(20,undefined,abort.signal);await enteredPromise;abort.abort();finish(next);
  expect(await configuring).toEqual({ok:false,reason:'aborted'});expect(next.destroy).toHaveBeenCalledOnce();
  expect(owner.profile.diffusionPerSecond).toBe(0);expect(owner.configurationRevision).toBe(0);expect(owner.revision).toBe(0);
  expect(owner.residentBytes).toBe(620288);
 });
 it('counts the committed owner and frees it on D0 only after queue completion under the lease',async()=>{
  const {owner,queue}=materialOwner(),next=candidate();vi.spyOn(InkDiffusionGpu2D,'create').mockResolvedValue(next);
  expect(await owner.configureDiffusion(20)).toMatchObject({ok:true,revision:1});expect(owner.residentBytes).toBe(946288);
  const id=owner.nextId,epoch=owner.epoch;
  expect(await owner.configureDiffusion(0)).toMatchObject({ok:true,revision:2});
  expect(queue.onSubmittedWorkDone).toHaveBeenCalledTimes(2);expect(next.destroy).toHaveBeenCalledOnce();
  expect(owner.residentBytes).toBe(620288);expect(owner.nextId).toBe(id);expect(owner.epoch).toBe(epoch);
  expect(owner.diffusionState).toMatchObject({state:'off',configurationRevision:2,residentBytes:0});
 });
 it('propagates a durable fault through flush, snapshot, render borrowing and configuration',async()=>{
  const {owner,queue}=materialOwner(),bad=candidate();Object.assign(bad,{faulted:true});Object.assign(owner,{diffusion:bad});
  await expect(owner.flush()).rejects.toMatchObject({reason:'faulted'});
  await expect(owner.snapshot(11,()=>0)).rejects.toMatchObject({reason:'faulted'});
  expect(()=>owner.withRenderSource(()=>undefined)).toThrow();expect(await owner.configureDiffusion(0)).toEqual({ok:false,reason:'faulted'});
  expect(owner.add({epoch:7,center:[0,0],radius:1,dose01:.5})).toEqual({ok:false,reason:'faulted'});
  expect(queue.submit).not.toHaveBeenCalled();expect(queue.writeBuffer).not.toHaveBeenCalled();
 });
 it('does not let an older positive diagnostic erase a persistent fault',async()=>{
  const words=new Uint32Array(16);words.set([0,7,2,1]);
  const owner=Object.assign(Object.create(InkDiffusionGpu2D.prototype),{
   options:{epoch:7,configurationRevision:1},closed:false,
   status:{...offInkDiffusionStatus(7,1),state:'faulted',reason:'invariant',submittedRevision:2},
   reading:Promise.resolve({values:words,epoch:7,configurationRevision:1,revision:2}),readingIdentity:{epoch:7,configurationRevision:1},
  }) as InkDiffusionGpu2D;
  await owner.readDiagnostics();expect(owner.state).toMatchObject({state:'faulted',reason:'invariant',validatedRevision:0});
 });
 it('latches an older negative from the same epoch even after the render/material revision advances',async()=>{
  const words=new Uint32Array(16);words.set([2,7,1,1]);
  const owner=Object.assign(Object.create(InkDiffusionGpu2D.prototype),{
   options:{epoch:7,configurationRevision:1},closed:false,
   status:{...offInkDiffusionStatus(7,1),state:'submitted',submittedRevision:2},
   reading:Promise.resolve({values:words,epoch:7,configurationRevision:1,revision:1}),readingIdentity:{epoch:7,configurationRevision:1},
  }) as InkDiffusionGpu2D;
  await owner.readDiagnostics();expect(owner.state).toMatchObject({state:'faulted',reason:'invariant',submittedRevision:2});
 });
 it('drops a diagnostic from a reset epoch without republishing its fault or positive revision',async()=>{
  const words=new Uint32Array(16);words.set([1,7,1,1]);
  const owner=Object.assign(Object.create(InkDiffusionGpu2D.prototype),{
   options:{epoch:8,configurationRevision:1},closed:false,
   status:{...offInkDiffusionStatus(8,1),state:'submitted',submittedRevision:2},
   reading:Promise.resolve({values:words,epoch:7,configurationRevision:1,revision:1}),readingIdentity:{epoch:7,configurationRevision:1},
  }) as InkDiffusionGpu2D;
  await owner.readDiagnostics();expect(owner.state).toMatchObject({state:'submitted',epoch:8,validatedRevision:0});
 });
 it('cleans all partly allocated buffers and every scope on synchronous allocation failure',async()=>{
  vi.stubGlobal('GPUBufferUsage',{STORAGE:1,COPY_DST:2,COPY_SRC:4,UNIFORM:8,MAP_READ:16,INDIRECT:32});
  const made:{destroy:ReturnType<typeof vi.fn>}[]=[],size=12000*16,buffer={size} as GPUBuffer;
  const device={limits:{maxStorageBuffersPerShaderStage:8,maxBufferSize:1e9,maxStorageBufferBindingSize:1e9,maxComputeWorkgroupsPerDimension:65535},
   pushErrorScope:vi.fn(),popErrorScope:vi.fn().mockResolvedValue(null),createBuffer:()=>{
    if(made.length===3)throw new Error('candidate refusal');const b={destroy:vi.fn()};made.push(b);return b;}} as unknown as GPUDevice;
  await expect(InkDiffusionGpu2D.create(device,{capacity:12000,D:20,epoch:7,configurationRevision:1,
   source:{pv:buffer,alive:buffer,material:buffer}})).rejects.toThrow('candidate refusal');
  for(const b of made)expect(b.destroy).toHaveBeenCalledOnce();
  expect(device.popErrorScope).toHaveBeenCalledTimes(3);
  expect(inkDiffusionLayout2D(12000).residentBytes).toBe(326000);
 });
});
