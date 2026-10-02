import { PARAMS_SIZE, FX_SIZE, FX_SLOT, particlesProgram, blurProgram, brightProgram, shadeProgram, giProgram, wwProgram } from './wgsl';
import { CAP2D_MAX, CAP_WW_MAX, fitRenderSize, gpuDeviceDescriptor, isSoftwareAdapterInfo, MAX_BLUR_PASSES, MAX_LIGHTS, MAX_ROCKS, RENDER_PIXEL_BUDGET_2D } from './renderSafety';
import { MAX_SOLID2 } from './shapeMatch';
import { LIGHT_BYTES, LIGHT_STRIDE } from './light2d';
import { generateTileMaps, uploadTileTexture } from './tileTex';
import { GpuPassProfiler, type GpuPassTiming } from './gpuProfiler';
import { checkedRenderTargetAllocation3D, checkRenderTargetBudget3D, configureCanvasSwapchain } from './renderTargetAllocation3d';
import { InkField2D, INK_NODE_SPACING, type InkAppearanceOptions, type InkAppearanceReason, type InkAppearanceState, type InkRenderSourceOwner2D, type InkSolid2D } from './inkField2d';
import { inkShadeProgram2D } from './inkShade2d';
import { GpuExclusive3D } from './gpuExclusive3d';
import { readGpuFrameRgba, type FramePixels } from './frameCapture';
import type { MaterialResult } from './fluidMaterial';

export function simToScreen2D(
  wx: number, wy: number, cx: number, cy: number, zoom: number, panX: number, panY: number
): [number, number] {
  return [(wx - cx) * zoom + cx + panX, (wy - cy) * zoom + cy + panY];
}

export function screenToSim2D(
  sx: number, sy: number, cx: number, cy: number, zoom: number, panX: number, panY: number
): [number, number] {
  const z = Math.max(zoom, 0.001);
  return [(sx - cx - panX) / z + cx, (sy - cy - panY) / z + cy];
}

/**
 * Le mode liquide relâche le rejet bilatéral entre noyaux de densité voisins.
 * À zéro, le rendu historique conserve le détail de chaque particule.
 */
export function liquidBlurRange2D(baseRange: number, fusion: number): number {
  const base = Number.isFinite(baseRange) ? Math.max(baseRange, 0) : 0;
  const f = Number.isFinite(fusion) ? Math.min(1, Math.max(0, fusion)) : 0;
  return base * (1 - 0.88 * f);
}

/** Un léger recouvrement supplémentaire ferme les interstices entre splats. */
export function liquidPointRadius2D(baseRadius: number, fusion: number): number {
  const base = Number.isFinite(baseRadius) ? Math.max(baseRadius, 0) : 0;
  const f = Number.isFinite(fusion) ? Math.min(1, Math.max(0, fusion)) : 0;
  return base * (1 + 0.12 * f);
}

const MAX_PARTICLES = CAP2D_MAX;
const MAX_OBST = MAX_ROCKS;
const FIELD_FORMAT = 'rgba16float';

type ShadeSnapshot2D = {
  submission:number;generation:number;allocationGeneration:number;width:number;height:number;
  bg:GPUBindGroup;pipeline:GPURenderPipeline;inkBg?:GPUBindGroup;owner?:InkField2D;fieldRevision:number;
};

export class Renderer {
  private _inkField?: InkField2D;
  private _inkSim?: InkRenderSourceOwner2D;
  private _inkOptions: InkAppearanceOptions = {};
  private _inkState: InkAppearanceState = { requested:false,effective:false,pending:false,epoch:0,revision:0,fieldRevision:0,
    physicalRevision:0,geometryRevision:0,ownerGeneration:0,slabDepthUnits:22,nodeSpacingUnits:INK_NODE_SPACING,residentBytes:0,transitionBytes:0 };
  private _inkLock?: GpuExclusive3D;
  private _inkGeneration = 0;
  private _inkClosed = false;
  private _inkMaterialBudgeted = false;
  private _inkRetired: InkField2D[] = [];
  private _inkPipe?: GPURenderPipeline;
  private _inkBg?: GPUBindGroup;
  private _inkRefusal?: InkAppearanceReason;
  private _inkLegacyRequired = false;
  private _frameSubmission = 0;
  private _lastShade?:ShadeSnapshot2D;
  inkDiagnosticMode = 0;
  get inkField(): InkField2D | undefined { return this._inkField; }
  get inkAppearance(): Readonly<InkAppearanceState> { return { ...this._inkState }; }
  get inkFallbackRequired():boolean { return !!this._inkLegacyRequired; }
  private _refuseInk(reason:InkAppearanceReason,latch=false):void {
    this._inkState={...this._inkState,effective:false,pending:false,reason};
    if(latch)this._inkRefusal=reason;
    this._inkLegacyRequired=true;
  }

