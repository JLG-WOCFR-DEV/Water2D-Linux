import { diffusionCoefficient, diffusionTankSolids, validDiffusionSolids, offInkDiffusionStatus, preflightInkDiffusion, type InkDiffusionBudgetContext, type InkDiffusionPreflight, type InkDiffusionStatus } from './inkDiffusion2d';
import {
  SIMPARAMS_SIZE, MAX_OBST,
  kGridCount, kGridScan, kGridScatter,
  kPredict, kLambda, kDeltaCalc, kDeltaApply, kFinalize,
  kVelSave, kCurl, kVCCCalc, kXsphCalc, kVCCApply,
  kBodyAccum, kBodiesInt, kBodyPush,
  kRockAccum2, kRockInt2,
  kAliveScan, kCompactA, kCompactB,
  kRenderPack, kWwEmit, kWwStep, kWwBody2, kWwRock2, kWwCluster2,
  kSolid2Predict, kSolid2Collide, kShapeMatch2, kSolid2Push
} from './wgslComp';
import { TUNE, type Body2D } from './sim';
import { MAX_SOLID2, SHAPE_STIFF, SOLID2_PER, restOffsets2 } from './shapeMatch';
import { createUniformViews, writeSim2DU32, type UniformViews } from './gpuParams';
import { CAP2D_MAX, CAP_WW_MAX, MAX_BODIES, MAX_ROCKS, fitGrid2D, gpuDeviceDescriptor } from './renderSafety';
import { mappedFloat32, type PhysicalState } from './benchmark';
import { GpuPassProfiler, type GpuPassTiming } from './gpuProfiler';
import { checkedRenderTargetAllocation3D } from './renderTargetAllocation3d';
import { planJacobiProjection, planSim2DPasses } from './simPassPlan';
import { MaterialError, equalInkProfile, nextMaterialEpoch, validateInkProfile, type InkCommand, type InkProfile, type MaterialResult } from './fluidMaterial';
import { MaterialBusyError, PassiveInkGpu } from './fluidMaterialGpu';
import type { MaterialSnapshotV1 } from './fluidMaterialSnapshot';

export const S = 11;
const HRAD = 26;
const MARGIN = 4;
const CAP = CAP2D_MAX;
const BODY_BYTES = MAX_BODIES * 8 * 4;
export { TUNE };

const WG = 64;

export interface GPPipe { layout: GPUBindGroupLayout; pipe: GPUComputePipeline; }
type F32 = Float32Array<ArrayBuffer>;
type U32 = Uint32Array<ArrayBuffer>;

export class SimGPU {
  private ink?: PassiveInkGpu;
  private inkActivating = false;
  private inkClosed = false;
  private materialEpoch = nextMaterialEpoch();
  private simulatedSeconds = 0;
  private pollPromise?: Promise<void>;
  private legacyReads = new Set<Promise<unknown>>();
  private trackLegacyRead<T>(promise: Promise<T>): Promise<T> {
    this.legacyReads.add(promise);
    void promise.finally(() => this.legacyReads.delete(promise)).catch(() => {});
    return promise;
  }
  get materialBusy(): boolean { return this.inkActivating || !!this.ink?.busy; }
  get materialEnabled(): boolean { return !!this.ink; }
  get inkMaterialResidentBytes():number{return this.ink?.residentBytes??0;}
  get materialNeedsFlush(): boolean { return !!this.ink?.needsFlush; }
  get inkDiffusionState():Readonly<InkDiffusionStatus>{return this.ink?.diffusionState??offInkDiffusionStatus(this.materialEpoch);}
  private diffusionStatics(){return diffusionTankSolids(this.tank,this.holeCenter(),this.hole.w/2);}
  private diffusionGeometrySupported():boolean {
    if(this.bodies.length>0||!Number.isSafeInteger(this.obstN)||this.obstN<0||this.obstN>this.obst.length/4
      ||(this.obstN>0&&(!this.obstBuf||this.obstBuf.size<this.obstN*16))
      ||this.obstN+this.diffusionStatics().length>32||!validDiffusionSolids(this.diffusionStatics()))return false;
    // When dirty, these host values will be uploaded before diffusion. Otherwise GPU obstacles are authoritative.
    if(this._rockDirty)for(let i=0;i<this.obstN;i++){
      const o=i*4;if(!Number.isFinite(this.obst[o+3]))return false;
      if(!validDiffusionSolids([{kind:'circle',x:this.obst[o],y:this.obst[o+1],radius:this.obst[o+2]}]))return false;
    }
    return true;
  }
  preflightMaterialBatch(steps:number,dtPerStep:number):InkDiffusionPreflight {
    if(!Number.isSafeInteger(steps)||steps<0)return {ok:false,reason:'invalid',detail:'parameter'};
    const ink=this.ink,admission=preflightInkDiffusion(ink?.profile.diffusionPerSecond??0,dtPerStep,CAP,ink?.configurationRevision??0);
    if(!admission.ok)return admission;
    if(this.inkClosed||ink?.closed||ink?.terminalFaulted)return {ok:false,reason:'faulted',detail:'terminal'};
    if(this.materialBusy)return {ok:false,reason:'busy',detail:'resources'};
    if(!ink||steps===0||dtPerStep===0)return admission;
    if(ink.profile.diffusionPerSecond>0&&!this.diffusionGeometrySupported())return {ok:false,reason:'unsupported',detail:'geometry'};
    const emission=this.tap.on&&this.tap.rate>0?Math.max(0,Math.floor(this.tap.acc+this.tap.rate*steps*dtPerStep)):0;
    if(!ink.canBatch(steps,Math.min(emission,steps*CAP)))return {ok:false,reason:'budget',detail:'journal'};
    return admission;
  }
  async configureInkDiffusion(D:number,budgetContext?:InkDiffusionBudgetContext,signal?:AbortSignal):Promise<MaterialResult>{
    if(!this.ink)return {ok:false,reason:this.inkClosed?'aborted':'unsupported'};
    try{diffusionCoefficient(D);}catch{return {ok:false,reason:'invalid'};}
    if(D>0&&!this.diffusionGeometrySupported())return {ok:false,reason:'unsupported'};
    return this.ink.configureDiffusion(D,budgetContext,signal);
  }
  async refreshInkDiffusionDiagnostics(signal?:AbortSignal):Promise<Readonly<InkDiffusionStatus>>{
    if(this.inkClosed||signal?.aborted)throw new MaterialError('aborted');
    return this.ink?this.ink.refreshDiffusionDiagnostics(signal):this.inkDiffusionState;
  }

