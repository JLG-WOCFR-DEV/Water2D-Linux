import { afterEach, describe, expect, it, vi } from 'vitest';
import { Renderer } from '../src/renderer';
import { readGpuTextureRgba } from '../src/frameCapture';
import { FX_SIZE, FX_SLOT } from '../src/wgsl';
import type { InkCpuSource2D } from '../src/inkField2d';

afterEach(()=>vi.unstubAllGlobals());
function captureFixture(ink=false,delayedMap=false){
 vi.stubGlobal('GPUBufferUsage',{COPY_DST:1,MAP_READ:2});vi.stubGlobal('GPUMapMode',{READ:1});
 const commands:{pass?:string;pipeline?:unknown;copy?:number}[][]=[];
 const events:string[]=[];const textures:{id:number;expired:boolean;width:number;height:number;format:string;createView:()=>object}[]=[];
 let completeMap!:()=>void,startedMap!:()=>void;
 const mapStarted=new Promise<void>(resolve=>{startedMap=resolve;});
 const mapPending=new Promise<void>(resolve=>{completeMap=resolve;});
 let mappedBufferInvalid=false;
 const mappedFailure=new DOMException('Mapped buffer no longer valid','InvalidStateError');
 const writeBuffer=vi.fn();const stagingDestroy=vi.fn();
 const device={
  createBuffer:()=>{events.push('staging');return {mapAsync:async()=>{startedMap();if(delayedMap)await mapPending;},
   getMappedRange:()=>{if(mappedBufferInvalid)throw mappedFailure;return new ArrayBuffer(256);},unmap:()=>{},destroy:stagingDestroy};},
  createCommandEncoder:()=>{
   const operations:{pass?:string;pipeline?:unknown;copy?:number}[]=[];
   return {beginRenderPass:(descriptor:{label?:string})=>{
    const op={pass:descriptor.label,pipeline:undefined as unknown};operations.push(op);
    return {setPipeline:(pipeline:unknown)=>{op.pipeline=pipeline;},setBindGroup:()=>{},draw:()=>{},end:()=>{}};
   },copyTextureToBuffer:({texture}:{texture:typeof textures[number]})=>{
    events.push('copy-'+texture.id);operations.push({copy:texture.id});
   },finish:()=>operations};
  },
  queue:{writeBuffer,onSubmittedWorkDone:async()=>{},submit:(batches:typeof commands)=>{
   for(const ops of batches){for(const op of ops)if(op.copy&&textures[op.copy-1].expired)throw new Error('expired swapchain texture');commands.push(ops);}
   events.push('submit');
  }},
 };
 const owner={generation:1,epoch:7,revision:3,fieldRevision:0,physicalRevision:0,geometryRevision:0,residentBytes:1024,
  layout:{renderWidth:2},options:{width:100,height:100,capacity:12000},readDiagnostics:async()=>new Uint32Array(16),
  encode:vi.fn(()=>{owner.fieldRevision++;owner.physicalRevision++;owner.geometryRevision++;}),destroy:vi.fn(),diagnosticBusy:false};
 const input:InkCpuSource2D={kind:'cpu',width:100,height:100,capacity:12000,epoch:7,revision:3,residentBytes:0,visit:()=>{},
  profile:{schema:1,speciesId:1,reference:'artistic-dilute',absorptionPerUnitAtReference:[.04,.02,.01],diffusionPerSecond:0}};
 const ren=Object.assign(Object.create(Renderer.prototype),{
  device,format:'rgba8unorm',ctx:{getCurrentTexture:()=>{
   const texture={id:textures.length+1,expired:false,width:2,height:1,format:'rgba8unorm',createView:()=>({})};
   textures.push(texture);events.push('acquire-'+texture.id);
   queueMicrotask(()=>{texture.expired=true;});return texture;
  }},
  _inkState:{requested:ink,effective:false,pending:false,epoch:7,revision:3,residentBytes:1024},
  _inkField:ink?owner:undefined,_inkSim:{withInkRenderSource:<T>(callback:(source:InkCpuSource2D)=>T)=>callback(input)},
  _inkRetired:[],_inkGeneration:0,_inkClosed:false,_inkLegacyRequired:false,_frameSubmission:0,_allocGen:0,
  fieldA:{},fieldAView:{},wwView:{},bgShade:{},headless:false,bw:2,bh:1,cssW:100,cssH:100,
  ptR:26,liquidFusion:0,blurRange:2,blurIterations:0,viewZoom:1,viewCx:50,viewCy:50,viewPanX:0,viewPanY:0,
  pipeShade:'historical-pipeline',_inkPipe:'ink-pipeline',_inkBg:{},
  _gpuProfiler:{beginFrame:()=>{},resolve:()=>{},renderPassDescriptor:(label:string,descriptor:object)=>({...descriptor,label})},
 }) as Renderer;
 const fx=new Float32Array(FX_SIZE/4);fx[FX_SLOT.lightAz]=270;
 const frame=(maxPass=99)=>ren.frame(null,0,0,.8,null,maxPass,null,0,fx);
 return {ren,frame,owner,textures,events,commands,writeBuffer,stagingDestroy,mapStarted,completeMap:()=>completeMap(),
  mappedFailure,invalidateMappedBuffer:()=>{mappedBufferInvalid=true;}};
}

