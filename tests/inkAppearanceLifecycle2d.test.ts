import { afterEach, describe, expect, it, vi } from 'vitest';
import { Renderer } from '../src/renderer';
import { GpuExclusive3D } from '../src/gpuExclusive3d';
import { MaterialBusyError } from '../src/fluidMaterialGpu';
import { InkField2D } from '../src/inkField2d';

import { FX_SIZE, FX_SLOT } from '../src/wgsl';
import type { InkCpuSource2D, InkAppearanceState } from '../src/inkField2d';

afterEach(()=>vi.restoreAllMocks());

function source(overrides:Partial<InkCpuSource2D>={}):InkCpuSource2D {
 return {kind:'cpu',width:100,height:100,capacity:12000,epoch:7,revision:3,residentBytes:0,
  profile:{schema:1,speciesId:1,reference:'artistic-dilute',absorptionPerUnitAtReference:[.04,.02,.01],diffusionPerSecond:0},visit:()=>{},...overrides};
}
function qualifiedFx(){const fx=new Float32Array(FX_SIZE/4);fx[FX_SLOT.lightAz]=270;return fx;}
function state(overrides:Partial<InkAppearanceState>={}):InkAppearanceState {
 return {requested:true,effective:false,pending:true,epoch:7,revision:3,fieldRevision:3,ownerGeneration:1,
  physicalRevision:3,geometryRevision:3,slabDepthUnits:22,nodeSpacingUnits:5.5,residentBytes:620288,transitionBytes:620288,...overrides};
}
function fixture(options:{width?:number;imageWidth?:number;source?:InkCpuSource2D;state?:Partial<InkAppearanceState>}={}){
 const owner={generation:1,epoch:7,revision:3,fieldRevision:3,physicalRevision:3,geometryRevision:3,
  residentBytes:1024,layout:{renderWidth:options.width??100},options:{width:100,height:100,capacity:12000},
  readDiagnostics:vi.fn(async()=>new Uint32Array(16)),destroy:vi.fn(),diagnosticBusy:false};
 const input=options.source??source();const borrowed=vi.fn(<T>(callback:(value:InkCpuSource2D)=>T)=>callback(input));
 const frames:boolean[]=[];
 const ren=Object.assign(Object.create(Renderer.prototype),{
  _inkState:state(options.state),_inkGeneration:0,_inkClosed:false,_inkRetired:[],_inkLegacyRequired:false,
  _frameSubmission:0,_allocGen:0,_inkField:owner,_inkSim:{withInkRenderSource:borrowed},_inkLock:new GpuExclusive3D(),bw:options.imageWidth??100,bh:100,
  _frameWater:function(this:{_frameInkSource?:unknown}){frames.push(!!this._frameInkSource);},
 }) as Renderer;
 return {ren,owner,borrowed,frames,input};
}
const frame=(ren:Renderer)=>ren.frame(null,0,0,.8,null,99,null,0,qualifiedFx());