  /** Final PV/alive/material after publication; never the visual renderPack. */
  withInkRenderSource<T>(operation: (source: import('./inkField2d').InkGpuSource2D) => T): T {
    if (!this.ink || this.inkActivating || this.inkClosed) throw new MaterialBusyError();
    return this.ink.withRenderSource(source => operation({ ...source, kind: 'gpu', width: this.W, height: this.H }));
  }
  /** Host admission occurs before splash/stir/piston/tick mutations. */
  canMaterialBatch(steps: number, simulatedDelta: number): boolean {
    if(this.ink?.profile.diffusionPerSecond)return this.preflightMaterialBatch(steps,steps>0?simulatedDelta/steps:0).ok;
    if (this.materialBusy) return false;
    if (!this.ink) return true;
    const emission = this.tap.on && this.tap.rate > 0 ? Math.max(0, Math.floor(this.tap.acc + this.tap.rate * simulatedDelta)) : 0;
    return this.ink.canBatch(steps, Math.min(emission, steps * CAP));
  }
  private assertMaterialMutable(): void {
    if (this.inkActivating) throw new MaterialBusyError();
    this.ink?.assertMutable();
  }
  async enablePassiveInk(profile: InkProfile, signal?: AbortSignal): Promise<MaterialResult> {
    if (this.inkClosed || signal?.aborted) return { ok: false, reason: 'aborted' };
    const invalid = validateInkProfile(profile); if (invalid) return { ok: false, reason: invalid };
    if (this.ink) return equalInkProfile(this.ink.profile, profile) ? this.ink.result() : { ok: false, reason: 'unsupported' };
    if (this.inkActivating) return { ok: false, reason: 'budget' };
    this.inkActivating = true;
    if(profile.diffusionPerSecond>0&&!this.diffusionGeometrySupported()){this.inkActivating=false;return {ok:false,reason:'unsupported'};}
    const epoch = this.materialEpoch;
    const candidate = new PassiveInkGpu(epoch, profile, this.device, CAP,
      { pv:this.pvBuf, alive:this.aliveBuf, aliveDst:this.aliveDstBuf, counters:this.statsBuf,obstacles:this.obstBuf });
    try {
      await this.pollPromise;
      await Promise.allSettled([...this.legacyReads]);
      if (this.inkClosed || signal?.aborted) throw new MaterialError('aborted');
      await candidate.initialize(signal);
      if (this.inkClosed || signal?.aborted) throw new MaterialError('aborted');
      if (epoch !== this.materialEpoch) throw new MaterialError('stale');
      this.N = candidate.initialLiveCount;
      this.ink = candidate; return candidate.result();
    } catch (error) {
      candidate.destroy();
      return { ok:false, reason:signal?.aborted ? 'aborted' : error instanceof MaterialError ? error.reason
        : error && typeof error==='object' && 'reason' in error && error.reason==='budget' ? 'budget' : 'allocation' };
    } finally { this.inkActivating = false; }
  }
  setEmitterConcentration(value: number): MaterialResult { return this.ink?.setEmitter(value) ?? { ok:false, reason:this.inkClosed?'aborted':'unsupported' }; }
  addInk(command: InkCommand): MaterialResult { return this.ink?.add(command) ?? { ok:false, reason:this.inkClosed?'aborted':'unsupported' }; }
  async flushMaterialCommands(signal?: AbortSignal): Promise<MaterialResult> {
    if (!this.ink) return { ok:false, reason:this.inkClosed?'aborted':'unsupported' };
    try { await this.ink.flush(signal); return { ok:true, epoch:this.ink.epoch, revision:this.ink.executedRevision }; }
    catch (error) { return { ok:false, reason:this.inkClosed || this.ink.closed || signal?.aborted?'aborted':error instanceof MaterialError?error.reason:'allocation' }; }
  }
  async readMaterialSnapshot(signal?: AbortSignal): Promise<MaterialSnapshotV1> {
    if (!this.ink) throw new MaterialError(this.inkClosed?'aborted':'unsupported');
    return await this.ink.snapshot(S,()=>this.simulatedSeconds,signal);
  }
  destroyPassiveInk(): void { this.inkClosed=true;this.ink?.destroy(); }
  /** Awaitable reset for the app; direct synchronous spawn remains fail-before-effect under an async owner. */
  async resetPassiveInkWater(frac = 1): Promise<void> {
    if (!this.ink) { this.spawn(frac); return; }
    this.ink.invalidateReads();
    await this.ink.owned('material-reset', async () => {
      await this.device.queue.onSubmittedWorkDone();
      if (this.inkClosed) throw new MaterialError('aborted');
      this.spawnUnreserved(frac);
    });
  }
  device: GPUDevice;
  W: number; H: number; N = 0;
  CAP = CAP;
  gpu = true;
  mouse: { x: number; y: number; vx: number; vy: number; active: boolean };
  mR = 62;
  obst: F32; obstN = 0;
  obstVel: F32;
  rockHeld = -1;
  _rockDirty = true;
  tankCfg: { w: number; h: number; cx: number };
  hole: { w: number; x: number };
  tap: { on: boolean; x: number; rate: number; acc: number };
  lamScale = 1e-6; curlScale = 1e-6;
  iters = 3;
  /** Expérimental : V7 rejette 2 itérations sur la qualité, donc 3 reste le défaut produit. */
  adaptiveIterations = false;
  /** V8 expérimental : le gate GTX 1070 rejette le gain, le graphe legacy reste produit. */
  optimizeJacobiPingPong = false;
  _errStreak = 0;
  densityErr?: number;
  bodies: Body2D[] = [];
  maxN = 3200;
  lastErr: string | null = null;

  pvBuf!: GPUBuffer; qqBuf!: GPUBuffer; tmpBuf!: GPUBuffer; velOldBuf!: GPUBuffer;
  outBuf!: GPUBuffer; lamBuf!: GPUBuffer; curlBuf!: GPUBuffer; aliveBuf!: GPUBuffer;
  aliveDstBuf!: GPUBuffer; sidxBuf!: GPUBuffer; bodyBuf!: GPUBuffer; bodyCtlBuf!: GPUBuffer;
  bAccBuf!: GPUBuffer; obstBuf!: GPUBuffer; statsBuf!: GPUBuffer; paramsBuf!: GPUBuffer;
  rockVelBuf!: GPUBuffer; rAccBuf!: GPUBuffer; rCtlBuf!: GPUBuffer;
  indirectBuf!: GPUBuffer;

  _zeroStats: U32; _zeroBAcc: U32; _zeroRAcc!: U32; _rCtlArr!: F32;
  _spawnData: F32; _spawnAlive: U32;

  tank!: { L: number; R: number; top: number; floor: number };

  gw = 1; gh = 1; _nc = 0;
  private _regridPromise?: Promise<void>;
  _gcount!: GPUBuffer; _gstart!: GPUBuffer; _gcur!: GPUBuffer;
  _zeroG?: U32;
  _bodyDirty = true;
  _viewMode = 0;
  _pollBusy = false;
  _gen = 0;
  _stageA!: GPUBuffer; _stageB!: GPUBuffer; _stageC!: GPUBuffer;
  _gpuProfiler: GpuPassProfiler;
  _bgCache!: Map<string, GPUBindGroup>;
  _entries!: Record<string, GPUBuffer[]>;
  _prm?: UniformViews;
  _geo?: F32;
  _bp?: F32;
  _bdArr?: F32;
  _ctlArr?: F32;
  kGridCount!: GPPipe; kGridScan!: GPPipe; kGridScatter!: GPPipe;
  kPredict!: GPPipe; kLambda!: GPPipe; kDeltaCalc!: GPPipe; kDeltaApply!: GPPipe;
  kFinalize!: GPPipe; kVelSave!: GPPipe; kCurl!: GPPipe; kVCCCalc!: GPPipe; kXsphCalc!: GPPipe; kVCCApply!: GPPipe;
  kBodyAccum!: GPPipe; kBodiesInt!: GPPipe; kBodyPush!: GPPipe;
  kRockAccum2!: GPPipe; kRockInt2!: GPPipe;
  kAliveScan!: GPPipe; kCompactA!: GPPipe; kCompactB!: GPPipe;
  kRenderPack!: GPPipe;
  kWwEmit!: GPPipe; kWwStep!: GPPipe; kWwBody2!: GPPipe; kWwRock2!: GPPipe; kWwCluster2!: GPPipe;
  kSolid2Predict!: GPPipe; kSolid2Collide!: GPPipe; kShapeMatch2!: GPPipe; kSolid2Push!: GPPipe;
  solid2Buf!: GPUBuffer; solid2VelBuf!: GPUBuffer; solid2RestBuf!: GPUBuffer;
  _solid2Dirty = true;
  _s2Pos!: F32; _s2Vel!: F32; _s2Rest!: F32;
  shapeK = SHAPE_STIFF;
  wwBuf!: GPUBuffer; wwPrmBuf!: GPUBuffer;
  wwScale = 1;
  wwN = 0;
  optimizeInactivePasses = true;
  _zeroWw?: F32;
  _wwPrm?: Float32Array<ArrayBuffer>;
  _wwZero!: U32;