describe('settled native 2D swapchain capture',()=>{
 it('acquires a fresh texture after validation delays and submits shade plus copy synchronously',async()=>{
  const f=captureFixture();f.frame();await Promise.resolve();
  expect(f.textures[0].expired).toBe(true);
  // The previous implementation retained this expired texture through diagnostics.
  await expect(readGpuTextureRgba(f.ren.device,f.ren.frameColorTex!)).rejects.toThrow('expired swapchain texture');
  const writes=f.writeBuffer.mock.calls.length;
  const pixels=await f.ren.captureFrameRgba();
  expect([pixels.width,pixels.height]).toEqual([2,1]);expect(f.textures).toHaveLength(2);
  expect(f.events.slice(f.events.indexOf('acquire-2'))).toEqual(['acquire-2','copy-2','submit']);
  expect(f.commands.at(-1)).toEqual([{pass:'capture-settled-shade',pipeline:'historical-pipeline'},{copy:2}]);
  expect(f.writeBuffer.mock.calls).toHaveLength(writes);expect(f.owner.encode).not.toHaveBeenCalled();
 });
 it('redraws the certified ink variant without reconstruction or a new pending image',async()=>{
  const f=captureFixture(true);f.frame();
  await expect(f.ren.captureFrameRgba()).rejects.toMatchObject({name:'InvalidStateError'});
  expect(f.textures).toHaveLength(1);
  await f.ren.refreshInkDiagnostics();const identity=f.ren.inkAppearance;
  await Promise.resolve();const writes=f.writeBuffer.mock.calls.length;
  await f.ren.captureFrameRgba();
  expect(f.commands.at(-1)).toEqual([{pass:'capture-settled-shade',pipeline:'ink-pipeline'},{copy:2}]);
  expect(f.owner.encode).toHaveBeenCalledOnce();expect(f.writeBuffer.mock.calls).toHaveLength(writes);
  expect(f.ren.inkAppearance).toEqual(identity);expect(f.ren.inkAppearance).toMatchObject({effective:true,pending:false});
 });
 it.each(['dimensions','allocation','bindgroup','disable'])('rejects delivery if %s invalidates the settled image during mapping',async change=>{
  const f=captureFixture(false,true);f.frame();await Promise.resolve();
  const reading=f.ren.captureFrameRgba();await f.mapStarted;
  if(change==='dimensions')f.ren.bw=3;
  else if(change==='allocation')Object.assign(f.ren,{_allocGen:1});
  else if(change==='bindgroup')f.ren.bgShade={} as GPUBindGroup;
  else f.ren.disablePassiveInkRender();
  f.completeMap();await expect(reading).rejects.toMatchObject({name:'AbortError'});
  expect(f.stagingDestroy).toHaveBeenCalledOnce();
 });
 it.each([false,true])('reports AbortError when teardown invalidates a completed owned mapping (ink=%s)',async ink=>{
  const f=captureFixture(ink,true);f.frame();if(ink)await f.ren.refreshInkDiagnostics();
  const reading=f.ren.captureFrameRgba();await f.mapStarted;
  // Native map completion has occurred, but the wrapped reader remains delayed.
  f.ren.destroyPassiveInkRender();f.invalidateMappedBuffer();f.completeMap();
  await expect(reading).rejects.toMatchObject({name:'AbortError'});
  expect(f.stagingDestroy).toHaveBeenCalledOnce();
  if(ink)expect(f.owner.destroy).toHaveBeenCalledOnce();
 });
 it.each([false,true])('preserves a genuine readback failure when the image identity is intact (ink=%s)',async ink=>{
  const f=captureFixture(ink,true);f.frame();if(ink)await f.ren.refreshInkDiagnostics();
  const reading=f.ren.captureFrameRgba();await f.mapStarted;
  f.invalidateMappedBuffer();f.completeMap();
  await expect(reading).rejects.toBe(f.mappedFailure);
  expect(f.stagingDestroy).toHaveBeenCalledOnce();expect(f.owner.destroy).not.toHaveBeenCalled();
 });
 it('rejects a partial later frame rather than redraw an older shade with changed inputs',async()=>{
  const f=captureFixture();f.frame();await Promise.resolve();f.frame(1);await Promise.resolve();
  const acquisitions=f.textures.length;
  await expect(f.ren.captureFrameRgba()).rejects.toMatchObject({name:'AbortError'});
  expect(f.textures).toHaveLength(acquisitions);
 });
});
