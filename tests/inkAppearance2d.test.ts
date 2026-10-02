import { afterEach, describe, expect, it, vi } from 'vitest';
import { inkFieldLayout2D, InkField2D, INK_RESIDENT_LIMIT, INK_RECONSTRUCTION_WGSL } from '../src/inkField2d';
import { inkShadeProgram2D } from '../src/inkShade2d';
import { shadeProgram } from '../src/wgsl';
import { Sim } from '../src/sim';
import type { InkProfile } from '../src/fluidMaterial';
import { Renderer } from '../src/renderer';
import { GpuExclusive3D } from '../src/gpuExclusive3d';

const profile:InkProfile={schema:1,speciesId:1,reference:'artistic-dilute',absorptionPerUnitAtReference:[.04,.02,.01],diffusionPerSecond:0};
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});

describe('M2 optional world owner',()=>{
 it('counts every actual buffer including exact-pixel source cache and CPU staging',()=>{
  const gpu=inkFieldLayout2D(1800,1500,1800,12000,false);
  const cpu=inkFieldLayout2D(1800,1500,1800,12000,true);
  expect(gpu.sizes.field).toBe(gpu.nx*gpu.ny*8);
  expect(gpu.sizes.source).toBe(1800*gpu.ny*16);
  expect(gpu.sizes.heads).toBe(4*(gpu.cx*gpu.cy+12000));
  expect(cpu.residentBytes-gpu.residentBytes).toBe(12000*16);
  expect(cpu.residentBytes+620288).toBeLessThan(INK_RESIDENT_LIMIT);
 });
 it('refuses a large source cache before any GPU allocation',()=>{
  let created=0;
  const device={limits:{maxStorageBuffersPerShaderStage:8,maxBufferSize:1e9,maxStorageBufferBindingSize:1e9,maxComputeWorkgroupsPerDimension:65535},
   createBuffer:()=>{created++;return {};} } as unknown as GPUDevice;
  expect(()=>new InkField2D(device,{width:3200,height:1800,renderWidth:3200,capacity:12000,cpu:false,profile,materialResidentBytes:620288})).toThrow();
  expect(created).toBe(0);
 });
 it('rejects fractional cache dimensions rather than silently changing sampling coordinates',()=>{
  expect(()=>inkFieldLayout2D(100,100,100.5,12000,false)).toThrow();
  expect(()=>inkFieldLayout2D(100,100,100,12000.5,false)).toThrow();
 });
 it('rolls back buffers made before a synchronous candidate allocation failure',async()=>{
  vi.stubGlobal('GPUBufferUsage',{STORAGE:1,COPY_DST:2,COPY_SRC:4,UNIFORM:8,MAP_READ:16});
  const buffers:{destroy:ReturnType<typeof vi.fn>}[]=[];
  const device={limits:{maxStorageBuffersPerShaderStage:8,maxBufferSize:1e9,maxStorageBufferBindingSize:1e9,maxComputeWorkgroupsPerDimension:65535},
   pushErrorScope:vi.fn(),popErrorScope:()=>Promise.resolve(null),
   createBuffer:()=>{if(buffers.length===2)throw new Error('injected allocation refusal');const b={destroy:vi.fn()};buffers.push(b);return b;}} as unknown as GPUDevice;
  await expect(InkField2D.create(device,{width:100,height:100,renderWidth:100,capacity:12000,cpu:false,profile,materialResidentBytes:620288})).rejects.toThrow('injected allocation refusal');
  expect(buffers).toHaveLength(2);for(const b of buffers)expect(b.destroy).toHaveBeenCalledOnce();
 });
 it('invalidates a disabled capture and keeps its owner alive until the lease ends',async()=>{
  const destroy=vi.fn();const owner={options:{capacity:12000},residentBytes:1024,destroy,diagnosticBusy:false};
  const ren=Object.assign(Object.create(Renderer.prototype),{
   _inkState:{requested:true,effective:true,epoch:7,revision:3,residentBytes:620288},_inkGeneration:0,_inkClosed:false,
   _inkLock:new GpuExclusive3D(),_inkField:owner,_inkRetired:[],
   _inkSim:{withInkRenderSource:(callback:(source:{epoch:number;revision:number;capacity:number;residentBytes:number})=>unknown)=>callback({epoch:7,revision:3,capacity:12000,residentBytes:620288})},bw:100,bh:100,
  }) as Renderer;
  let complete!:()=>void;const pending=new Promise<void>(resolve=>{complete=resolve;});
  const capture=ren.withInkCapture(()=>pending);await Promise.resolve();
  ren.disablePassiveInkRender();expect(destroy).not.toHaveBeenCalled();complete();
  await expect(capture).rejects.toMatchObject({name:'AbortError'});expect(destroy).toHaveBeenCalledOnce();
 });
 it('never publishes a candidate when disable arrives during bind-group scopes',async()=>{
  const destroy=vi.fn();const candidate={generation:1,residentBytes:128,transitionBytes:128,
   options:{slabDepthUnits:22},opticsEntries:()=>[],destroy} as unknown as InkField2D;
  vi.spyOn(InkField2D,'create').mockResolvedValue(candidate);
  let publishScopes!:()=>void,createdGroup!:()=>void;
  const validation=new Promise<null>(resolve=>{publishScopes=()=>resolve(null);});
  const created=new Promise<void>(resolve=>{createdGroup=resolve;});let pops=0;
  const device={pushErrorScope:vi.fn(),popErrorScope:()=>++pops===1?validation:Promise.resolve(null),
   createBindGroup:()=>{createdGroup();return {};}};
  const ren=Object.assign(Object.create(Renderer.prototype),{
   _inkState:{requested:false,effective:false,epoch:0,revision:0},_inkGeneration:0,_inkClosed:false,_inkRetired:[],
   _inkPipe:{getBindGroupLayout:()=>({})},device,bw:100,
  }) as Renderer;
  const sim={withInkRenderSource:<T>(callback:(source:import('../src/inkField2d').InkSource2D)=>T):T=>
   callback({kind:'cpu',width:100,height:100,capacity:12000,epoch:7,revision:3,profile,residentBytes:0,visit:()=>{}})};
  const enabling=ren.enablePassiveInkRender(sim);await created;
  ren.disablePassiveInkRender();publishScopes();await enabling;
  expect(ren.inkField).toBeUndefined();expect(ren.inkAppearance.requested).toBe(false);expect(destroy).toHaveBeenCalledOnce();
 });
 it('visits true CPU carriers with f32 concentration without exposing or calling snapshots',async()=>{
  const sim=new Sim(400,300);sim.maxN=16;sim.spawn();
  const enabled=await sim.enablePassiveInk(profile);expect(enabled.ok).toBe(true);
  if(!enabled.ok)throw new Error(enabled.reason);
  const center=[sim.px[0],sim.py[0]];
  expect(sim.addInk({epoch:enabled.epoch,center,radius:26,dose01:.75}).ok).toBe(true);
  const visited: number[][]=[];
  sim.withInkRenderSource(source=>{
   expect(source.kind).toBe('cpu');expect(source.capacity).toBe(12000);
   source.visit((i,x,y,c)=>visited.push([i,x,y,c]));
  });
  expect(visited).toHaveLength(sim.N);
  expect(visited[0]).toEqual([0,sim.px[0],sim.py[0],.75]);
  visited[0][3]=0;
  sim.withInkRenderSource(source=>source.visit((i,_x,_y,c)=>{if(i===0)expect(c).toBe(.75);}));
 });
 it('retains historical interior arithmetic and absorbs before external reflection additions',()=>{
  const variant=inkShadeProgram2D();
  const interior=shadeProgram.slice(shadeProgram.indexOf('  var col : vec3f;'),shadeProgram.indexOf('  // Reflet du ciel'));
  expect(variant).toContain(interior);
  expect(variant.indexOf('col=col*inkTcam')).toBeLessThan(variant.indexOf('col += F * SKY'));
  expect(variant).toContain('(inkConcentration>0.0||inkSource.y>0.0)');
 });
 it('keeps world nodes independent of screen zoom and integrates exact pixel columns',()=>{
  const world=inkFieldLayout2D(480,360,480,12000,false);
  const dpr=inkFieldLayout2D(480,360,960,12000,false);
  expect([world.nx,world.ny,world.cx,world.cy]).toEqual([dpr.nx,dpr.ny,dpr.cx,dpr.cy]);
  expect(INK_RECONSTRUCTION_WGSL).toContain('i>=IC.options.x');
  expect(INK_RECONSTRUCTION_WGSL).not.toContain('renderPack');
 });
});