  static async create(W: number, H: number, existingDevice?: GPUDevice, signal?: AbortSignal){
    signal?.throwIfAborted();
    const mk = async (device: GPUDevice) => {
      const s = new SimGPU(W, H, device);
      await s._init(signal);
      return s;
    };
    if (existingDevice) return await mk(existingDevice);
    if (!navigator.gpu) throw new Error('WebGPU requis pour la sim GPU');
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error('pas d\'adaptateur GPU');
    const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter));
    return await mk(device);
  }

  constructor(W: number, H: number, device: GPUDevice){
    this.device = device;
    this._gpuProfiler = new GpuPassProfiler(device);
    this.W = W; this.H = H;
    this.N = 0;
    this.CAP = CAP;
    this.gpu = true;
    this.mouse = { x:-1e4, y:-1e4, vx:0, vy:0, active:false };
    this.mR = 62;
    this.obst = new Float32Array(MAX_OBST * 4);
    this.obstVel = new Float32Array(MAX_OBST * 2);
    this.obstN = 0;
    this.tankCfg = { w: 0.94, h: 0.62, cx: 0.5 };
    this.hole = { w: 0, x: 0.5 };
    this.tap = { on: false, x: 0.3, rate: 240, acc: 0 };
    this.lamScale = 1e-6;
    this.curlScale = 1e-6;
    this.iters = 3;
    this._errStreak = 0;
    this.bodies = [];
    this.maxN = 3200;
    this.lastErr = null;

    device.lost?.then(info => { this.lastErr = 'lost: ' + (info.reason || 'unknown'); this.destroyPassiveInk(); });
    device.addEventListener?.('uncapturederror', e => {
      this.lastErr = (e.error && e.error.message) || String(e.error || e);
    });

    this._s2Pos = new Float32Array(MAX_SOLID2 * 4);
    this._s2Vel = new Float32Array(MAX_SOLID2 * 4);
    this._s2Rest = new Float32Array(MAX_SOLID2 * 4);
    this._solid2Dirty = true;
    this.wwScale = 1;
    this.wwN = 0;
    this._zeroWw = new Float32Array(CAP_WW_MAX * 8);
    this._wwZero = new Uint32Array([0]);
    // tampons réutilisés (aucune allocation par frame)
    this._zeroStats = new Uint32Array(16);
    this._zeroBAcc  = new Uint32Array(MAX_BODIES * 4);
    this._zeroRAcc  = new Uint32Array(MAX_OBST * 4);
    this._rCtlArr   = new Float32Array(MAX_OBST * 4);
    this._spawnData = new Float32Array(CAP * 4);
    this._spawnAlive = new Uint32Array(CAP);

    this.gw = 1; this.gh = 1;
    this._nc = 0;
    this._bodyDirty = true;
    this._viewMode = 0;
    this._pollBusy = false;
    // compteur de génération : ignore les polls périmés après spawn()
    this._gen = 0;
  }

  async _init(signal?: AbortSignal){
    await this._gpuProfiler.allocate(signal);
    await this.allocateSimulationBuffers(signal);
    await this._mkPipelines(signal);
    signal?.throwIfAborted();
    await this.regrid(signal);
    if (this._nc === 0) throw new Error(this.lastErr || 'allocation grille 2D impossible');
  }

  /**
   * Particules, corps, rochers, solides, écume, indirect et lectures.
   * Publiés après les scopes, hors plafond 384/768. La grille passe par les
   * mêmes scopes. Le profiler est déjà alloué à part.
   */
  async allocateSimulationBuffers(signal?: AbortSignal): Promise<void> {
    if (this.pvBuf && this._stageC) return;
    signal?.throwIfAborted();
    const device = this.device;
    const created: GPUBuffer[] = [];
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    const uniform = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    const readback = GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ;
    const make = (size: number, usage: GPUBufferUsageFlags = storage) => {
      const buffer = device.createBuffer({ size, usage });
      created.push(buffer);
      return buffer;
    };
    const owned = await checkedRenderTargetAllocation3D(device, () => {
      const pvBuf = make(CAP * 16);
      const qqBuf = make(CAP * 16);
      const tmpBuf = make(CAP * 16);
      const velOldBuf = make(CAP * 16);
      const outBuf = make(CAP * 16);
      const lamBuf = make(CAP * 4);
      const curlBuf = make(CAP * 4);
      const aliveBuf = make(CAP * 4);
      const aliveDstBuf = make(CAP * 4);
      const sidxBuf = make(CAP * 4);
      const bodyBuf = make(MAX_BODIES * 8 * 4);
      const bodyCtlBuf = make(MAX_BODIES * 4 * 4);
      const bAccBuf = make(MAX_BODIES * 4 * 4);
      const obstBuf = make(MAX_OBST * 4 * 4);
      const rockVelBuf = make(MAX_OBST * 16);
      const rAccBuf = make(MAX_OBST * 4 * 4);
      const rCtlBuf = make(MAX_OBST * 16);
      const solid2Buf = make(MAX_SOLID2 * 16);
      const solid2VelBuf = make(MAX_SOLID2 * 16);
      const solid2RestBuf = make(MAX_SOLID2 * 16);
      const statsBuf = make(64);
      const paramsBuf = make(SIMPARAMS_SIZE, uniform);
      const wwBuf = make(CAP_WW_MAX * 32);
      const wwPrmBuf = make(16, uniform);
      const indirectBuf = make(16, GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST);
      const stageA = make(CAP * 16, readback);
      const stageB = make(64 + 128 + MAX_ROCKS * 16, readback);
      const stageC = make(BODY_BYTES, readback);
      device.queue.writeBuffer(indirectBuf, 0, new Uint32Array([6, 0, 0, 0]));
      device.queue.writeBuffer(statsBuf, 0, new Uint32Array(16));
      return {
        pvBuf, qqBuf, tmpBuf, velOldBuf, outBuf, lamBuf, curlBuf, aliveBuf, aliveDstBuf, sidxBuf,
        bodyBuf, bodyCtlBuf, bAccBuf, obstBuf, rockVelBuf, rAccBuf, rCtlBuf,
        solid2Buf, solid2VelBuf, solid2RestBuf, statsBuf, paramsBuf, wwBuf, wwPrmBuf, indirectBuf,
        stageA, stageB, stageC,
      };
    }, () => { for (const buffer of created) buffer.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) {
      for (const buffer of created) buffer.destroy();
      throw error;
    }
    this.pvBuf = owned.pvBuf;
    this.qqBuf = owned.qqBuf;
    this.tmpBuf = owned.tmpBuf;
    this.velOldBuf = owned.velOldBuf;
    this.outBuf = owned.outBuf;
    this.lamBuf = owned.lamBuf;
    this.curlBuf = owned.curlBuf;
    this.aliveBuf = owned.aliveBuf;
    this.aliveDstBuf = owned.aliveDstBuf;
    this.sidxBuf = owned.sidxBuf;
    this.bodyBuf = owned.bodyBuf;
    this.bodyCtlBuf = owned.bodyCtlBuf;
    this.bAccBuf = owned.bAccBuf;
    this.obstBuf = owned.obstBuf;
    this.rockVelBuf = owned.rockVelBuf;
    this.rAccBuf = owned.rAccBuf;
    this.rCtlBuf = owned.rCtlBuf;
    this.solid2Buf = owned.solid2Buf;
    this.solid2VelBuf = owned.solid2VelBuf;
    this.solid2RestBuf = owned.solid2RestBuf;
    this.statsBuf = owned.statsBuf;
    this.paramsBuf = owned.paramsBuf;
    this.wwBuf = owned.wwBuf;
    this.wwPrmBuf = owned.wwPrmBuf;
    this.indirectBuf = owned.indirectBuf;
    this._stageA = owned.stageA;
    this._stageB = owned.stageB;
    this._stageC = owned.stageC;
  }

  async _mkPipelines(signal?: AbortSignal){
    const d = this.device;
    const mkPipe = async (code: string, kinds: string[]): Promise<GPPipe> => {
      signal?.throwIfAborted();
      const mod = d.createShaderModule({ code });
      const info = await Promise.race<GPUCompilationInfo | null>([
        mod.getCompilationInfo(),
        new Promise(r => setTimeout(() => r(null), 2500))
      ]);
      signal?.throwIfAborted();
      if (info){
        for (const m of info.messages){
          if (m.type === 'error'){
            throw new Error('WGSL ' + m.lineNum + ':' + m.linePos + ' ' + m.message);
          }
        }
      }
      const layout = d.createBindGroupLayout({
        entries: kinds.map((t: string, i: number) => ({
          binding: i,
          visibility: GPUShaderStage.COMPUTE,
          buffer: t === 'u' ? { type: 'uniform' }
            : t === 'w' ? { type: 'storage' }
            : { type: 'read-only-storage' }
        }))
      });
      return {
        layout,
        pipe: d.createComputePipeline({
          layout: d.createPipelineLayout({ bindGroupLayouts: [layout] }),
          compute: { module: mod, entryPoint: 'main' }
        })
      };
    };
    this.kGridCount   = await mkPipe(kGridCount,   ['u','r','r','w']);
    this.kGridScan    = await mkPipe(kGridScan,    ['u','w','w','w','w']);
    this.kGridScatter = await mkPipe(kGridScatter, ['u','r','r','w','w']);
    this.kPredict     = await mkPipe(kPredict,     ['u','r','w','r','r','r']);
    this.kLambda      = await mkPipe(kLambda,      ['u','r','r','r','r','w','w']);
    this.kDeltaCalc   = await mkPipe(kDeltaCalc,   ['u','r','r','r','r','r','w','w','r']);
    this.kDeltaApply  = await mkPipe(kDeltaApply,  ['u','w','r','r','w']);
    this.kFinalize    = await mkPipe(kFinalize,    ['u','w','r','w','r']);
    this.kVelSave     = await mkPipe(kVelSave,     ['u','r','w']);
    this.kCurl        = await mkPipe(kCurl,        ['u','r','r','r','r','w','w']);
    this.kVCCCalc     = await mkPipe(kVCCCalc,     ['u','r','r','r','r','r','r','w']);
    this.kXsphCalc    = await mkPipe(kXsphCalc,    ['u','r','r','r','r','r','w']);
    this.kVCCApply    = await mkPipe(kVCCApply,    ['u','w','r','r']);
    this.kBodiesInt   = await mkPipe(kBodiesInt,   ['u','r','w','r']);
    this.kBodyAccum   = await mkPipe(kBodyAccum,   ['u','r','r','r','w']);
    this.kBodyPush    = await mkPipe(kBodyPush,    ['u','w','r']);
    this.kRockAccum2  = await mkPipe(kRockAccum2,  ['u','r','r','r','w']);
    this.kRockInt2    = await mkPipe(kRockInt2,    ['u','r','w','w','r','r']);
    this.kAliveScan   = await mkPipe(kAliveScan,   ['u','r','w','w']);
    this.kCompactA    = await mkPipe(kCompactA,    ['u','r','r','r','w']);
    this.kCompactB    = await mkPipe(kCompactB,    ['u','w','r','w','w']);
    this.kRenderPack  = await mkPipe(kRenderPack,  ['u','r','r','r','r','w','r','r']);
    this.kWwEmit      = await mkPipe(kWwEmit,      ['u','r','r','r','r','r','w','w','u']);
    this.kWwStep      = await mkPipe(kWwStep,      ['u','r','r','r','r','w','w','u']);
    this.kWwBody2     = await mkPipe(kWwBody2,     ['u','r','w','w','u']);
    this.kWwRock2     = await mkPipe(kWwRock2,     ['u','r','w','w','u']);
    this.kWwCluster2  = await mkPipe(kWwCluster2,  ['u','r','r','r','r','w','w','u']);
    this.kSolid2Predict = await mkPipe(kSolid2Predict, ['u','w','w','r']);
    this.kSolid2Collide = await mkPipe(kSolid2Collide, ['u','w','r','r','r','r']);
    this.kShapeMatch2   = await mkPipe(kShapeMatch2,   ['u','w','r','w','r']);
    this.kSolid2Push    = await mkPipe(kSolid2Push,    ['u','w','r','r']);
    this._bgCache = new Map();
  }

  _buildEntries(): void {
    this._entries = {
      gridCount:  [this.paramsBuf, this.pvBuf, this.aliveBuf, this._gcount],
      gridScan:   [this.paramsBuf, this._gcount, this._gstart, this._gcur, this.statsBuf],
      gridScatter:[this.paramsBuf, this.pvBuf, this.aliveBuf, this._gcur, this.sidxBuf],
      predict:    [this.paramsBuf, this.pvBuf, this.qqBuf, this.aliveBuf, this.obstBuf, this.bodyBuf],
      lambda:     [this.paramsBuf, this.qqBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.statsBuf],
      lambdaAlt:  [this.paramsBuf, this.tmpBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.statsBuf],
      deltaCalc:  [this.paramsBuf, this.qqBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.tmpBuf, this.velOldBuf, this.bodyBuf],
      deltaCalcAlt:[this.paramsBuf, this.tmpBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.qqBuf, this.velOldBuf, this.bodyBuf],
      deltaApply: [this.paramsBuf, this.qqBuf, this.aliveBuf, this.tmpBuf, this.velOldBuf],
      finalize:   [this.paramsBuf, this.pvBuf, this.qqBuf, this.aliveBuf, this.obstBuf],
      finalizeAlt:[this.paramsBuf, this.pvBuf, this.tmpBuf, this.aliveBuf, this.obstBuf],
      velSave:    [this.paramsBuf, this.pvBuf, this.velOldBuf],
      curl:       [this.paramsBuf, this.pvBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.curlBuf, this.statsBuf],
      vccCalc:    [this.paramsBuf, this.pvBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.velOldBuf, this.curlBuf, this.tmpBuf],
      xsphCalc:   [this.paramsBuf, this.pvBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.velOldBuf, this.tmpBuf],
      vccApply:   [this.paramsBuf, this.pvBuf, this.aliveBuf, this.tmpBuf],
      bodiesInt:  [this.paramsBuf, this.bAccBuf, this.bodyBuf, this.bodyCtlBuf],
      bodyAccum:  [this.paramsBuf, this.pvBuf, this.aliveBuf, this.bodyBuf, this.bAccBuf],
      bodyPush:   [this.paramsBuf, this.pvBuf, this.bodyBuf],
      rockAccum:  [this.paramsBuf, this.pvBuf, this.aliveBuf, this.obstBuf, this.rAccBuf],
      rockInt:    [this.paramsBuf, this.rAccBuf, this.obstBuf, this.rockVelBuf, this.rCtlBuf, this.bodyBuf],
      aliveScan:  [this.paramsBuf, this.aliveBuf, this.aliveDstBuf, this.statsBuf],
      compactA:   [this.paramsBuf, this.pvBuf, this.aliveBuf, this.aliveDstBuf, this.tmpBuf],
      compactB:   [this.paramsBuf, this.pvBuf, this.tmpBuf, this.aliveBuf, this.statsBuf],
      renderPack: [this.paramsBuf, this.pvBuf, this.aliveBuf, this.lamBuf, this.curlBuf, this.outBuf, this._gstart, this.sidxBuf],
      wwEmit: [this.paramsBuf, this.pvBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.curlBuf, this.wwBuf, this.statsBuf, this.wwPrmBuf],
      wwStep: [this.paramsBuf, this.pvBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.wwBuf, this.statsBuf, this.wwPrmBuf],
      wwBody: [this.paramsBuf, this.bodyBuf, this.wwBuf, this.statsBuf, this.wwPrmBuf],
      wwRock: [this.paramsBuf, this.obstBuf, this.wwBuf, this.statsBuf, this.wwPrmBuf],
      wwCluster: [this.paramsBuf, this.solid2Buf, this.solid2VelBuf, this.solid2RestBuf, this.bodyBuf, this.wwBuf, this.statsBuf, this.wwPrmBuf],
      solid2Predict: [this.paramsBuf, this.solid2Buf, this.solid2VelBuf, this.bodyBuf],
      solid2Collide: [this.paramsBuf, this.solid2Buf, this.pvBuf, this.aliveBuf, this._gstart, this.sidxBuf],
      shapeMatch2: [this.paramsBuf, this.solid2Buf, this.solid2RestBuf, this.bodyBuf, this.bodyCtlBuf],
      solid2Push: [this.paramsBuf, this.pvBuf, this.aliveBuf, this.solid2Buf]
    };
    this._bgCache.clear();
  }

  _bg(name: string, k: GPPipe){
    let bg = this._bgCache.get(name);
    if (!bg){
      bg = this.device.createBindGroup({
        layout: k.layout,
        entries: this._entries[name].map((buf, i) => ({ binding: i, resource: { buffer: buf } }))
      });
      this._bgCache.set(name, bg);
    }
    return bg;
  }

  _pass(enc: GPUCommandEncoder, name: string, k: GPPipe, n = CAP, bindingName = name): void {
    const p = enc.beginComputePass(this._gpuProfiler.computePassDescriptor(name));
    p.setPipeline(k.pipe);
    p.setBindGroup(0, this._bg(bindingName, k));
    const threads = Math.max(0, Math.min(Math.trunc(n) || 0, CAP));
    p.dispatchWorkgroups(threads === 0 ? 0 : Math.ceil(threads / WG));
    p.end();
  }

  _pass1(enc: GPUCommandEncoder, name: string, k: GPPipe): void {
    const p = enc.beginComputePass(this._gpuProfiler.computePassDescriptor(name));
    p.setPipeline(k.pipe);
    p.setBindGroup(0, this._bg(name, k));
    p.dispatchWorkgroups(1);
    p.end();
  }

  async regrid(signal?: AbortSignal, width?: number, height?: number): Promise<void> {
    if (this._regridPromise) {
      try { await this._regridPromise; }
      catch { /* la grille publiée est restée en place */ }
    }
    signal?.throwIfAborted();
    const pending = this.regridOnce(signal, width ?? this.W, height ?? this.H);
    this._regridPromise = pending;
    try { await pending; }
    finally { if (this._regridPromise === pending) this._regridPromise = undefined; }
  }

  private async regridOnce(signal: AbortSignal | undefined, width: number, height: number): Promise<void> {
    const fitted = fitGrid2D(width, height, HRAD);
    const { gw, gh, nc } = fitted;
    if (this._nc === nc) {
      this.commitDomain(width, height, gw, gh);
      return;
    }
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const created: GPUBuffer[] = [];
    const make = (size: number) => {
      const buffer = this.device.createBuffer({ size, usage });
      created.push(buffer);
      return buffer;
    };
    let owned: { count: GPUBuffer; start: GPUBuffer; cur: GPUBuffer } | undefined;
    try {
      owned = await checkedRenderTargetAllocation3D(this.device, () => ({
        count: make(nc * 4),
        start: make((nc + 1) * 4),
        cur: make(nc * 4),
      }), () => { for (const buffer of created) buffer.destroy(); }, signal);
      signal?.throwIfAborted();
    } catch (error) {
      if (owned) {
        owned.count.destroy();
        owned.start.destroy();
        owned.cur.destroy();
      }
      this.lastErr = 'allocation grille 2D: ' + (error instanceof Error ? error.message : String(error));
      if (signal?.aborted) throw error;
      return;
    }
    const oldCount = this._gcount;
    const oldStart = this._gstart;
    const oldCur = this._gcur;
    this._nc = nc;
    this._zeroG = new Uint32Array(nc);
    this._gcount = owned.count;
    this._gstart = owned.start;
    this._gcur = owned.cur;
    this.commitDomain(width, height, gw, gh);
    this._buildEntries();
    const previous = new Set<GPUBuffer>();
    if (oldCount) previous.add(oldCount);
    if (oldStart) previous.add(oldStart);
    if (oldCur) previous.add(oldCur);
    for (const buffer of previous) buffer.destroy();
  }

  private commitDomain(width: number, height: number, gw: number, gh: number): void {
    this.W = width;
    this.H = height;
    this.gw = gw;
    this.gh = gh;
    this.writeTank();
  }

  private writeTank(): void {
    const W = this.W, H = this.H, c = this.tankCfg;
    const w = Math.max(140, W * c.w), h = Math.max(100, H * c.h);
    const cx = W * c.cx;
    const floor = H * 0.93;
    this.tank = {
      L: Math.max(6, cx - w / 2),
      R: Math.min(W - 6, cx + w / 2),
      top: Math.max(30, floor - h),
      floor
    };
  }

  applyTank(): void {
    this.writeTank();
    void this.regrid().catch(() => undefined);
  }

  async resize(fx: number, fy: number): Promise<void> {
    if (this.ink) return await this.ink.owned('material-resize',()=>this.resizeUnreserved(fx,fy));
    this.assertMaterialMutable();
    await this.resizeUnreserved(fx,fy);
  }
  private async resizeUnreserved(fx: number, fy: number): Promise<void> {
    const nextW = this.W * fx;
    const nextH = this.H * fy;
    this.lastErr = null;
    await this.regrid(undefined, nextW, nextH);
    if (this.lastErr) throw new Error(this.lastErr);
    await this._doGpuResize(fx, fy);
  }

  spawn(frac = 1): void {
    this.ink?.invalidateReads();
    this.assertMaterialMutable();
    this.spawnUnreserved(frac);
  }
  private spawnUnreserved(frac: number): void {
    this.materialEpoch = nextMaterialEpoch();this.simulatedSeconds=0;
    const t = this.tank, M = MARGIN + S;
    const cols = Math.max(4, Math.floor((t.R - t.L - 2 * M) / S));
    const rowsMax = Math.max(2, Math.floor((t.floor - t.top - M) / S));
    const f = Math.min(Math.max(frac, 0.02), 1);
    const target = Math.min(Math.round(this.maxN * f), CAP);
    const rows = Math.max(1, Math.min(rowsMax, Math.ceil(target / cols)));
    const n = Math.min(cols * rows, target, CAP);
    const data = this._spawnData, alive = this._spawnAlive;
    data.fill(0); alive.fill(0);
    const ox = t.L + M + S / 2, oy = t.floor - MARGIN - S / 2;
    let i = 0;
    for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols && i < n; c++, i++){
      data[i*4]   = ox + c * S + (Math.random() - 0.5) * 1.4;
      data[i*4+1] = oy - r * S - (c % 2) * (S * 0.5);
    }
    this.N = n;
    this.lamScale = 1e-6; this.curlScale = 1e-6;
    this.tap.acc = 0;
    this._gen++;
    alive.fill(1, 0, n);
    const q = this.device.queue;
    q.writeBuffer(this.pvBuf, 0, data);
    q.writeBuffer(this.aliveBuf, 0, alive);
    this.ink?.resetParticles(this.materialEpoch);
    this.clearWhitewaterUnreserved();
    this._bodyDirty = true;
  }

  clearWhitewater(): void {
    this.clearWhitewaterUnreserved();
  }
  private clearWhitewaterUnreserved(): void {
    if (this._zeroWw) this.device.queue.writeBuffer(this.wwBuf, 0, this._zeroWw);
    this.wwN = 0;
  }

  holeCenter(): number {
    const t = this.tank;
    return t.L + (t.R - t.L) * this.hole.x;
  }

  dropBody(type: number, x?: number, y?: number, r?: number): Body2D {
    if (this.bodies.length >= MAX_BODIES) this.bodies.shift();
    const t = this.tank;
    const b: Body2D = {
      type,
      r: r || 26,
      x: x !== undefined ? x : t.L + (t.R - t.L) * (0.3 + 0.4 * Math.random()),
      y: y !== undefined ? y : Math.max(40, t.top - 30),
      vx: 0, vy: 0, ang: 0, angV: 0,
      ratio: type === 1 ? 0.68 : 0.82,
      tx: null, ty: null
    };
    this.bodies.push(b);
    this._bodyDirty = true;
    this._solid2Dirty = true;
    return b;
  }
  removeBody(i: number): void {
    if (i < 0 || i >= this.bodies.length) return;
    this.bodies.splice(i, 1);
    this._gen++;
    this._bodyDirty = true;
    this._solid2Dirty = true;
    // Nettoie immédiatement les slots supprimés, même si la simulation est en pause.
    this._writeBodies();
    this._writeSolids2();
  }
  removeRock(i: number): void {
    if (i < 0 || i >= this.obstN) return;
    this.obst.copyWithin(i * 4, (i + 1) * 4);
    this.obstVel.copyWithin(i * 2, (i + 1) * 2);
    this.obstN--;
    this.obst.fill(0, this.obstN * 4);
    this.obstVel.fill(0, this.obstN * 2);
    this._rockDirty = true;
    if (this.rockHeld === i) this.rockHeld = -1;
    else if (this.rockHeld > i) this.rockHeld--;
  }

  _rockCtlSnapshot(){
    const ctl = this._rCtlArr;
    ctl.fill(0);
    const h = this.rockHeld;
    if (h >= 0 && h < this.obstN){
      ctl[h * 4] = this.obst[h * 4];
      ctl[h * 4 + 1] = this.obst[h * 4 + 1];
      ctl[h * 4 + 2] = 1;
    }
    return ctl;
  }

  _writeBodies(){
    const q = this.device.queue;
    const bd = this._bdArr || (this._bdArr = new Float32Array(MAX_BODIES * 8));
    bd.fill(0);
    for (let i = 0; i < this.bodies.length && i < MAX_BODIES; i++){
      const b = this.bodies[i], o = i * 8;
      bd[o]   = b.x; bd[o+1] = b.y; bd[o+2] = b.r; bd[o+3] = b.type;
      bd[o+4] = b.vx; bd[o+5] = b.vy; bd[o+6] = b.ang; bd[o+7] = b.angV || 0;
    }
    q.writeBuffer(this.bodyBuf, 0, bd);
    q.writeBuffer(this.bodyCtlBuf, 0, this._ctlSnapshot());
    this._bodyDirty = false;
  }

  _writeSolids2(): void {
    const pos = this._s2Pos, vel = this._s2Vel, rest = this._s2Rest;
    pos.fill(0); vel.fill(0); rest.fill(0);
    for (let i = 0; i < this.bodies.length && i < MAX_BODIES; i++){
      const b = this.bodies[i];
      const offs = restOffsets2(b.r);
      const cth = Math.cos(b.ang), sth = Math.sin(b.ang);
      for (let k = 0; k < SOLID2_PER; k++){
        const o = (i * SOLID2_PER + k) * 4;
        const qx = offs[k][0], qy = offs[k][1];
        rest[o] = qx; rest[o + 1] = qy; rest[o + 3] = 1;
        pos[o]     = b.x + cth * qx - sth * qy;
        pos[o + 1] = b.y + sth * qx + cth * qy;
        pos[o + 3] = i + 1;
        vel[o] = b.vx - b.angV * (pos[o + 1] - b.y);
        vel[o + 1] = b.vy + b.angV * (pos[o] - b.x);
      }
    }
    const q = this.device.queue;
    q.writeBuffer(this.solid2Buf, 0, pos);
    q.writeBuffer(this.solid2RestBuf, 0, rest);
    q.writeBuffer(this.solid2VelBuf, 0, vel);
    this._solid2Dirty = false;
  }

  _ctlSnapshot(){
    const ctl = this._ctlArr || (this._ctlArr = new Float32Array(MAX_BODIES * 4));
    ctl.fill(0);
    for (let i = 0; i < this.bodies.length && i < MAX_BODIES; i++){
      const b = this.bodies[i];
      const grab = b.tx !== null && b.tx !== undefined;
      ctl[i*4]   = grab ? b.tx ?? 0 : 0;
      ctl[i*4+1] = grab ? b.ty ?? 0 : 0;
      ctl[i*4+2] = grab ? 1 : 0;
      ctl[i*4+3] = b.ratio;
    }
    return ctl;
  }

  geoPack(): Float32Array<ArrayBuffer> {
    const t = this.tank, h = this.hole;
    const out = this._geo || (this._geo = new Float32Array(8));
    out[0] = 1;
    out[1] = t.L; out[2] = t.R; out[3] = t.top; out[4] = t.floor;
    out[5] = h.w > 0 ? this.holeCenter() : -1e5;
    out[6] = h.w > 0 ? h.w / 2 : 0;
    out[7] = h.w > 0 ? 1 : 0;
    return out;
  }

  bodyPack(): Float32Array<ArrayBuffer> {
    const out = this._bp || (this._bp = new Float32Array(32));
    out.fill(0);
    for (let i = 0; i < this.bodies.length && i < MAX_BODIES; i++){
      const b = this.bodies[i], o = i * 8;
      out[o] = b.x; out[o+1] = b.y; out[o+2] = b.r; out[o+3] = b.type;
      out[o+4] = b.vx; out[o+5] = b.vy; out[o+6] = b.ang;
    }
    return out;
  }

  setViewMode(mode: number): void { this._viewMode = mode; }

  // pack rendu : w = angle de vitesse (pour l'étirement anisotrope)
  get stretchAngle(){ return this._viewMode === 0; }

  step(dt: number, poll = true, profileGpu = true): void {
    if(this.ink?.profile.diffusionPerSecond){
      const admission=this.preflightMaterialBatch(1,dt);
      if(!admission.ok){if(admission.reason==='busy')throw new MaterialBusyError();
        throw new MaterialError(admission.reason==='faulted'?'faulted':admission.reason==='unsupported'?'unsupported':admission.reason==='budget'?'budget':'invalid');}
      if(dt===0)return;
    }
    this.assertMaterialMutable();
    const q = this.device.queue;
    if (this.ink) {
      const projected = this.tap.on && this.tap.rate > 0 ? Math.max(0,Math.min(Math.floor(this.tap.acc+this.tap.rate*dt),CAP-this.N)) : 0;
      this.ink.prepareStep(Math.min(this.N+projected,CAP),projected);
    }
    let emitK = 0;
    const tp = this.tap;
    if (tp.on && tp.rate > 0){
      tp.acc += tp.rate * dt;
      while (tp.acc >= 1 && this.N + emitK < CAP){ tp.acc -= 1; emitK++; }
      if (tp.acc > 60) tp.acc = 0;
    } else {
      tp.acc = 0;
    }
    this.N = Math.min(this.N + emitK, CAP);

    const bodyDirty = this._bodyDirty;
    if (bodyDirty) this._writeBodies();
    else if (this.bodies.length > 0) q.writeBuffer(this.bodyCtlBuf, 0, this._ctlSnapshot());
    if (this._solid2Dirty || bodyDirty) this._writeSolids2();
    if (this._rockDirty){
      q.writeBuffer(this.obstBuf, 0, this.obst);
      this._rockDirty = false;
    }
    q.writeBuffer(this.rCtlBuf, 0, this._rockCtlSnapshot());

    const m = this.mouse, t = this.tank;
    const prmViews = this._prm || (this._prm = createUniformViews(SIMPARAMS_SIZE));
    const prm = prmViews.f32;
    prm.fill(0);
    // Ordre strict du struct SimParams (wgslComp). Les u32 doivent être
    // écrits via la vue entière : écrire 3200.0 comme f32 produit sinon les
    // bits 0x45480000, soit 1 162 346 496 itérations vues par le shader.
    prm[0] = dt;
    prm[3] = performance.now() % 1000;
    prm[5] = this.lamScale; prm[6] = this.curlScale;
    prm[9] = m.active ? 1 : 0; prm[10] = m.x; prm[11] = m.y; prm[12] = m.vx; prm[13] = m.vy; prm[14] = this.mR;
    prm[15] = TUNE.grav; prm[16] = TUNE.vortEps; prm[17] = TUNE.cohK;
    prm[18] = this.W; prm[19] = this.H;
    prm[20] = this.W * tp.x; prm[21] = this.H * 0.08;
    prm[22] = t.L; prm[23] = t.R; prm[24] = t.top; prm[25] = t.floor;
    prm[26] = this.holeCenter();
    prm[27] = this.hole.w > 0 ? this.hole.w / 2 : 0;
    prm[28] = this.hole.w > 0 ? 1 : 0;
    writeSim2DU32(
      prmViews.u32,
      Math.min(this.N, CAP),
      Math.min(emitK, CAP),
      Math.min(Math.max(this._viewMode, 0), 4),
      this.gw,
      this.gh,
      Math.min(this.obstN, MAX_OBST),
      Math.min(this.bodies.length, MAX_BODIES)
    );
    prm[31] = this.shapeK;
    const passPlan = planSim2DPasses({
      optimizeInactivePasses: this.optimizeInactivePasses,
      vorticity: TUNE.vortEps,
      cohesion: TUNE.cohK,
      whitewaterScale: this.wwScale,
      whitewaterCount: this.wwN,
      viewMode: this._viewMode,
      bodyCount: this.bodies.length,
    });
    q.writeBuffer(this.paramsBuf, 0, prm);
    q.writeBuffer(this.statsBuf, 0, this._zeroStats.subarray(0, 8));
    q.writeBuffer(this.statsBuf, 32, this._wwZero);
    q.writeBuffer(this.statsBuf, 40, this._wwZero);
    if (passPlan.bodyCoupling) q.writeBuffer(this.bAccBuf, 0, this._zeroBAcc);
    if (this._zeroG) q.writeBuffer(this._gcount, 0, this._zeroG);

    const enc = this.device.createCommandEncoder();
    this.ink?.encodeInjections(enc);
    if(this.ink?.profile.diffusionPerSecond)this.ink.encodeDiffusion(enc,dt,this.diffusionStatics(),this.obstN);
    if (profileGpu) this._gpuProfiler.beginFrame();
    const nSim = Math.min(Math.max(this.N, 1), CAP);
    this._pass(enc, 'gridCount', this.kGridCount, nSim);
    this._pass1(enc, 'gridScan', this.kGridScan);
    this._pass(enc, 'gridScatter', this.kGridScatter, nSim);
    this._pass(enc, 'predict', this.kPredict, nSim);
    enc.copyBufferToBuffer(this.qqBuf, 0, this.velOldBuf, 0, Math.min(nSim, CAP) * 16);
    const jacobiPlan = planJacobiProjection(this.iters, this.optimizeJacobiPingPong);
    for (const correction of jacobiPlan.steps){
      const alternateSource = correction.source === 'alternate';
      this._pass(enc, 'lambda', this.kLambda, nSim, alternateSource ? 'lambdaAlt' : 'lambda');
      this._pass(enc, 'deltaCalc', this.kDeltaCalc, nSim, alternateSource ? 'deltaCalcAlt' : 'deltaCalc');
      if (correction.apply) this._pass(enc, 'deltaApply', this.kDeltaApply, nSim);
    }
    this._pass(enc, 'finalize', this.kFinalize, nSim,
      jacobiPlan.finalBuffer === 'alternate' ? 'finalizeAlt' : 'finalize');
    this._pass(enc, 'velSave', this.kVelSave, nSim);
    if (passPlan.curl) this._pass(enc, 'curl', this.kCurl, nSim);
    if (passPlan.velocityModifier === 'xsph') this._pass(enc, 'xsphCalc', this.kXsphCalc, nSim);
    else this._pass(enc, 'vccCalc', this.kVCCCalc, nSim);
    this._pass(enc, 'vccApply', this.kVCCApply, nSim);
    const wwP = this._wwPrm || (this._wwPrm = new Float32Array(4));
    wwP[0] = this.wwScale;
    wwP[1] = dt;
    wwP[2] = 0;
    wwP[3] = performance.now() % 1000;
    const wwPu = new Uint32Array(wwP.buffer);
    wwPu[2] = CAP_WW_MAX;
    if (passPlan.whitewaterEmit || passPlan.whitewaterStep) q.writeBuffer(this.wwPrmBuf, 0, wwP);
    if (passPlan.whitewaterEmit) {
      this._pass(enc, 'wwEmit', this.kWwEmit, nSim);
      if (this.bodies.length > 0) this._pass(enc, 'wwBody', this.kWwBody2, MAX_BODIES);
      if (this.bodies.length > 0) this._pass(enc, 'wwCluster', this.kWwCluster2, MAX_SOLID2);
      if (this.obstN > 0) this._pass(enc, 'wwRock', this.kWwRock2, MAX_ROCKS);
    }
    if (passPlan.whitewaterStep) this._pass(enc, 'wwStep', this.kWwStep, CAP_WW_MAX);
    if (passPlan.bodyCoupling){
      this._pass(enc, 'bodyAccum', this.kBodyAccum, nSim);
      this._pass1(enc, 'bodiesInt', this.kBodiesInt);
      if (this.bodies.length > 0){
        this._pass(enc, 'solid2Predict', this.kSolid2Predict, MAX_SOLID2);
        this._pass(enc, 'solid2Collide', this.kSolid2Collide, MAX_SOLID2);
        this._pass1(enc, 'shapeMatch2', this.kShapeMatch2);
        // The rendered 2D body has an analytic circular boundary. Project water
        // once in bodyPush; the shape samples must not add eight invisible bumps.
      }
      this._pass(enc, 'bodyPush', this.kBodyPush, nSim);
    }
    if (this.obstN > 0){
      q.writeBuffer(this.rAccBuf, 0, this._zeroRAcc);
      this._pass(enc, 'rockAccum', this.kRockAccum2, nSim);
      this._pass1(enc, 'rockInt', this.kRockInt2);
    }
    this._pass1(enc, 'aliveScan', this.kAliveScan);
    this.ink?.encodeCompact(enc);
    this._pass(enc, 'compactA', this.kCompactA, nSim);
    this._pass(enc, 'compactB', this.kCompactB, nSim);
    this.ink?.encodePublish(enc);
    this._pass(enc, 'renderPack', this.kRenderPack, nSim);
    enc.copyBufferToBuffer(this.statsBuf, 0, this.indirectBuf, 4, 4);
    this._gpuProfiler.resolve(enc);
    q.submit([enc.finish()]);
    this.simulatedSeconds += dt;

    if (poll) this._poll();

  }

  /** Existing telemetry readback, scheduled by main after the render source borrow. */
  pollFrameTelemetry():void{this._poll();}

  get gpuTimestampSupported(): boolean { return this._gpuProfiler.supported; }

  readGpuProfile(): Promise<GpuPassTiming[] | null> {
    return this._gpuProfiler.read();
  }

  async getAvgSpeed(){
    if (this.inkActivating) throw new MaterialBusyError();
    if (this.ink) return await this.ink.owned('material-speed-read',()=>this.getAvgSpeedUnreserved());
    return await this.trackLegacyRead(this.getAvgSpeedUnreserved());
  }
  private async getAvgSpeedUnreserved(){
    try {
      await this.device.queue.onSubmittedWorkDone();
      const bytes = Math.min(this.N || 0, CAP) * 16;
      if (bytes === 0) return 0;
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.pvBuf, 0, this._stageA, 0, bytes);
      this.device.queue.submit([enc.finish()]);
      await this._stageA.mapAsync(GPUMapMode.READ, 0, bytes);
      const d = mappedFloat32(this._stageA, bytes);
      let s = 0;
      const n = bytes / 16;
      for (let i = 0; i < n; i++) s += Math.hypot(d[i*4+2], d[i*4+3]);
      this._stageA.unmap();
      return n > 0 ? s / n : 0;
    } catch {
      try { this._stageA.unmap(); } catch {}
      return 0;
    }
  }

  /** Snapshot physique lu après achèvement de la queue GPU. */
  async getPhysicalState(): Promise<PhysicalState> {
    if (this.inkActivating) throw new MaterialBusyError();
    if (this.ink) return await this.ink.owned('material-physical-read',()=>this.getPhysicalStateUnreserved());
    return await this.trackLegacyRead(this.getPhysicalStateUnreserved());
  }
  private async getPhysicalStateUnreserved(): Promise<PhysicalState> {
    try {
      await this.device.queue.onSubmittedWorkDone();
      const n = Math.min(this.N || 0, CAP);
      const bytes = n * 16;
      if (bytes === 0) return { particleCount: 0, totalVolume: 0, kineticEnergy: 0 };
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.pvBuf, 0, this._stageA, 0, bytes);
      this.device.queue.submit([enc.finish()]);
      await this._stageA.mapAsync(GPUMapMode.READ, 0, bytes);
      const d = mappedFloat32(this._stageA, bytes);
      let kineticEnergy = 0;
      for (let i = 0; i < n; i++){
        const vx = d[i * 4 + 2], vy = d[i * 4 + 3];
        kineticEnergy += 0.5 * (vx * vx + vy * vy);
      }
      this._stageA.unmap();
      return { particleCount: n, totalVolume: n * S * S, kineticEnergy };
    } catch (error) {
      try { this._stageA.unmap(); } catch {}
      return {
        particleCount: Math.min(this.N || 0, CAP),
        readError: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async readBodies(){
    if (this.inkActivating) throw new MaterialBusyError();
    if (this.ink) return await this.ink.owned('material-body-read',()=>this.readBodiesUnreserved());
    return await this.trackLegacyRead(this.readBodiesUnreserved());
  }
  private async readBodiesUnreserved(){
    try {
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.bodyBuf, 0, this._stageC, 0, BODY_BYTES);
      this.device.queue.submit([enc.finish()]);
      await this._stageC.mapAsync(GPUMapMode.READ, 0, BODY_BYTES);
      const f = mappedFloat32(this._stageC, BODY_BYTES);
      const out = [];
      for (let i = 0; i < MAX_BODIES; i++){
        out.push([+(f[i*8]).toFixed(1), +(f[i*8+1]).toFixed(1), +f[i*8+3]]);
      }
      this._stageC.unmap();
      return out;
    } catch (e){
      try { this._stageC.unmap(); } catch {}
      return { err: String(e) };
    }
  }

  // lecture asynchrone des compteurs + des corps (1 frame de latence max)
  _poll(){
    if (this._pollBusy) return;
    this._pollBusy = true;
    const gen = this._gen;
    const run = async () => {
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.statsBuf, 0, this._stageB, 0, 64);
      enc.copyBufferToBuffer(this.bodyBuf, 0, this._stageB, 64, 128);
      if (this.obstN > 0) enc.copyBufferToBuffer(this.obstBuf, 0, this._stageB, 192, MAX_ROCKS * 16);
      this.device.queue.submit([enc.finish()]);
      await this._stageB.mapAsync(GPUMapMode.READ);
      try {
        // spawn() entre-temps : lecture périmée, on n'écrase pas l'état
        if (gen !== this._gen) return;
        const view = this._stageB.getMappedRange();
        const u = new Uint32Array(view, 0, 16);
        const bitsToF = (b: number) => { const a = new Uint32Array(1); a[0] = b; return new Float32Array(a.buffer)[0]; };
        this.N = Math.min(u[0], CAP);
        this.wwN = Math.min(u[10], CAP_WW_MAX);
        const mLam = bitsToF(u[2]), mCurl = bitsToF(u[3]);
        if (mLam > 0) this.lamScale = Math.min(Math.max(this.lamScale * 0.98, mLam), 1e9);
        if (mCurl > 0) this.curlScale = Math.min(Math.max(this.curlScale * 0.98, mCurl), 1e9);
        // solveur adaptatif : réduit les itérations quand la densité converge
        const dErr = bitsToF(u[4]) || 0;
        this.densityErr = dErr;
        if (this.adaptiveIterations){
          if (dErr < 0.06){
            if (++this._errStreak > 40 && this.iters > 1){ this.iters--; this._errStreak = 0; }
          } else {
            this._errStreak = 0;
            if (dErr > 0.5 && this.iters < 3) this.iters = 3;
          }
        }
        const bf = new Float32Array(view, 64, 32);
        for (let i = 0; i < this.bodies.length && i < MAX_BODIES; i++){
          const b = this.bodies[i], o = i * 8;
          if (b.tx === null){
            b.x = bf[o]; b.y = bf[o+1];
            b.vx = bf[o+4]; b.vy = bf[o+5]; b.ang = bf[o+6]; b.angV = bf[o+7];
          }
        }
        if (this.obstN > 0){
          const rf = new Float32Array(view, 192, MAX_ROCKS * 4);
          for (let i = 0; i < this.obstN && i < MAX_ROCKS; i++){
            if (i === this.rockHeld) continue;
            const o = i * 4;
            this.obst[o] = rf[o];
            this.obst[o + 1] = rf[o + 1];
            this.obst[o + 2] = rf[o + 2];
            this.obst[o + 3] = rf[o + 3];
          }
        }
      } finally {
        this._stageB.unmap();
      }
    };
    this.pollPromise = (this.ink ? this.ink.owned('material-poll', run) : run()).catch(e => { if (!this.lastErr) this.lastErr = 'poll: ' + (e && e.message || e); })
         .finally(() => { this._pollBusy = false; });
  }

  async _doGpuResize(fx: number, fy: number){
    let down: GPUBuffer | null = null;
    const generation = this._gen;
    try {
      await this.device.queue.onSubmittedWorkDone();
      const created: GPUBuffer[] = [];
      down = await checkedRenderTargetAllocation3D(this.device, () => {
        const buffer = this.device.createBuffer({
          size: CAP * 16,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        created.push(buffer);
        return buffer;
      }, () => { for (const buffer of created) buffer.destroy(); });
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.pvBuf, 0, down, 0, CAP * 16);
      this.device.queue.submit([enc.finish()]);
      await down.mapAsync(GPUMapMode.READ);
      const d = new Float32Array(down.getMappedRange().slice(0));
      down.unmap();
      // spawn() during the async readback already wrote positions using the
      // new viewport. Never overwrite that newer generation with stale data.
      if (generation !== this._gen) return;
      const n = Math.min(this.N, CAP);
      for (let i = 0; i < n; i++){
        d[i*4] *= fx; d[i*4+1] *= fy;
        d[i*4+2] *= fx; d[i*4+3] *= fy;
      }
      this.device.queue.writeBuffer(this.pvBuf, 0, d);
      await this.device.queue.onSubmittedWorkDone();
    } catch (e){
      this.lastErr = String(e);
      throw e;
    } finally {
      try { down?.unmap(); } catch {}
      down?.destroy();
    }
  }
}
