import { vi } from 'vitest';
import { PassiveInkGpu3D, MATERIAL_3D_WGSL, type InkMaterialSources3D } from '../src/fluidMaterialGpu3d';
import { GpuExclusive3D } from '../src/gpuExclusive3d';
import type { InkProfile } from '../src/fluidMaterial';

export const profile3D:InkProfile={schema:1,speciesId:1,reference:'artistic-dilute',absorptionPerUnitAtReference:[.02,.03,.04],diffusionPerSecond:0};
export function deferred(){let resolve!:()=>void;const promise=new Promise<void>(r=>resolve=r);return {promise,resolve};}
/** These buffers model ownership/copies only. Compute kernels are deliberately not evaluated. */
export function materialFixture3D(capacity=8){
  vi.stubGlobal('GPUBufferUsage',{STORAGE:1,COPY_DST:2,COPY_SRC:4,UNIFORM:8,MAP_READ:16});
  vi.stubGlobal('GPUMapMode',{READ:1});vi.stubGlobal('GPUShaderStage',{COMPUTE:1});
  const made:any[]=[];const copies:any[][]=[];const writes:any[][]=[];
  const buffer=(size:number)=>{const b={size,data:new ArrayBuffer(size),destroy:vi.fn(),unmap:vi.fn(),mapAsync:vi.fn().mockResolvedValue(undefined),getMappedRange:vi.fn(()=>b.data)};made.push(b);return b;};
  const device:any={limits:{minUniformBufferOffsetAlignment:256,maxStorageBuffersPerShaderStage:8,maxBufferSize:128*1024*1024,maxStorageBufferBindingSize:128*1024*1024,maxComputeWorkgroupsPerDimension:65535},
    pushErrorScope:vi.fn(),popErrorScope:vi.fn().mockResolvedValue(null),createBuffer:vi.fn(({size})=>buffer(size)),createBindGroup:vi.fn(()=>({})),
    queue:{submit:vi.fn(),onSubmittedWorkDone:vi.fn().mockResolvedValue(undefined),writeBuffer:vi.fn((b:any,offset:number,src:ArrayBuffer|ArrayBufferView)=>{
      const bytes=src instanceof ArrayBuffer?new Uint8Array(src):new Uint8Array(src.buffer,src.byteOffset,src.byteLength);writes.push([b,offset,bytes.slice()]);new Uint8Array(b.data,offset,bytes.length).set(bytes);
    })},createCommandEncoder:vi.fn(()=>({
      copyBufferToBuffer:(a:any,ao:number,b:any,bo:number,n:number)=>{copies.push([a,ao,b,bo,n]);new Uint8Array(b.data,bo,n).set(new Uint8Array(a.data,ao,n));},
      clearBuffer:(b:any)=>new Uint8Array(b.data).fill(0),finish:()=>({}),
      beginComputePass:()=>({setPipeline:vi.fn(),setBindGroup:vi.fn(),dispatchWorkgroups:vi.fn(),end:vi.fn()}),
    }))};
  const source={pv:buffer(capacity*16),vel:buffer(capacity*16),alive:buffer(capacity*4),aliveDst:buffer(capacity*4),counters:buffer(64),sidx:buffer(capacity*4),gstart:buffer(8),nCells:1};
  const gate=new GpuExclusive3D(),owner=new PassiveInkGpu3D(7,profile3D,device,gate,capacity,source as unknown as InkMaterialSources3D);
  const names=Object.keys(MATERIAL_3D_WGSL),r:any={capacity,sources:source,buffers:[],groups:Object.fromEntries(names.map(n=>[n,{}]))};
  for(const [name,size] of Object.entries({current:capacity*16,work:capacity*16,contributions:capacity*16,marks:capacity*4,blocks:Math.ceil(capacity/64)*16,journal:32768,uniforms:33*256,state:64,diagnosticStage:64})){r[name]=buffer(size);r.buffers.push(r[name]);}
  Object.assign(owner,{resources:r,pipelines:Object.fromEntries(names.map(n=>[n,{pipeline:{},layout:{}}]))});
  new Uint32Array(r.state.data)[2]=owner.epoch;
  return {owner,device,gate,source,r,buffer,made,copies,writes};
}