describe('M2 diagnostic admission and fallback lifecycle',()=>{
 it('defers configuration while M1 snapshot owns its reservation without poisoning the current image',async()=>{
  const {ren,owner}=fixture({state:{effective:true,pending:false}});
  const previous=ren.inkAppearance;const created=vi.spyOn(InkField2D,'create');
  Object.assign(ren,{_inkSim:{materialBusy:true,withInkRenderSource:()=>{throw new MaterialBusyError();}}});
  await expect(ren.prepareInkAppearance()).rejects.toBeInstanceOf(MaterialBusyError);
  expect(ren.inkAppearance).toEqual(previous);expect(ren.inkField).toBe(owner);expect(Reflect.get(ren,'_inkGeneration')).toBe(0);
  expect(ren.inkFallbackRequired).toBe(false);expect(created).not.toHaveBeenCalled();expect(owner.destroy).not.toHaveBeenCalled();
 });
 it('rechecks M1 admission after waiting for the renderer lease and preserves image generation on busy',async()=>{
  const {ren,owner,input}=fixture({state:{effective:true,pending:false}});const previous=ren.inkAppearance;
  const lock=new GpuExclusive3D();const held=await lock.acquire('held-capture');let busy=false;
  const created=vi.spyOn(InkField2D,'create');
  Object.assign(ren,{_inkLock:lock,_inkSim:{get materialBusy(){return busy;},
   withInkRenderSource:<T>(callback:(source:InkCpuSource2D)=>T)=>{if(busy)throw new MaterialBusyError();return callback(input);}}});
  const preparing=ren.prepareInkAppearance();busy=true;lock.release(held);
  await expect(preparing).rejects.toBeInstanceOf(MaterialBusyError);
  expect(ren.inkAppearance).toEqual(previous);expect(Reflect.get(ren,'_inkGeneration')).toBe(0);expect(created).not.toHaveBeenCalled();expect(owner.destroy).not.toHaveBeenCalled();
  // A preserved generation permits the image's existing capture lease to finish normally.
  const captured=vi.fn(async()=>1);await expect(ren.withInkCapture(captured)).rejects.toMatchObject({name:'AbortError'});
  busy=false;await expect(ren.withInkCapture(captured)).resolves.toBe(1);expect(captured).toHaveBeenCalledOnce();
 });
 it('marks each submitted ink frame pending and completes a refused frame through the legacy pipeline',async()=>{
  const {ren,owner}=fixture({state:{effective:true,pending:false}});
  // Exercise the real frame encoder and submission boundary, with only GPU objects doubled.
  Reflect.deleteProperty(ren,'_frameWater');
  const shadePipelines:unknown[]=[];
  const submit=vi.fn();const colorTexture={createView:()=>({})};
  const encoder={finish:()=>({}),beginRenderPass:(descriptor:{label:string})=>({
   setPipeline:(pipeline:unknown)=>{if(descriptor.label==='shade')shadePipelines.push(pipeline);},
   setBindGroup:()=>{},draw:()=>{},end:()=>{},
  })};
  const encode=vi.fn(()=>{owner.fieldRevision++;});
  Object.assign(owner,{encode});
  Object.assign(ren,{
   device:{queue:{writeBuffer:()=>{},submit},createCommandEncoder:()=>encoder},
   fieldA:{},fieldAView:{},wwView:{},headless:true,offTex:colorTexture,cssW:100,cssH:100,
   ptR:26,liquidFusion:0,blurRange:2,blurIterations:0,viewZoom:1,viewCx:50,viewCy:50,viewPanX:0,viewPanY:0,
   pipeShade:'legacy-pipeline',_inkPipe:'ink-pipeline',_inkBg:{},
   _gpuProfiler:{beginFrame:()=>{},resolve:()=>{},renderPassDescriptor:(label:string,descriptor:object)=>({...descriptor,label})},
  });
  frame(ren);
  expect(encode).toHaveBeenCalledOnce();expect(submit).toHaveBeenCalledOnce();
  expect(ren.inkAppearance).toMatchObject({effective:false,pending:true,fieldRevision:4});
  await ren.refreshInkDiagnostics();expect(ren.inkAppearance).toMatchObject({effective:true,pending:false});
  frame(ren);expect(ren.inkAppearance).toMatchObject({effective:false,pending:true,fieldRevision:5});
  const values=new Uint32Array(16);values[12]=1;owner.readDiagnostics.mockResolvedValue(values);
  await ren.refreshInkDiagnostics();expect(ren.inkFallbackRequired).toBe(true);
  frame(ren);
  expect(shadePipelines).toEqual(['ink-pipeline','ink-pipeline','legacy-pipeline']);
  expect(encode).toHaveBeenCalledTimes(2);expect(submit).toHaveBeenCalledTimes(3);
  expect(ren.inkFallbackRequired).toBe(false);
  expect(ren.inkAppearance).toMatchObject({effective:false,pending:false,reason:'support'});
 });
 it('does not revive a transiently refused frame from an older positive readback',async()=>{
  const {ren,owner}=fixture();let finish!:(value:Uint32Array<ArrayBuffer>)=>void;
  owner.readDiagnostics.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const reading=ren.refreshInkDiagnostics();
  ren.frame(null,0,0,.8,null,99,null,0,new Float32Array(FX_SIZE/4));
  finish(new Uint32Array(16));await reading;
  expect(ren.inkAppearance).toMatchObject({effective:false,pending:false,reason:'unsupported-lighting'});
 });
 it.each(['budget','allocation'] as const)('never encodes an old pixel-column cache after a refused DPR %s candidate',reason=>{
  const {ren,borrowed,frames}=fixture({width:100,imageWidth:200,state:{pending:false,reason}});
  frame(ren);frame(ren);
  expect(frames).toEqual([false,false]);expect(borrowed).not.toHaveBeenCalled();
  expect(ren.inkAppearance).toMatchObject({requested:true,effective:false,pending:false,reason});
 });
 it.each([{width:101},{height:101},{capacity:11999}])('renders the entire legacy frame for mismatched physical source %o',mismatch=>{
  const {ren,borrowed,frames}=fixture({source:source(mismatch)});
  frame(ren);frame(ren);
  expect(frames).toEqual([false,false]);expect(borrowed).toHaveBeenCalledOnce();
  expect(ren.inkAppearance).toMatchObject({effective:false,pending:false,reason:'stale'});
 });
 it('requires the exact diagnostic identity before reporting effective ink',async()=>{
  const {ren,owner}=fixture();let finish!:(value:Uint32Array<ArrayBuffer>)=>void;
  owner.readDiagnostics.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const reading=ren.refreshInkDiagnostics();owner.fieldRevision++;finish(new Uint32Array(16));await reading;
  expect(ren.inkAppearance).toMatchObject({effective:false,pending:true});
  expect(owner.readDiagnostics).toHaveBeenCalledOnce();
 });
 it('does not certify a newer frame from a coalesced read of older diagnostic bytes',async()=>{
  const {ren,owner}=fixture();
  // Another reader owns the staging map; its bytes are identified independently of the current field.
  Object.assign(owner,{diagnosticReadIdentity:{epoch:7,fieldRevision:2}});
  await ren.refreshInkDiagnostics();
  expect(ren.inkAppearance).toMatchObject({effective:false,pending:true,fieldRevision:3});
 });
 it('validates a matching pending frame exactly once',async()=>{
  const {ren,owner}=fixture();await ren.refreshInkDiagnostics();
  expect(ren.inkAppearance).toMatchObject({effective:true,pending:false,reason:undefined});
  await ren.refreshInkDiagnostics();expect(owner.readDiagnostics).toHaveBeenCalledOnce();
 });
 it.each([1,2,8,9,10,12])('latches negative diagnostic %i and prevents subsequent ink encodes',async slot=>{
  const {ren,owner,frames}=fixture();const values=new Uint32Array(16);values[slot]=1;
  owner.readDiagnostics.mockResolvedValue(values);await ren.refreshInkDiagnostics();
  expect(ren.inkFallbackRequired).toBe(true);
  const reason=slot===1||slot===2||slot===12?'support':'unresolved';
  frame(ren);frame(ren);expect(frames).toEqual([false,false]);
  expect(ren.inkAppearance).toMatchObject({effective:false,pending:false,reason});
  await ren.refreshInkDiagnostics();expect(owner.readDiagnostics).toHaveBeenCalledOnce();
 });
 it('latches an older negative from the same owner and epoch even after another frame',async()=>{
  const {ren,owner,frames}=fixture();let finish!:(value:Uint32Array<ArrayBuffer>)=>void;
  owner.readDiagnostics.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const reading=ren.refreshInkDiagnostics();owner.fieldRevision++;
  const values=new Uint32Array(16);values[12]=1;finish(values);await reading;frame(ren);
  expect(frames).toEqual([false]);expect(ren.inkAppearance).toMatchObject({effective:false,pending:false,reason:'support'});
 });
 it('does not treat an outside-domain air column alone as a global refusal',async()=>{
  const {ren,owner}=fixture();const values=new Uint32Array(16);values[7]=1;owner.readDiagnostics.mockResolvedValue(values);
  await ren.refreshInkDiagnostics();expect(ren.inkAppearance).toMatchObject({effective:true,pending:false});
 });
 it('never delivers a pending image or one awaiting its complete legacy fallback',async()=>{
  const {ren,owner}=fixture();const capture=vi.fn(async()=>1);
  await expect(ren.withInkCapture(capture)).rejects.toMatchObject({name:'InvalidStateError'});
  const values=new Uint32Array(16);values[12]=1;owner.readDiagnostics.mockResolvedValue(values);await ren.refreshInkDiagnostics();
  await expect(ren.withInkCapture(capture)).rejects.toMatchObject({name:'InvalidStateError'});expect(capture).not.toHaveBeenCalled();
 });
 it('counts a retired owner whose diagnostic map is still alive before capture allocation',async()=>{
  const {ren,owner}=fixture({source:source({residentBytes:620288}),state:{effective:true,pending:false,residentBytes:13*1024*1024+620288}});
  owner.residentBytes=13*1024*1024;
  const retired={residentBytes:9*1024*1024,diagnosticBusy:true,
   waitForDiagnostics:()=>new Promise<void>(()=>{}),destroy:vi.fn()};
  Object.assign(ren,{_inkRetired:[retired],bw:2048,bh:1536});
  const capture=vi.fn(async()=>1);
  await expect(ren.withInkCapture(capture)).rejects.toMatchObject({reason:'budget'});
  expect(capture).not.toHaveBeenCalled();expect(retired.destroy).not.toHaveBeenCalled();
 });
 it('keeps the capture budget reservation after disable while retired diagnostic owners are alive',async()=>{
  const {ren}=fixture({source:source({residentBytes:620288}),state:{requested:false,effective:false,pending:false,residentBytes:0}});
  const retired={residentBytes:21*1024*1024,diagnosticBusy:true,
   waitForDiagnostics:()=>new Promise<void>(()=>{}),destroy:vi.fn()};
  Object.assign(ren,{_inkField:undefined,_inkRetired:[retired],bw:2048,bh:1536});
  const capture=vi.fn(async()=>1);
  await expect(ren.withInkCapture(capture)).rejects.toMatchObject({reason:'budget'});
  expect(capture).not.toHaveBeenCalled();expect(retired.destroy).not.toHaveBeenCalled();
  expect(ren.inkAppearance).toMatchObject({requested:false,residentBytes:0});
 });
 it('counts M1 and its possible snapshot after initial enable failed with no field owner',async()=>{
  const {ren}=fixture({source:source({residentBytes:620288}),state:{effective:false,pending:false,reason:'budget',residentBytes:0}});
  Object.assign(ren,{_inkField:undefined,bw:2048,bh:4032});
  // PNG staging alone fits 32 MiB; M1 plus its possible snapshot takes the sum over it.
  const capture=vi.fn(async()=>1);
  await expect(ren.withInkCapture(capture)).rejects.toMatchObject({reason:'budget'});
  expect(capture).not.toHaveBeenCalled();expect(ren.inkAppearance.reason).toBe('budget');
 });
 it('returns AbortError after teardown without borrowing the now-closed Sim again',async()=>{
  const {ren,owner,borrowed}=fixture({state:{effective:true,pending:false}});
  let finish!:()=>void;const waiting=new Promise<void>(resolve=>{finish=resolve;});
  const capturing=ren.withInkCapture(()=>waiting);await Promise.resolve();
  ren.destroyPassiveInkRender();borrowed.mockImplementation(()=>{throw new Error('Closed Sim must not be borrowed');});finish();
  await expect(capturing).rejects.toMatchObject({name:'AbortError'});
  expect(borrowed).toHaveBeenCalledOnce();expect(owner.destroy).toHaveBeenCalledOnce();
 });
});