  async enablePassiveInkRender(sim:InkRenderSourceOwner2D,options:InkAppearanceOptions={},signal?:AbortSignal):Promise<Readonly<InkAppearanceState>> {
    this._inkSim=sim;this._inkOptions={...options};this._inkState.requested=true;
    this._inkLock??=new GpuExclusive3D();
    await this.prepareInkAppearance(signal);return this.inkAppearance;
  }
  async prepareInkAppearance(signal?:AbortSignal):Promise<void> {
    if(!this._inkState.requested||!this._inkSim||this._inkClosed)return;
    let generation:number|undefined;
    const lock=this._inkLock??=new GpuExclusive3D();
    const lease=await lock.acquire('ink2d-configure',{signal});let candidate:InkField2D|undefined;
    try {
      signal?.throwIfAborted();
      if(this._inkClosed||!this._inkState.requested)return;
      const info=this._inkSim.withInkRenderSource(source=>({width:source.width,height:source.height,capacity:source.capacity,
        profile:source.profile,cpu:source.kind==='cpu',materialResidentBytes:source.residentBytes}));
      // A temporary M1 read reservation cannot invalidate the current owner or image.
      generation=++this._inkGeneration;
      candidate=await InkField2D.create(this.device,{...info,...this._inkOptions,renderWidth:this.bw,
        previousBytes:(this._inkField?.residentBytes??0)+this._inkRetired.reduce((n,owner)=>n+owner.residentBytes,0)},signal);
      let pipeline=this._inkPipe;
      if(!pipeline){
        const module=await checkedRenderTargetAllocation3D(this.device,()=>this.mkModule(inkShadeProgram2D(),'ink-shade'),()=>{},signal);
        const compilation=await module.getCompilationInfo();
        const errors=compilation.messages.filter(m=>m.type==='error');if(errors.length)throw new Error(errors.map(m=>m.message).join('\n'));
        const optics=this.device.createBindGroupLayout({entries:[
          {binding:0,visibility:GPUShaderStage.FRAGMENT,buffer:{type:'uniform'}},
          ...[1,2,3].map(binding=>({binding,visibility:GPUShaderStage.FRAGMENT,buffer:{type:'read-only-storage' as const}})),
          {binding:4,visibility:GPUShaderStage.FRAGMENT,buffer:{type:'storage'}}]});
        pipeline=await checkedRenderTargetAllocation3D(this.device,()=>this.device.createRenderPipelineAsync({label:'render2d.ink-shade',
          layout:this.device.createPipelineLayout({bindGroupLayouts:[this.pipeShade.getBindGroupLayout(0),optics]}),
          vertex:{module,entryPoint:'vs'},fragment:{module,entryPoint:'fs',targets:[{format:this.format}]},primitive:{topology:'triangle-strip'}}),()=>{},signal);
      }
      signal?.throwIfAborted();
      if(this._inkClosed||generation!==this._inkGeneration)throw new DOMException('Ink appearance stale','AbortError');
      const bg=await checkedRenderTargetAllocation3D(this.device,()=>this.device.createBindGroup({layout:pipeline!.getBindGroupLayout(1),entries:candidate!.opticsEntries(true)}),()=>{},signal);
      signal?.throwIfAborted();
      if(this._inkClosed||generation!==this._inkGeneration)throw new DOMException('Ink appearance stale','AbortError');
      if(this._inkField)this._inkRetired.push(this._inkField);
      this._inkField=candidate;candidate=undefined;this._inkPipe=pipeline;this._inkBg=bg;
      this._inkRefusal=undefined;this._inkLegacyRequired=false;
      this._inkState={...this._inkState,effective:false,pending:false,reason:undefined,ownerGeneration:this._inkField.generation,
        slabDepthUnits:this._inkField.options.slabDepthUnits!,residentBytes:info.materialResidentBytes+this._inkField.residentBytes,
        transitionBytes:this._inkField.transitionBytes};
    }catch(error){
      candidate?.destroy();
      if(generation===undefined&&this._inkSim?.materialBusy&&error instanceof Error&&error.name==='MaterialBusyError')throw error;
      if(generation===undefined||generation===this._inkGeneration)this._refuseInk(signal?.aborted||this._inkClosed?'aborted'
        :error&&typeof error==='object'&&'reason'in error&&error.reason==='budget'?'budget':'allocation',true);
    }finally{lock.release(lease);this._disposeRetiredInk();}
  }
  disablePassiveInkRender():void {
    // State bytes describe the active consumer; retired owners remain resident until leases/maps finish.
    this._inkGeneration++;this._inkRefusal=undefined;this._inkLegacyRequired=false;this._inkState={...this._inkState,requested:false,effective:false,pending:false,reason:undefined,residentBytes:0,transitionBytes:0};
    if(this._inkField){this._inkRetired.push(this._inkField);this._inkField=undefined;}
    this._inkPipe=undefined;this._inkBg=undefined;this._disposeRetiredInk();
  }
  destroyPassiveInkRender():void {this._inkClosed=true;this.disablePassiveInkRender();}
  private _disposeRetiredInk():void{
    if(this._inkLock?.busy)return;
    for(const owner of [...this._inkRetired]){
      if(owner.diagnosticBusy){void owner.waitForDiagnostics().finally(()=>this._disposeRetiredInk()).catch(()=>{});continue;}
      owner.destroy();this._inkRetired.splice(this._inkRetired.indexOf(owner),1);
    }
  }
  /** Reserve the real M2 owners while the material owner admits a diffusion candidate. */
  async withInkMaterialConfiguration(sim:InkRenderSourceOwner2D & {readonly inkMaterialResidentBytes:number},
    configure:(budget:{externalResidentBytes:number;externalTransitionBytes:number})=>Promise<MaterialResult>,
    signal?:AbortSignal):Promise<MaterialResult>{
    signal?.throwIfAborted();
    if(this._inkClosed)throw new DOMException('Ink appearance closed','AbortError');
    if(this._inkSim&&this._inkSim!==sim&&(this._inkField||this._inkRetired.length))
      throw new DOMException('Ink material owner changed','AbortError');
    this._inkSim=sim;
    this._inkMaterialBudgeted=true;
    const lock=this._inkLock??=new GpuExclusive3D();
    const lease=await lock.acquire('ink2d-material-configure',{signal});
    try{
      signal?.throwIfAborted();
      if(this._inkClosed)throw new DOMException('Ink appearance closed','AbortError');
      const currentBytes=this._inkField?.residentBytes??0;
      const allBytes=currentBytes+this._inkRetired.reduce((bytes,owner)=>bytes+owner.residentBytes,0);
      const result=await configure({externalResidentBytes:currentBytes,externalTransitionBytes:allBytes});
      signal?.throwIfAborted();
      if(this._inkClosed)throw new DOMException('Ink appearance closed','AbortError');
      if(result.ok&&this._inkSim===sim&&this._inkState.requested){
        const materialBytes=sim.inkMaterialResidentBytes;
        this._inkState={...this._inkState,residentBytes:materialBytes+(this._inkField?.residentBytes??0),
          transitionBytes:materialBytes+(this._inkField?.residentBytes??0)
            +this._inkRetired.reduce((bytes,owner)=>bytes+owner.residentBytes,0)};
      }
      return result;
    }finally{lock.release(lease);this._disposeRetiredInk();}
  }
  async withInkCapture<T>(capture:()=>Promise<T>,signal?:AbortSignal):Promise<T>{
    signal?.throwIfAborted();
    if(this._inkClosed)throw new DOMException('Ink appearance closed','AbortError');
    if(!this._inkState.requested&&!this._inkField&&this._inkRetired.length===0&&!this._inkMaterialBudgeted)return await capture();
    if(this._inkState.pending||this._inkLegacyRequired)
      throw new DOMException('Ink appearance validation or fallback pending','InvalidStateError');
    const generation=this._inkGeneration;
    let initial:{epoch:number;revision:number;capacity:number;materialResidentBytes:number}|undefined;
    try{initial=this._inkSim?.withInkRenderSource(s=>({epoch:s.epoch,revision:s.revision,capacity:s.capacity,materialResidentBytes:s.residentBytes}));}
    catch{throw new DOMException('Ink appearance source unavailable','AbortError');}
    if(!initial)throw new DOMException('Ink appearance source unavailable','AbortError');
    const epoch=initial.epoch,revision=initial.revision;
    const lock=this._inkLock??=new GpuExclusive3D();
    const lease=await lock.acquire('ink2d-capture',{signal});
    try{
      signal?.throwIfAborted();
      if(this._inkClosed||generation!==this._inkGeneration)
        throw new DOMException('Ink appearance capture stale','AbortError');
      if(this._inkMaterialBudgeted){
        const reserved=this._inkSim?.withInkRenderSource(s=>({epoch:s.epoch,revision:s.revision,residentBytes:s.residentBytes}));
        if(!reserved||reserved.epoch!==epoch||reserved.revision!==revision||reserved.residentBytes!==initial.materialResidentBytes)
          throw new DOMException('Ink material changed before capture reservation','AbortError');
      }
      if(this._inkState.pending||this._inkLegacyRequired)
        throw new DOMException('Ink appearance validation or fallback pending','InvalidStateError');
      if(this._inkState.effective&&(epoch!==this._inkState.epoch||revision!==this._inkState.revision))
        throw new DOMException('Ink appearance image stale','AbortError');
      const rgbaStaging=Math.ceil(this.bw*4/256)*256*this.bh;
      const captureResident=initial.materialResidentBytes+(this._inkField?.residentBytes??0)
        +this._inkRetired.reduce((bytes,owner)=>bytes+owner.residentBytes,0);
      const possibleM1Snapshot=initial.capacity*32+32832;
      checkRenderTargetBudget3D(captureResident,rgbaStaging+possibleM1Snapshot,
        {candidateBytes:32*1024*1024,transitionBytes:32*1024*1024});
      const result=await capture();signal?.throwIfAborted();
      // Terminal invalidation precedes borrowing the Sim, which may already be closed.
      if(this._inkClosed||generation!==this._inkGeneration)
        throw new DOMException('Ink appearance capture stale','AbortError');
      if(this._inkState.pending||this._inkLegacyRequired)
        throw new DOMException('Ink appearance validation or fallback pending','InvalidStateError');
      let source:{epoch:number;revision:number}|undefined;
      try{source=this._inkSim?.withInkRenderSource(s=>({epoch:s.epoch,revision:s.revision}));}
      catch{throw new DOMException('Ink appearance source unavailable','AbortError');}
      if(source?.epoch!==epoch||source?.revision!==revision)
        throw new DOMException('Ink appearance capture stale','AbortError');
      return result;
    }catch(error){
      signal?.throwIfAborted();
      if(this._inkClosed||generation!==this._inkGeneration)
        throw new DOMException('Ink appearance capture stale','AbortError');
      throw error;
    }finally{lock.release(lease);this._disposeRetiredInk();}
  }
  private _assertCaptureShade(shade:ShadeSnapshot2D):void {
    if(this._inkClosed||shade!==this._lastShade||shade.submission!==this._frameSubmission
      ||shade.generation!==this._inkGeneration||shade.allocationGeneration!==this._allocGen
      ||shade.width!==this.bw||shade.height!==this.bh||shade.bg!==this.bgShade
      ||(shade.owner&&(shade.owner!==this._inkField||shade.fieldRevision!==shade.owner.fieldRevision||!this._inkState.effective)))
      throw new DOMException('Capture image identity changed','AbortError');
    if(this._inkState.pending||this._inkLegacyRequired)
      throw new DOMException('Capture image validation pending','InvalidStateError');
  }
  /** Copy a newly acquired swapchain image in the same encoder as its settled final shade. */
  async captureFrameRgba(signal?:AbortSignal):Promise<FramePixels> {
    return await this.withInkCapture(async()=>{
      const shade=this._lastShade;
      if(!shade)throw new DOMException('No complete frame to capture','InvalidStateError');
      this._assertCaptureShade(shade);
      try{
        const pixels=await readGpuFrameRgba(this.device,shade.width,shade.height,this.format,encoder=>{
          this._assertCaptureShade(shade);
          const texture=this.headless?this.offTex!:this.ctx.getCurrentTexture();
          const pass=encoder.beginRenderPass({label:'capture-settled-shade',colorAttachments:[{
            view:texture.createView(),clearValue:{r:0.02,g:0.04,b:0.06,a:1},loadOp:'clear',storeOp:'store',
          }]});
          pass.setPipeline(shade.pipeline);pass.setBindGroup(0,shade.bg);
          if(shade.inkBg)pass.setBindGroup(1,shade.inkBg);
          pass.draw(4);pass.end();this.frameColorTex=texture;
          return texture;
        });
        signal?.throwIfAborted();this._assertCaptureShade(shade);
        return pixels;
      }catch(error){
        // Device teardown can reject mapping/getMappedRange before the post-map checks.
        signal?.throwIfAborted();this._assertCaptureShade(shade);
        throw error;
      }
    },signal);
  }
  async refreshInkDiagnostics():Promise<Uint32Array<ArrayBuffer>|undefined>{
    const owner=this._inkField;
    if(!owner||!this._inkState.pending||owner.fieldRevision===0||this._inkRefusal)return;
    const generation=this._inkGeneration;
    let epoch=owner.epoch,fieldRevision=owner.fieldRevision;
    let values:Uint32Array<ArrayBuffer>;
    try{
      const reading=owner.readDiagnostics();
      const identity=owner.diagnosticReadIdentity;
      if(identity){epoch=identity.epoch;fieldRevision=identity.fieldRevision;}
      values=await reading;
    }
    catch{
      if(this._inkClosed||this._inkField!==owner||generation!==this._inkGeneration)return;
      this._refuseInk('allocation',true);return;
    }
    if(this._inkField!==owner||generation!==this._inkGeneration||epoch!==owner.epoch||this._inkRefusal)return values;
    // A negative from this owner/epoch remains decisive even if newer frames exist.
    if(values[1]>0||values[2]>0)this._refuseInk('support',true);
    else if(values[8]>0||values[9]>0||values[10]>0)this._refuseInk('unresolved',true);
    else if(values[12]>0)this._refuseInk('support',true);
    else if(this._inkState.pending&&fieldRevision===owner.fieldRevision&&this._inkState.fieldRevision===fieldRevision){
      this._inkState={...this._inkState,effective:true,pending:false,reason:undefined};
    }
    return values;
  }
  canvas: HTMLCanvasElement;
  device: GPUDevice;
  ctx: GPUCanvasContext;
  format: GPUTextureFormat;
  lastErr: string | null = null;
  debug = false;
  ptR = 18.0;
  particleView = false;
  blurRange = 2.0;
  liquidFusion = 1.0;
  viewZoom = 1.0; viewCx = 0.0; viewCy = 0.0;
  viewPanX = 0.0; viewPanY = 0.0;
  blurIterations = 2;
  stretch = true;
  onLost: ((reason: string) => void) | null = null;
  headless = false;
  skipShadeDbg = false;
  _gpuProfiler: GpuPassProfiler;

  particleBuf!: GPUBuffer; paramsBuf!: GPUBuffer; obstacleBuf!: GPUBuffer;
  fxBuf!: GPUBuffer; bodyBuf!: GPUBuffer; lightBuf!: GPUBuffer; sampler!: GPUSampler;
  tileSamp!: GPUSampler; tileAlbedoTex!: GPUTexture; tileNormalTex!: GPUTexture;
  dirBufs!: Record<string, GPUBuffer>;

  pipeParticles!: GPURenderPipeline; pipeBlur!: GPURenderPipeline;
  pipeBright!: GPURenderPipeline; pipeShade!: GPURenderPipeline; pipeGi!: GPURenderPipeline;
  pipeWw!: GPURenderPipeline;
  bgParticles!: GPUBindGroup; bgShade!: GPUBindGroup; bgGi!: GPUBindGroup; bgWw!: GPUBindGroup;
  bgFieldBlurAB_H!: GPUBindGroup; bgFieldBlurBA_V!: GPUBindGroup;
  bgBright!: GPUBindGroup; bgBloomBlurAB_H!: GPUBindGroup; bgBloomBlurBA_V!: GPUBindGroup;
  extParticles: GPUBuffer | null = null;
  extBodies: GPUBuffer | null = null;
  extWw: GPUBuffer | null = null;
  extSolids: GPUBuffer | null = null;
  dummyWw!: GPUBuffer;
  solidBuf!: GPUBuffer;
  lightData: Float32Array<ArrayBuffer> | null = null;
  indirectBuf: GPUBuffer | null = null;
  softwareAdapter = false;
  giEnabled = false;
  giShift = 2;
  cssW = 0; cssH = 0; bw = 0; bh = 0; qw = 0; qh = 0;
  resolutionLimited = false;
  _allocating = false;
  _allocGen = 0;
  _u?: Float32Array<ArrayBuffer>;
  fieldA!: GPUTexture; fieldB!: GPUTexture; bloomA!: GPUTexture; bloomB!: GPUTexture; giTex!: GPUTexture;
  wwTex!: GPUTexture;
  fieldAView!: GPUTextureView; fieldBView!: GPUTextureView;
  bloomAView!: GPUTextureView; bloomBView!: GPUTextureView; giView!: GPUTextureView; wwView!: GPUTextureView;
  offTex: GPUTexture | null = null;
  frameColorTex: GPUTexture | null = null;

  static async create(canvas: HTMLCanvasElement, opts: {
    headless?: boolean;
    allowSoftware?: boolean;
    profileGpu?: boolean;
    signal?: AbortSignal;
  } = {}){
    opts.signal?.throwIfAborted();
    if (!navigator.gpu) throw new Error('WebGPU non disponible');
    const adapter = await navigator.gpu.requestAdapter();
    opts.signal?.throwIfAborted();
    if (!adapter) throw new Error('pas d\'adaptateur GPU');
    const info: GPUAdapterInfo = (adapter.info ?? {}) as GPUAdapterInfo;
    const softwareAdapter = isSoftwareAdapterInfo(info);
    if (softwareAdapter && !opts.allowSoftware) {
      throw new Error('adaptateur GPU logiciel ou non identifié bloqué par sécurité (?force pour passer outre)');
    }
    const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter, { timestampQuery: opts.profileGpu }));
    const abort = () => device.destroy();
    opts.signal?.addEventListener('abort', abort, { once: true });
    try {
      opts.signal?.throwIfAborted();
      const r = new Renderer(canvas, device);
      r.headless = !!opts.headless;
      r.softwareAdapter = softwareAdapter;
      await r.initPipelines(opts.signal);
      opts.signal?.throwIfAborted();
      (self as unknown as { __gpuAdapter?: GPUAdapter }).__gpuAdapter = adapter;
      return r;
    } catch (error) {
      device.destroy();
      throw error;
    } finally {
      opts.signal?.removeEventListener('abort', abort);
    }
  }
  constructor(canvas: HTMLCanvasElement, device: GPUDevice){
    this.canvas = canvas;
    this.device = device;
    this._gpuProfiler = new GpuPassProfiler(device, 32);
    this.ctx = canvas.getContext('webgpu') as GPUCanvasContext;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.lastErr = null;
    this.debug = false;
    this.ptR = 18.0;
    this.blurRange = 2.0;
    this.liquidFusion = 1.0;
    this.viewZoom = 1.0;
    this.viewCx = 0.0;
    this.viewCy = 0.0;
    this.viewPanX = 0.0;
    this.viewPanY = 0.0;
    this.blurIterations = 2;
    this.stretch = true;
    this.onLost = null;
    device.lost?.then(info => { if (this.onLost) this.onLost(info.reason || 'unknown'); });
    device.addEventListener('uncapturederror', e => {
      const msg = (e.error && e.error.message) || String(e.error || e);
      if (this._allocating && /out of (device )?memory|VK_ERROR_OUT_OF_DEVICE_MEMORY/i.test(msg)) return;
      this.lastErr = msg;
    });
    this.sampler = device.createSampler({
      magFilter: 'linear', minFilter: 'linear',
      addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge'
    });
    this.tileSamp = device.createSampler({
      magFilter: 'linear', minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: 'repeat', addressModeV: 'repeat'
    });
  }
  mkModule(code: string, name: string): GPUShaderModule {
    return this.device.createShaderModule({ code, label: 'render2d.' + name });
  }

  /**
   * Particules, paramètres, obstacles, effets, corps, solides, écume de
   * secours, lumières et directions de flou. Publiés après les scopes, hors
   * plafond 384/768.
   */
  async allocateOwnedBuffers(signal?: AbortSignal): Promise<void> {
    if (this.particleBuf && this.dirBufs?.bv) return;
    signal?.throwIfAborted();
    const device = this.device;
    const created: GPUBuffer[] = [];
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const uniform = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    const make = (size: number, usage: GPUBufferUsageFlags) => {
      const buffer = device.createBuffer({ size, usage });
      created.push(buffer);
      return buffer;
    };
    const owned = await checkedRenderTargetAllocation3D(device, () => {
      const particleBuf = make(MAX_PARTICLES * 16, storage);
      const paramsBuf = make(PARAMS_SIZE, uniform);
      const obstacleBuf = make(MAX_OBST * 16, storage);
      const fxBuf = make(FX_SIZE, uniform);
      const bodyBuf = make(4 * 8 * 16, storage);
      const solidBuf = make(MAX_SOLID2 * 16, storage);
      const dummyWw = make(16, storage);
      device.queue.writeBuffer(dummyWw, 0, new Float32Array(4));
      const lightBuf = make(MAX_LIGHTS * LIGHT_BYTES, storage);
      device.queue.writeBuffer(lightBuf, 0, new Float32Array(MAX_LIGHTS * LIGHT_STRIDE));
      const dirBufs: Record<string, GPUBuffer> = {};
      for (const name of ['fh', 'fv', 'bh', 'bv']) dirBufs[name] = make(16, uniform);
      return { particleBuf, paramsBuf, obstacleBuf, fxBuf, bodyBuf, solidBuf, dummyWw, lightBuf, dirBufs };
    }, () => { for (const buffer of created) buffer.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) {
      for (const buffer of created) buffer.destroy();
      throw error;
    }
    this.particleBuf = owned.particleBuf;
    this.paramsBuf = owned.paramsBuf;
    this.obstacleBuf = owned.obstacleBuf;
    this.fxBuf = owned.fxBuf;
    this.bodyBuf = owned.bodyBuf;
    this.solidBuf = owned.solidBuf;
    this.dummyWw = owned.dummyWw;
    this.lightBuf = owned.lightBuf;
    this.dirBufs = owned.dirBufs;
  }

  /** Albedo et normales du carrelage. Publiés après les scopes, hors plafond 384/768. */
  async allocateTileTextures(signal?: AbortSignal): Promise<void> {
    if (this.tileAlbedoTex && this.tileNormalTex) return;
    signal?.throwIfAborted();
    const device = this.device;
    const maps = generateTileMaps();
    const created: GPUTexture[] = [];
    const owned = await checkedRenderTargetAllocation3D(device, () => {
      const albedo = uploadTileTexture(device, maps.albedo, maps.size);
      created.push(albedo);
      const normal = uploadTileTexture(device, maps.normal, maps.size, 'rgba8unorm', true);
      created.push(normal);
      return { albedo, normal };
    }, () => { for (const texture of created) texture.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) {
      for (const texture of created) texture.destroy();
      throw error;
    }
    this.tileAlbedoTex = owned.albedo;
    this.tileNormalTex = owned.normal;
  }

  async initPipelines(signal?: AbortSignal): Promise<void> {
    await this._gpuProfiler.allocate(signal);
    await configureCanvasSwapchain(this.device, this.ctx, [{
      device: this.device,
      format: this.format,
      alphaMode: 'opaque',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    }], signal);
    const d = this.device;
    const mods = {
      particles: this.mkModule(particlesProgram, 'particles'),
      ww: this.mkModule(wwProgram, 'ww'),
      blur: this.mkModule(blurProgram(4), 'blur'),
      bright: this.mkModule(brightProgram, 'bright'),
      shade: this.mkModule(shadeProgram, 'shade'),
      gi: this.mkModule(giProgram, 'gi')
    };
    const errs = [];
    for (const [name, mod] of Object.entries(mods)){
      const info = await mod.getCompilationInfo();
      signal?.throwIfAborted();
      for (const msg of info.messages){
        if (msg.type === 'error') errs.push(name+': '+msg.lineNum+':'+msg.linePos+' '+msg.message);
      }
    }
    if (errs.length) throw new Error(errs.join('\n'));
    await this.allocateOwnedBuffers(signal);
    await this.allocateTileTextures(signal);

    const L_particles = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } }
      ]
    });
    const L_blur = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }
      ]
    });
    const L_tex = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }
      ]
    });
    const L_shade = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 7, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
        { binding: 8, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 9, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 10, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
        { binding: 11, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 12, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 13, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 14, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } }
      ]
    });
    const L_gi = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } }
      ]
    });

    const mkPipe = async (mod: GPUShaderModule, layout: GPUBindGroupLayout, targets: GPUColorTargetState[], topology: GPUPrimitiveTopology) => {
      signal?.throwIfAborted();
      try {
        // Module validation is not backend pipeline compilation. Await it here
        // so a renderer failure cannot masquerade as a later solver failure.
        const pipeline = await d.createRenderPipelineAsync({
          label: mod.label,
          layout: d.createPipelineLayout({ bindGroupLayouts: [layout] }),
          vertex: { module: mod, entryPoint: 'vs' },
          fragment: { module: mod, entryPoint: 'fs', targets },
          primitive: { topology }
        });
        signal?.throwIfAborted();
        return pipeline;
      } catch (error) {
        if (signal?.aborted) throw error;
        throw new Error('Compilation ' + mod.label + ' : ' + (error instanceof Error ? error.message : String(error)));
      }
    };
    const blendAdd: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
    };
    this.pipeParticles = await mkPipe(mods.particles, L_particles,
      [{ format: FIELD_FORMAT, blend: blendAdd }], 'triangle-list');
    this.pipeWw = await mkPipe(mods.ww, L_particles,
      [{ format: FIELD_FORMAT, blend: blendAdd }], 'triangle-list');
    this.pipeBlur = await mkPipe(mods.blur, L_blur,
      [{ format: FIELD_FORMAT }], 'triangle-strip');
    this.pipeBright = await mkPipe(mods.bright, L_tex,
      [{ format: FIELD_FORMAT }], 'triangle-strip');
    this.pipeShade = await mkPipe(mods.shade, L_shade,
      [{ format: this.format }], 'triangle-strip');
    this.pipeGi = await mkPipe(mods.gi, L_gi,
      [{ format: FIELD_FORMAT }], 'triangle-strip');

    this.bgParticles = d.createBindGroup({
      layout: L_particles,
      entries: [
        { binding: 0, resource: { buffer: this.particleBuf } },
        { binding: 1, resource: { buffer: this.paramsBuf } }
      ]
    });
    this.bgWw = d.createBindGroup({
      layout: L_particles,
      entries: [
        { binding: 0, resource: { buffer: this.dummyWw } },
        { binding: 1, resource: { buffer: this.paramsBuf } }
      ]
    });
  }
  mkTex(w: number, h: number, copySrc = false): GPUTexture {
    let usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    if (copySrc) usage |= GPUTextureUsage.COPY_SRC;
    return this.device.createTexture({
      size: [w, h],
      format: FIELD_FORMAT,
      usage
    });
  }

  _destroyFieldTextures(): void {
    for (const t of [this.fieldA, this.fieldB, this.bloomA, this.bloomB, this.giTex, this.wwTex, this.offTex]) {
      try { t?.destroy(); } catch { /* already invalid */ }
    }
    this.fieldA = undefined as unknown as GPUTexture;
    this.fieldB = undefined as unknown as GPUTexture;
    this.bloomA = undefined as unknown as GPUTexture;
    this.bloomB = undefined as unknown as GPUTexture;
    this.giTex = undefined as unknown as GPUTexture;
    this.wwTex = undefined as unknown as GPUTexture;
    this.offTex = null;
  }

  _bindFieldTargets(bw: number, bh: number, qw: number, qh: number): void {
    const d = this.device;
    const wbuf = (name: string, x: number, y: number) => d.queue.writeBuffer(this.dirBufs[name], 0, new Float32Array([x, y, 0, 0]));
    wbuf('fh', 1 / bw, 0); wbuf('fv', 0, 1 / bh);
    wbuf('bh', 1 / qw, 0); wbuf('bv', 0, 1 / qh);
    this.bgFieldBlurAB_H = d.createBindGroup({ layout: this.pipeBlur.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: this.fieldAView },
        { binding: 2, resource: { buffer: this.paramsBuf } },
        { binding: 3, resource: { buffer: this.dirBufs.fh } }
      ]});
    this.bgFieldBlurBA_V = d.createBindGroup({ layout: this.pipeBlur.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: this.fieldBView },
        { binding: 2, resource: { buffer: this.paramsBuf } },
        { binding: 3, resource: { buffer: this.dirBufs.fv } }
      ]});
    this.bgBright = d.createBindGroup({ layout: this.pipeBright.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: this.fieldAView },
        { binding: 2, resource: { buffer: this.paramsBuf } }
      ]});
    this.bgBloomBlurAB_H = d.createBindGroup({ layout: this.pipeBlur.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: this.bloomAView },
        { binding: 2, resource: { buffer: this.paramsBuf } },
        { binding: 3, resource: { buffer: this.dirBufs.bh } }
      ]});
    this.bgBloomBlurBA_V = d.createBindGroup({ layout: this.pipeBlur.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: this.bloomBView },
        { binding: 2, resource: { buffer: this.paramsBuf } },
        { binding: 3, resource: { buffer: this.dirBufs.bv } }
      ]});
    this._rebuildShadeBg();
    this._rebuildGiBg();
  }

  async _tryAllocTargets(bw: number, bh: number): Promise<boolean> {
    this._destroyFieldTextures();
    const qw = Math.max(4, bw >> 2), qh = Math.max(4, bh >> 2);
    const gw = Math.max(4, bw >> this.giShift), gh = Math.max(4, bh >> this.giShift);
    this._allocating = true;
    this.device.pushErrorScope('out-of-memory');
    this.device.pushErrorScope('validation');
    try {
      this.fieldA = this.mkTex(bw, bh, true);
      this.fieldB = this.mkTex(bw, bh, false);
      this.wwTex = this.mkTex(qw, qh, false);
      this.bloomA = this.mkTex(qw, qh, false);
      this.bloomB = this.mkTex(qw, qh, false);
      this.giTex = this.mkTex(gw, gh, false);
      if (this.headless){
        this.offTex = this.device.createTexture({
          size: [bw, bh], format: this.format,
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC
        });
      }
      this.fieldAView = this.fieldA.createView();
      this.fieldBView = this.fieldB.createView();
      this.wwView = this.wwTex.createView();
      this.bloomAView = this.bloomA.createView();
      this.bloomBView = this.bloomB.createView();
      this.giView = this.giTex.createView();
    } catch {
      this._destroyFieldTextures();
    }
    const val = await this.device.popErrorScope();
    const oom = await this.device.popErrorScope();
    this._allocating = false;
    if (val || oom || !this.fieldA || !this.wwTex) {
      this._destroyFieldTextures();
      this.lastErr = (oom || val)?.message || 'GPU: mémoire insuffisante (textures 2D)';
      return false;
    }
    this.qw = qw; this.qh = qh;
    return true;
  }

  async resize(cssW: number, cssH: number, dpr: number): Promise<void> {
    if(!this._inkState.requested){await this._resizeWater(cssW,cssH,dpr);return;}
    // Keep the captured texture and field alive through its mapping, then reconfigure.
    const lock=this._inkLock??=new GpuExclusive3D();
    const lease=await lock.acquire('ink2d-viewport-resize');
    try{await this._resizeWater(cssW,cssH,dpr);}finally{lock.release(lease);this._disposeRetiredInk();}
    await this.prepareInkAppearance();
  }
  private async _resizeWater(cssW: number, cssH: number, dpr: number): Promise<void> {
    const fitted = fitRenderSize(
      cssW,
      cssH,
      dpr,
      this.device.limits.maxTextureDimension2D,
      RENDER_PIXEL_BUDGET_2D
    );
    if (this.bw === fitted.width && this.bh === fitted.height && this.fieldA) {
      this.cssW = fitted.cssWidth; this.cssH = fitted.cssHeight;
      this.resolutionLimited = fitted.limited;
      return;
    }
    const gen = ++this._allocGen;
    try { await this.device.queue.onSubmittedWorkDone(); } catch { /* device lost */ }
    if (gen !== this._allocGen) return;

    let w = fitted.width, h = fitted.height;
    for (let attempt = 0; attempt < 4; attempt++) {
      const ok = await this._tryAllocTargets(w, h);
      if (gen !== this._allocGen) return;
      if (ok) {
        this.cssW = fitted.cssWidth; this.cssH = fitted.cssHeight;
        this.bw = w; this.bh = h;
        this.canvas.width = w; this.canvas.height = h;
        this.resolutionLimited = fitted.limited || attempt > 0;
        if (this.lastErr && /out of (device )?memory|VK_ERROR_OUT_OF_DEVICE_MEMORY|textures 2D/i.test(this.lastErr)) {
          this.lastErr = null;
        }
        this._bindFieldTargets(w, h, this.qw, this.qh);
        return;
      }
      w = Math.max(8, Math.floor(w * 0.65));
      h = Math.max(8, Math.floor(h * 0.65));
    }
  }

  rebuildGiTarget(): void {
    if (this.bw < 8 || this.bh < 8 || !this.fieldA) return;
    const gw = Math.max(4, this.bw >> this.giShift);
    const gh = Math.max(4, this.bh >> this.giShift);
    this.giTex?.destroy();
    this.giTex = this.mkTex(gw, gh, false);
    this.giView = this.giTex.createView();
    if (this.pipeGi) this._rebuildGiBg();
    if (this.pipeShade && this.fieldAView) this._rebuildShadeBg();
  }

  setGi(enabled: boolean, quality = 1): void {
    this.giEnabled = enabled;
    const q = quality <= 0 ? 0 : quality >= 2 ? 2 : 1;
    const shift = q === 0 ? 3 : q === 2 ? 1 : 2;
    if (shift !== this.giShift){
      this.giShift = shift;
      this.rebuildGiTarget();
    }
  }

  _rebuildGiBg(): void {
    if (!this.pipeGi || !this.fieldAView || !this.giTex) return;
    this.bgGi = this.device.createBindGroup({
      layout: this.pipeGi.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: this.fieldAView },
        { binding: 2, resource: { buffer: this.paramsBuf } },
        { binding: 3, resource: { buffer: this.fxBuf } },
        { binding: 4, resource: { buffer: this.obstacleBuf } }
      ]
    });
  }
  attachSimBuffers({ particles, bodies, indirect, ww, solids }: { particles?: GPUBuffer; bodies?: GPUBuffer; indirect?: GPUBuffer; ww?: GPUBuffer; solids?: GPUBuffer }): void {
    this.extParticles = particles || null;
    this.extBodies = bodies || null;
    this.extWw = ww || null;
    this.extSolids = solids || null;
    this.indirectBuf = indirect || null;
    const d = this.device;
    if (this.extParticles){
      this.bgParticles = d.createBindGroup({
        layout: this.pipeParticles.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.extParticles } },
          { binding: 1, resource: { buffer: this.paramsBuf } }
        ]
      });
    }
    this.bgWw = d.createBindGroup({
      layout: this.pipeWw.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.extWw || this.dummyWw } },
        { binding: 1, resource: { buffer: this.paramsBuf } }
      ]
    });
    if (this.bgShade) this._rebuildShadeBg();
  }

  _rebuildShadeBg(): void {
    if (!this.fieldAView || !this.wwView || !this.giView) return;
    this.bgShade = this.device.createBindGroup({ layout: this.pipeShade.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: this.fieldAView },
        { binding: 2, resource: { buffer: this.paramsBuf } },
        { binding: 3, resource: this.sampler },
        { binding: 4, resource: this.bloomAView },
        { binding: 5, resource: { buffer: this.obstacleBuf } },
        { binding: 6, resource: { buffer: this.fxBuf } },
        { binding: 7, resource: { buffer: this.extBodies || this.bodyBuf } },
        { binding: 8, resource: this.giView },
        { binding: 9, resource: this.wwView },
        { binding: 10, resource: { buffer: this.lightBuf } },
        { binding: 11, resource: this.tileSamp },
        { binding: 12, resource: this.tileAlbedoTex.createView() },
        { binding: 13, resource: this.tileNormalTex.createView() },
        { binding: 14, resource: { buffer: this.extSolids || this.solidBuf } }
      ]});
  }

  frame(data: Float32Array<ArrayBuffer> | null, count: number, time: number, iso: number, _mouse: unknown, maxPass = 99, obst: Float32Array<ArrayBuffer> | null = null, obstN = 0, fx: Float32Array<ArrayBuffer> | null = null, geo: Float32Array<ArrayBuffer> | null = null, bodies: Float32Array<ArrayBuffer> | null = null, bodyN = 0, solids: Float32Array<ArrayBuffer> | null = null): void {
    if(this._inkState.requested){
      if(this._inkLock?.busy)return;
      const owner=this._inkField;
      if(this._inkRefusal||(owner&&owner.layout.renderWidth!==this.bw)){
        const previous=this._inkState.reason;
        this._refuseInk(this._inkRefusal??(previous==='budget'||previous==='allocation'?previous:'stale'),true);
      }else if(this._inkSim&&owner){
        const unsupportedGeometry=bodyN>0;
        const az=fx?((fx[FX_SLOT.lightAz]%360)+360)%360:0;
        const unsupportedLighting=!fx||this.giEnabled||fx[FX_SLOT.giMode]>0.5||fx[FX_SLOT.lightN]>0||fx[FX_SLOT.spotMode]>0.5
          ||fx[FX_SLOT.lightSolo]>0.5||Math.abs(fx[FX_SLOT.lightEl])>0.0001||Math.abs(az-270)>0.0001;
        if(unsupportedGeometry||unsupportedLighting){
          this._refuseInk(unsupportedGeometry?'unsupported-geometry':'unsupported-lighting');
        }else{
          const primitives:InkSolid2D[]=[];
          if(obst)for(let i=0;i<obstN;i++)if(obst[i*4+2]>0)primitives.push({kind:'circle',x:obst[i*4],y:obst[i*4+1],radius:obst[i*4+2]});
          const g=geo;
          if(g&&g[0]>0.5){
            const left=g[1],right=g[2],top=g[3],floor=g[4],wall=9;
            primitives.push({kind:'aabb',minX:left-wall,minY:top,maxX:left,maxY:floor},
              {kind:'aabb',minX:right,minY:top,maxX:right+wall,maxY:floor});
            if(g[7]>0.5){
              primitives.push({kind:'aabb',minX:left-wall,minY:floor,maxX:g[5]-g[6],maxY:floor+wall},
                {kind:'aabb',minX:g[5]+g[6],minY:floor,maxX:right+wall,maxY:floor+wall});
            }else primitives.push({kind:'aabb',minX:left-wall,minY:floor,maxX:right+wall,maxY:floor+wall});
          }
          try{this._inkSim.withInkRenderSource(source=>{
            if(source.width!==owner.options.width||source.height!==owner.options.height||source.capacity!==owner.options.capacity){
              const previous=this._inkState.reason;
              this._refuseInk(previous==='budget'||previous==='allocation'?previous:'stale',true);
              this._frameWater(data,count,time,iso,_mouse,maxPass,obst,obstN,fx,geo,bodies,bodyN,solids);
              return;
            }
            this._frameInkSource={source,primitives};
            this._frameWater(data,count,time,iso,_mouse,maxPass,obst,obstN,fx,geo,bodies,bodyN,solids);
          });}catch{
            this._frameInkSource=undefined;
            this._refuseInk(this._inkRefusal??'stale');
            this._frameWater(data,count,time,iso,_mouse,maxPass,obst,obstN,fx,geo,bodies,bodyN,solids);
          }finally{this._frameInkSource=undefined;}
          return;
        }
      }
    }
    this._frameWater(data,count,time,iso,_mouse,maxPass,obst,obstN,fx,geo,bodies,bodyN,solids);
  }
  private _frameInkSource?:{source:import('./inkField2d').InkSource2D;primitives:InkSolid2D[]};
  private _frameWater(data: Float32Array<ArrayBuffer> | null, count: number, time: number, iso: number, _mouse: unknown, maxPass = 99, obst: Float32Array<ArrayBuffer> | null = null, obstN = 0, fx: Float32Array<ArrayBuffer> | null = null, geo: Float32Array<ArrayBuffer> | null = null, bodies: Float32Array<ArrayBuffer> | null = null, bodyN = 0, solids: Float32Array<ArrayBuffer> | null = null):void {
    if (!this.fieldA || !this.fieldAView || !this.wwView) return;
    const d = this.device;
    const nDraw = Math.min(Math.max(count | 0, 0), MAX_PARTICLES);
    if (!this.extParticles && data) d.queue.writeBuffer(this.particleBuf, 0, data, 0, nDraw * 4);
    if (obst) d.queue.writeBuffer(this.obstacleBuf, 0, obst.subarray(0, MAX_OBST * 4));
    if (fx) d.queue.writeBuffer(this.fxBuf, 0, fx);
    if (this.lightData) d.queue.writeBuffer(this.lightBuf, 0, this.lightData);
    if (bodies && !this.extBodies) d.queue.writeBuffer(this.bodyBuf, 0, bodies);
    if (solids && !this.extSolids) d.queue.writeBuffer(this.solidBuf, 0, solids);
    const g = geo || new Float32Array(8);
    // uniforms réécrits en place — aucune allocation par frame
    const u = this._u || (this._u = new Float32Array(PARAMS_SIZE / 4));
    u[0] = this.cssW; u[1] = this.cssH;
    u[2] = 1 / this.bw; u[3] = 1 / this.bh;
    u[4] = iso; u[5] = time; u[6] = this.particleView ? 5.5 : liquidPointRadius2D(this.ptR, this.liquidFusion);
    u[7] = liquidBlurRange2D(this.blurRange, this.liquidFusion);
    u[8] = obstN; u[9] = this.particleView ? -1 : this.stretch ? 1 : 0;
    for (let k = 0; k < 8; k++) u[10 + k] = g[k];
    u[18] = this.viewZoom; u[19] = this.viewCx; u[20] = this.viewCy; u[21] = bodyN;
    u[22] = this.viewPanX; u[23] = this.viewPanY;
    d.queue.writeBuffer(this.paramsBuf, 0, u);

    const enc = d.createCommandEncoder();
    const ink=this._frameInkSource;
    if(ink&&this._inkField){
      this._inkField.encode(enc,ink.source,{solids:ink.primitives,viewCx:this.viewCx,viewZoom:this.viewZoom,
        viewPanX:this.viewPanX,cssWidth:this.cssW,diagnosticMode:this.inkDiagnosticMode});
      this._inkState={...this._inkState,effective:false,pending:true,reason:undefined,epoch:this._inkField.epoch,revision:this._inkField.revision,
        fieldRevision:this._inkField.fieldRevision,physicalRevision:this._inkField.physicalRevision,geometryRevision:this._inkField.geometryRevision};
    }
    this._gpuProfiler.beginFrame();
    const pass = (name: string, colorView: GPUTextureView, loadValue: GPUColor, pipe: GPURenderPipeline, bg: GPUBindGroup, drawArgs: number[]) => {
      const p = enc.beginRenderPass(this._gpuProfiler.renderPassDescriptor(name, {
        colorAttachments: [{
          view: colorView,
          clearValue: loadValue,
          loadOp: 'clear',
          storeOp: 'store'
        }]
      }));
      p.setPipeline(pipe);
      p.setBindGroup(0, bg);
      if (drawArgs.length === 2) p.draw(drawArgs[0], drawArgs[1]);
      else p.draw(drawArgs[0]);
      p.end();
    };

    let pi = 0;
    if (++pi <= maxPass){
      const pView = this.fieldAView;
      const pClear = { r:0,g:0,b:0,a:0 };
      const p = enc.beginRenderPass(this._gpuProfiler.renderPassDescriptor('particles', {
        colorAttachments: [{ view: pView, clearValue: pClear, loadOp: 'clear', storeOp: 'store' }]
      }));
      p.setPipeline(this.pipeParticles);
      p.setBindGroup(0, this.bgParticles);
      if (this.indirectBuf) p.drawIndirect(this.indirectBuf, 0);
      else p.draw(6, nDraw);
      p.end();
    }
    if (++pi <= maxPass && this.bgWw && this.wwView){
      const p = enc.beginRenderPass(this._gpuProfiler.renderPassDescriptor('whitewater', {
        colorAttachments: [{
          view: this.wwView,
          clearValue: { r:0, g:0, b:0, a:0 },
          loadOp: 'clear', storeOp: 'store'
        }]
      }));
      p.setPipeline(this.pipeWw);
      p.setBindGroup(0, this.bgWw);
      if (this.extWw) p.draw(6, CAP_WW_MAX);
      p.end();
    }
    const blurN = Math.min(Math.max(this.blurIterations | 0, 0), MAX_BLUR_PASSES);
    for (let it = 0; it < blurN; it++){
      if (++pi <= maxPass) pass('fieldBlurH', this.fieldBView, { r:0,g:0,b:0,a:0 }, this.pipeBlur, this.bgFieldBlurAB_H, [4]);
      if (++pi <= maxPass) pass('fieldBlurV', this.fieldAView, { r:0,g:0,b:0,a:0 }, this.pipeBlur, this.bgFieldBlurBA_V, [4]);
    }
    if (this.giEnabled && this.bgGi && ++pi <= maxPass) pass('gi', this.giView, { r:0,g:0,b:0,a:0 }, this.pipeGi, this.bgGi, [4]);
    if (++pi <= maxPass) pass('bloomBright', this.bloomAView, { r:0,g:0,b:0,a:0 }, this.pipeBright, this.bgBright, [4]);
    if (++pi <= maxPass) pass('bloomBlurH', this.bloomBView, { r:0,g:0,b:0,a:0 }, this.pipeBlur, this.bgBloomBlurAB_H, [4]);
    if (++pi <= maxPass) pass('bloomBlurV', this.bloomAView, { r:0,g:0,b:0,a:0 }, this.pipeBlur, this.bgBloomBlurBA_V, [4]);

    pi++;
    let shade:ShadeSnapshot2D|undefined;
    if (pi <= maxPass){
      const colorTex = this.headless ? this.offTex! : this.ctx.getCurrentTexture();
      this.frameColorTex = colorTex;
      const cv = colorTex.createView();
      const p = enc.beginRenderPass(this._gpuProfiler.renderPassDescriptor('shade', {
        colorAttachments: [{
          view: cv,
          clearValue: { r: 0.02, g: 0.04, b: 0.06, a: 1 },
          loadOp: 'clear',
          storeOp: 'store'
        }]
      }));
      shade={submission:0,generation:this._inkGeneration,allocationGeneration:this._allocGen,width:this.bw,height:this.bh,
        bg:this.bgShade,pipeline:ink&&this._inkPipe?this._inkPipe:this.pipeShade,
        inkBg:ink?this._inkBg:undefined,owner:ink?this._inkField:undefined,fieldRevision:ink?this._inkField!.fieldRevision:0};
      p.setPipeline(shade.pipeline);
      p.setBindGroup(0, this.bgShade);
      if(ink&&this._inkBg)p.setBindGroup(1,this._inkBg);
      p.draw(4);
      p.end();
    }

    this._gpuProfiler.resolve(enc);
    if (this.debug) d.pushErrorScope('validation');
    d.queue.submit([enc.finish()]);
    this._frameSubmission++;
    if(shade){shade.submission=this._frameSubmission;this._lastShade=shade;}
    if(!ink&&maxPass>=99)this._inkLegacyRequired=false;
    if (this.debug){
      d.popErrorScope().then(info => {
        if (info && !this.lastErr) this.lastErr = 'scope: ' + info.message;
      }).catch(()=>{});
    }
  }

  get gpuTimestampSupported(): boolean { return this._gpuProfiler.supported; }

  readGpuProfile(): Promise<GpuPassTiming[] | null> {
    return this._gpuProfiler.read();
  }

  async debugReadback(mark?: (m: string) => void){
    const d = this.device;
    const w = 64, h = 40;
    if (mark) mark('RB0');
    const tex = d.createTexture({
      size: [w, h], format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC
    });
    const outBuf = d.createBuffer({ size: 256 * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const fldBuf = d.createBuffer({ size: 256 * this.bh, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    const enc = d.createCommandEncoder();
    if (!this.skipShadeDbg){
      const p = enc.beginRenderPass({
        colorAttachments: [{
          view: tex.createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear', storeOp: 'store'
        }]
      });
      p.setPipeline(this.pipeShade);
      p.setBindGroup(0, this.bgShade);
      p.draw(4);
      p.end();
      d.queue.submit([enc.finish()]);
    }
    const enc2 = d.createCommandEncoder();
    enc2.copyTextureToBuffer(
      { texture: tex },
      { buffer: outBuf, bytesPerRow: 256, rowsPerImage: h },
      [w, h]
    );
    enc2.copyTextureToBuffer(
      { texture: this.fieldA, origin: { x: this.bw >> 1, y: 0, z: 0 } },
      { buffer: fldBuf, bytesPerRow: 256, rowsPerImage: this.bh },
      [1, this.bh]
    );
    d.queue.submit([enc2.finish()]);
    if (mark) mark('RB1');
    let wdOk = false;
    try {
      wdOk = await Promise.race<boolean>([
        d.queue.onSubmittedWorkDone().then(() => true),
        new Promise(r => setTimeout(() => r(false), 4000))
      ]);
    } catch { wdOk = false; }
    if (mark) mark('RB1b:' + (wdOk ? 'workDone' : 'wd-TIMEOUT'));
    if (!wdOk){
      tex.destroy(); outBuf.destroy(); fldBuf.destroy();
      return { err: 'workdone-timeout', lastErr: this.lastErr || null };
    }

    const mapT = (buf: GPUBuffer, tag: string) => Promise.race<string | undefined>([
      buf.mapAsync(GPUMapMode.READ),
      new Promise((_, rej) => setTimeout(() => rej(new Error(tag + ' map-timeout')), 6000))
    ]).catch((e: unknown) => { if (mark) mark('MAPFAIL ' + (e instanceof Error ? e.message : String(e))); return 'fail'; });
    const m1 = await mapT(outBuf, 'out');
    const m2 = await mapT(fldBuf, 'fld');
    if (m1 === 'fail' && m2 === 'fail'){
      tex.destroy(); outBuf.destroy(); fldBuf.destroy();
      return { err: 'map-timeout', lastErr: this.lastErr || null };
    }
    if (mark) mark('RB2');
    const odat = (m1 === 'fail') ? null : new Uint8Array(outBuf.getMappedRange());
    let nonBlack = 0, rS = 0, gS = 0, bS = 0, maxC = 0;
    if (odat){
      for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++){
        const o = y * 256 + x * 4;
        rS += odat[o]; gS += odat[o+1]; bS += odat[o+2];
        if (odat[o] > maxC) maxC = odat[o];
        if (odat[o+1] > maxC) maxC = odat[o+1];
        if (odat[o+2] > maxC) maxC = odat[o+2];
        if (odat[o] > 12 || odat[o+1] > 12 || odat[o+2] > 12) nonBlack++;
      }
    }
    const fdat = (m2 === 'fail') ? null : new DataView(fldBuf.getMappedRange());
    const h2f = (u: number) => {
      const s = (u & 0x8000) ? -1 : 1, e = (u >> 10) & 31, m = u & 1023;
      if (e === 0) return s * Math.pow(2, -14) * (m / 1024);
      if (e === 31) return s * Infinity;
      return s * (1 + m / 1024) * Math.pow(2, e - 15);
    };
    let maxD = 0, rowMaxD = -1;
    if (fdat){
      for (let r = 0; r < this.bh; r++){
        const dv = h2f(fdat.getUint16(r * 256, true));
        if (dv > maxD){ maxD = dv; rowMaxD = r; }
      }
    }
    try { outBuf.unmap(); } catch {}
    try { fldBuf.unmap(); } catch {}
    tex.destroy(); outBuf.destroy(); fldBuf.destroy();
    return {
      shade: odat ? { nonBlack, total: w * h, avg: [(rS/(w*h))|0, (gS/(w*h))|0, (bS/(w*h))|0], maxC } : null,
      field: fdat ? { maxD: +maxD.toFixed(3), rowMaxD, bh: this.bh } : null,
      lastErr: this.lastErr || null
    };
  }

  async snapshotDataUrl(scale = 0.5): Promise<string> {
    const d = this.device;
    if (!this.headless || !this.offTex){
      throw new Error('snapshotDataUrl nécessite le mode headless (?selftest)');
    }
    const src = this.offTex;
    const w = this.bw, h = this.bh;
    const bytesPerRow = Math.ceil((w * 4) / 256) * 256;
    const buf = d.createBuffer({ size: bytesPerRow * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = d.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: src }, { buffer: buf, bytesPerRow, rowsPerImage: h }, [w, h]);
    d.queue.submit([enc.finish()]);
    await d.queue.onSubmittedWorkDone();
    await buf.mapAsync(GPUMapMode.READ);
    const raw = new Uint8Array(buf.getMappedRange());
    const tw = Math.max(1, Math.round(w * scale)), th = Math.max(1, Math.round(h * scale));
    const cnv = document.createElement('canvas');
    cnv.width = tw; cnv.height = th;
    const c2 = cnv.getContext('2d')!;
    const img = c2.createImageData(tw, th);
    const isBGRA = this.format === 'bgra8unorm';
    for (let y = 0; y < th; y++){
      const sy = Math.min(h - 1, Math.round((y + 0.5) / th * h));
      for (let x = 0; x < tw; x++){
        const sx = Math.min(w - 1, Math.round((x + 0.5) / tw * w));
        const so = sy * bytesPerRow + sx * 4;
        const dof = y * tw * 4 + x * 4;
        img.data[dof]     = isBGRA ? raw[so + 2] : raw[so];
        img.data[dof + 1] = raw[so + 1];
        img.data[dof + 2] = isBGRA ? raw[so] : raw[so + 2];
        img.data[dof + 3] = 255;
      }
    }
    c2.putImageData(img, 0, 0);
    buf.unmap(); buf.destroy();
    return cnv.toDataURL('image/png');
  }
}
