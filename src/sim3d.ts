import { SURFBOARD_SCALE, SURFBOARD_TYPE, SURFBOARD_HALF_EXTENTS, surfboardProfile } from './floatingBodies3d';
import { seedWaterBall } from './waterBallVolume';
import { tapAnchorOnRim } from './tapPlacement3d';
import {
  SIMPARAMS3_SIZE,
  kGridCount, kGridCountSubgroup, kGridScan, kGridScanSubgroup, kGridScanAdd, kGridScanFinalize, kGridScatter,
  kGridOrder, kGridReorderA, kGridReorderB,
  kPredict, kLambda, kDensityAudit, kDeltaCalc, kDeltaApply,
  kIpbfConstraint, kIpbfNewton, kIpbfApply,
  kIpbfNewtonDamped, kIpbfApplyDamped, kIpbfFinalizeDamped,
  kFinalize, kVelSave, kCurl, kVCCCalc, kVCCApply,
  kAliveFlags, kAliveFinalize, kAliveScan,
  kCompactA, kCompactVelA, kCompactB, kCompactVelB,
  kRenderPack, kFillIndirect, kRenderSelect, kFillRenderIndirect,
  kBodyAccum, kBodyInt, kBodyPush, kBodyPack,
  kWwEmit3, kWwStep3, kWwBody3, kWwRock3, kAniso,
  kSolidPredict, kSolidCollide, kShapeMatch, kSolidPush,
  kRockAccum, kRockInt, kWwCluster,
  MAX_BODIES_3, CORNERS_PER_PARTICLE
} from './wgsl3d';
import {
  MAX_SOLID, SHAPE_STIFF, SOLID_PER_BODY, normalizeQuaternion, qRotate, restOffsets
} from './shapeMatch';
import {
  MAX_CONSTRAINT_ITERATIONS, createUniformViews, packSim3DModeFlags, writeSim3DU32, type GravityMode3D, type UniformViews
} from './gpuParams';
import { CAP_WW_MAX, GRID_CELL_MAX, MAX_ROCKS, fitParticleCapacity3D } from './renderSafety';
import { mappedFloat32, type PhysicalState } from './benchmark';
import { GpuPassProfiler, type GpuPassTiming } from './gpuProfiler';
import { planJacobiProjection } from './simPassPlan';
import {
  TRACTION_PARTICLE_COUNT_3D,
  TRACTION_REST_SPACING_3D,
  analyzeTractionState3D,
  createTractionLattice3D,
  type TractionDiagnostics3D,
  type TractionLattice3D,
} from './traction';
import {
  BODY_GRAVITY_SCALE,
  DEFAULT_BALL_DISPLACEMENT_RATIO_3D,
  DEFAULT_DUCK_DISPLACEMENT_RATIO_3D,
} from './buoyancy';
import { measuredWaterLevel3D, WATER_LEVEL_CELLS_3D } from './waterLevel3d';
import { checkedRenderTargetAllocation3D, RenderAllocationError3D } from './renderTargetAllocation3d';
import { GpuExclusive3D, type GpuLease3D } from './gpuExclusive3d';
import { PassiveInkGpu3D, materialLayout3D, checkedMaterialAllocation3D, type InkMaterialState3D, type InkMaterialSources3D, type MaterialPreflight3D, type MaterialResources3D } from './fluidMaterialGpu3d';
import { MaterialError, nextMaterialEpoch, validateInkProfile, equalInkProfile, type InkProfile, type InkCommand, type MaterialResult } from './fluidMaterial';
import type { MaterialSnapshot3DV1 } from './fluidMaterialSnapshot';
import { sameInkSourceIdentity3D, type InkSourceIdentity3D, type InkRenderSource3D } from './inkRenderSource3d';

const HRAD = 28;
export const TUNE3 = {
  vortEps: 1, cohK: 6, grav: 1400, tension: 9, bodyGravMul: BODY_GRAVITY_SCALE
};
export const BOX_SCALE_MAX_3D = 2.2;
export const GPU_CANONICAL_SCENES_3D = ['rest', 'dam-break', 'rotation', 'impact'] as const;
export type GpuCanonicalScene3D = typeof GPU_CANONICAL_SCENES_3D[number];

export function spawnCapacity3D(scale = 1): number {
  const s = Math.min(BOX_SCALE_MAX_3D, Math.max(0.7, Number.isFinite(scale) ? scale : 1));
  const nx = Math.max(1, Math.floor((440 * s - 20) / 16));
  const nz = Math.max(1, Math.floor((440 * s - 20) / 16));
  const layers = Math.max(1, Math.floor((300 * s - 20) / 16));
  return nx * nz * layers;
}

export function boxScaleForParticleCount3D(count: number, capacity: number): number {
  const target = Math.min(Math.max(Math.trunc(count) || 1, 1), Math.max(1, capacity));
  if (spawnCapacity3D(1) >= target) return 1;
  let lo = 1, hi = BOX_SCALE_MAX_3D;
  for (let i = 0; i < 24; i++){
    const mid = (lo + hi) * 0.5;
    if (spawnCapacity3D(mid) >= target) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** Fraction immergée 3D : count × spacing³ / (4/3 π r³). */
export function submergedFrac3(count: number, radius: number, spacing = 16): number {
  const r = Math.max(radius, 8);
  const vol = (4 / 3) * Math.PI * r * r * r;
  const c = Number.isFinite(count) && count > 0 ? count : 0;
  const s = Number.isFinite(spacing) && spacing > 0 ? spacing : 16;
  return Math.min(c * s * s * s / Math.max(vol, 1), 1.25);
}

export interface SpawnLayout3 {
  nx: number;
  nz: number;
  layers: number;
  x0: number;
  z0: number;
  spacing: number;
  margin: number;
}

/**
 * Remplit d'abord toute la section X/Z du bac, puis monte le niveau.
 * Une empreinte centrale étroite laisse sinon des coins vides pendant de
 * longues secondes, même si le solveur finit par étaler le volume.
 */
export function spawnLayout3(
  target: number,
  boxW: number,
  boxH: number,
  boxD: number,
  spacing = 16,
  margin = 10,
  _fillH = 0.76
): SpawnLayout3 {
  const s = Number.isFinite(spacing) && spacing > 0 ? spacing : 16;
  const m = Number.isFinite(margin) && margin >= 0 ? margin : 10;
  const innerW = Math.max(s, boxW - 2 * m);
  const innerD = Math.max(s, boxD - 2 * m);
  const innerH = Math.max(s, boxH - 2 * m);
  const maxNx = Math.max(1, Math.floor(innerW / s));
  const maxNz = Math.max(1, Math.floor(innerD / s));
  const maxLayers = Math.max(1, Math.floor(innerH / s));
  const cap = maxNx * maxNz * maxLayers;
  const n = Math.max(1, Math.min(Math.trunc(Number.isFinite(target) ? target : 1), cap));
  const nx = maxNx;
  const nz = maxNz;
  const layers = Math.max(1, Math.min(Math.ceil(n / (nx * nz)), maxLayers));
  const footW = nx * s;
  const footD = nz * s;
  return {
    nx, nz, layers,
    x0: (innerW - footW) * 0.5,
    z0: (innerD - footD) * 0.5,
    spacing: s,
    margin: m
  };
}

const WG = 64;
export const GRID_SCAN_WORKGROUP_SIZE = 256;
export const GRID_SCAN_BLOCK_SIZE = GRID_SCAN_WORKGROUP_SIZE * 2;
export const ALIVE_HIERARCHICAL_THRESHOLD_3D = 32_768;
/** Deliberate memory ceiling: three main grids stay below 12 MiB in total. */
export const GRID_CELL_SOFT_MAX_3D = 1_048_576;

export interface GridScanDeviceLimits {
  maxStorageBufferBindingSize?: number;
  maxBufferSize?: number;
  maxComputeWorkgroupsPerDimension?: number;
}

export interface HierarchicalScanLevel {
  count: number;
  blockCount: number;
}

/** Pure hierarchy description, shared by allocation/orchestration tests. */
export function hierarchicalScanPlan(cellCount: number): HierarchicalScanLevel[] {
  if (!Number.isSafeInteger(cellCount) || cellCount < 1 || cellCount > 0xffff_fffe){
    throw new RangeError('grid scan cell count must be a positive u32-safe integer');
  }
  const levels: HierarchicalScanLevel[] = [];
  let count = cellCount;
  for (;;) {
    const blockCount = Math.ceil(count / GRID_SCAN_BLOCK_SIZE);
    levels.push({ count, blockCount });
    if (blockCount <= 1) return levels;
    count = blockCount;
  }
}

/** Adapter-safe ceiling for all grid buffers and dispatch dimensions. */
export function maxGridCells3D(limits: GridScanDeviceLimits): number {
  const finiteFloor = (value: number | undefined, fallback: number) =>
    Number.isFinite(value) && (value ?? 0) > 0 ? Math.floor(value as number) : fallback;
  const storageBytes = finiteFloor(limits.maxStorageBufferBindingSize, 128 * 1024 * 1024);
  const bufferBytes = finiteFloor(limits.maxBufferSize, 256 * 1024 * 1024);
  // gstart has one sentinel item in addition to the cells.
  const byBuffer = Math.max(0, Math.floor(Math.min(storageBytes, bufferBytes) / 4) - 1);
  // Offset/finalization kernels process one item per invocation (256 per group).
  const byDispatch = finiteFloor(limits.maxComputeWorkgroupsPerDimension, 65_535)
    * GRID_SCAN_WORKGROUP_SIZE;
  return Math.max(0, Math.min(GRID_CELL_SOFT_MAX_3D, byBuffer, byDispatch, 0xffff_fffe));
}

type F32 = Float32Array<ArrayBuffer>;
type U32 = Uint32Array<ArrayBuffer>;

export interface GPPipe { layout: GPUBindGroupLayout; pipe: GPUComputePipeline; }

interface GridScanGpuLevel extends HierarchicalScanLevel {
  params: GPUBuffer;
  input: GPUBuffer;
  output: GPUBuffer;
  blockSums: GPUBuffer;
}

interface ParticleCapacityGpuSet {
  pvBuf: GPUBuffer; velBuf: GPUBuffer; qqBuf: GPUBuffer; qvBuf: GPUBuffer;
  tmpBuf: GPUBuffer; tmp2Buf: GPUBuffer; velOldBuf: GPUBuffer; accBuf: GPUBuffer;
  outBuf: GPUBuffer; curlVBuf: GPUBuffer; lamBuf: GPUBuffer;
  aliveBuf: GPUBuffer; aliveDstBuf: GPUBuffer; sidxBuf: GPUBuffer;
  renderIndexBuf: GPUBuffer; smoothBuf?: GPUBuffer; gBuf?: GPUBuffer;
  aliveScanLevels: GridScanGpuLevel[];
  stageA: GPUBuffer;
}

export interface CapacityResizeResult3D {
  changed: boolean;
  previousCapacity: number;
  capacity: number;
  preservedCount: number;
}

export interface GpuPhysicalDiagnostics3D extends PhysicalState {
  centerOfMass?: number[];
  finitePositions: boolean;
  finiteVelocities: boolean;
  finiteBodies: boolean;
  outsideDomain: number;
  maxSpeed: number;
  maxBodySpeed: number;
}

export interface GpuDensityDiagnostics3D {
  maximumRelativeError: number;
  meanAbsoluteRelativeError: number;
  particleSamples: number;
  interiorMaximumRelativeError: number;
  interiorMeanAbsoluteRelativeError: number;
  interiorMeanSignedRelativeError: number;
  interiorParticleSamples: number;
}

function destroyBuffers(buffers: Iterable<GPUBuffer>): void {
  for (const buffer of buffers) buffer.destroy();
}

function allocateParticleCapacityGpuSet(
  device: GPUDevice,
  capacity: number,
  aniso: boolean,
  created: GPUBuffer[],
): ParticleCapacityGpuSet {
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
  const make = (size: number, bufferUsage: GPUBufferUsageFlags = usage) => {
    const buffer = device.createBuffer({ size, usage: bufferUsage });
    created.push(buffer);
    return buffer;
  };
  const pvBuf = make(capacity * 16);
  const velBuf = make(capacity * 16);
  const qqBuf = make(capacity * 16);
  const qvBuf = make(capacity * 16);
  const tmpBuf = make(capacity * 16);
  const tmp2Buf = make(capacity * 16);
  const velOldBuf = make(capacity * 16);
  const accBuf = make(capacity * 16);
  const outBuf = make(capacity * 16);
  const curlVBuf = make(capacity * 16);
  const lamBuf = make(capacity * 4);
  const aliveBuf = make(capacity * 4);
  const aliveDstBuf = make(capacity * 4);
  const sidxBuf = make(capacity * 4);
  const renderIndexBuf = make(capacity * 4);
  const smoothBuf = aniso ? make(capacity * 16) : undefined;
  const gBuf = aniso ? make(capacity * 32) : undefined;
  const aliveScanLevels: GridScanGpuLevel[] = [];
  let aliveScanInput = sidxBuf;
  for (const level of hierarchicalScanPlan(capacity)){
    const output = aliveScanLevels.length === 0 ? aliveDstBuf : make(level.count * 4);
    const blockSums = make(level.blockCount * 4);
    const params = make(16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    aliveScanLevels.push({ ...level, params, input: aliveScanInput, output, blockSums });
    aliveScanInput = blockSums;
  }
  const stageA = make(
    capacity * 16,
    GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  );
  return {
    pvBuf, velBuf, qqBuf, qvBuf, tmpBuf, tmp2Buf, velOldBuf, accBuf,
    outBuf, curlVBuf, lamBuf, aliveBuf, aliveDstBuf, sidxBuf,
    renderIndexBuf, smoothBuf, gBuf, aliveScanLevels, stageA,
  };
}

export interface Body3D {
  type: number; r: number; x: number; y: number; z: number;
  vx: number; vy: number; vz: number; ratio: number;
  wx: number; wy: number; wz: number; yaw: number;
  qx: number; qy: number; qz: number; qw: number;
  tx: number | null; ty: number | null; tz: number | null;
  id?: string;
}

// Bac 3D : boîte centrée en x/z, sol y=0
export interface ParticleCapacityBindings3D {
  capacity:number;pv:GPUBuffer;vel:GPUBuffer;readonly alive:GPUBuffer;out:GPUBuffer;readonly materialStateGPU?:GPUBuffer;
  smooth?:GPUBuffer;anisotropy?:GPUBuffer;renderIndex:GPUBuffer;
}
export type ParticleCapacityCommit3D=(()=>void)&{validate?:()=>unknown};
export class Sim3D {
  private ink?:PassiveInkGpu3D;
  private materialGate?:GpuExclusive3D;
  private materialClosed=false;
  private materialActivating=false;
  private materialGeneration=0;
  private materialIncomplete=false;
  private materialSeconds=0;
  private inkPhysicalRevision=0;
  private inkGeometryRevision=0;
  private inkRenderProducerRevision=0;
  private inkProducerPhysicalRevision=0;
  // Tracks the actual derivative publication even before M4 activation.
  private renderProducerCurrent=false;
  /** Internal M5 boundary: the callback must encode/submit before returning. */
  withInkRenderSource<T>(lease:GpuLease3D,use:(source:Readonly<InkRenderSource3D>)=>T):T{
    if(this.materialActivating)throw new MaterialError('busy');
    if(!this.ink)throw new MaterialError(this.materialClosed?'aborted':'unsupported');
    if(this.materialIncomplete||this.flex||this.ipbf)throw new MaterialError('unsupported');
    return this.ink.withRenderPublication(lease,publication=>{
      const owner=this.ink!,identity=this.inkSourceIdentity(publication.ownerGeneration);
      const source:Readonly<InkRenderSource3D>={identity,isBorrowed:()=>owner.renderBorrowed,isCurrent:(requireDerivatives=false)=>{
        if(this.ink!==owner||this.materialClosed||this.materialActivating||owner.closed||owner.terminalFaulted
          ||this.materialIncomplete||this.flex||this.ipbf)return false;
        return sameInkSourceIdentity3D(identity,this.inkSourceIdentity(publication.ownerGeneration))
          &&this.pvBuf===source.pv&&this.aliveBuf===source.alive&&owner.current===source.material&&this.statsBuf===source.counters
          &&source.boxMin.every((v,i)=>v===this.boxMin[i])&&source.boxMax.every((v,i)=>v===this.boxMax[i])
          &&(!requireDerivatives||(this.renderProducerCurrent&&!this.spawnRenderDirty
            &&this.inkProducerPhysicalRevision===this.inkPhysicalRevision
            &&source.proxies.positions===(this.smoothBuf??this.outBuf)&&source.proxies.anisotropy===this.gBuf
            &&source.proxies.renderIndices===this.renderIndexBuf&&source.proxies.renderIndirect===this.renderIndirectBuf
            &&source.proxies.selected===this.renderSelectionActive));
      },
        pv:this.pvBuf,alive:this.aliveBuf,material:publication.material,counters:this.statsBuf,
        materialStateGPU:publication.state,profile:this.ink!.profile,materialResidentBytes:this.ink!.residentBytes,
        seconds:this.materialSeconds,boxMin:[...this.boxMin],boxMax:[...this.boxMax],emitter:this.emitCenter3(),
        rocks:this.obstBuf,rockCount:this.rockN,bodies:this.bOutBuf,bodyCount:this.bodies.length,
        proxies:{positions:this.smoothBuf??this.outBuf,anisotropy:this.gBuf,renderIndices:this.renderIndexBuf,
          renderIndirect:this.renderIndirectBuf,selected:this.renderSelectionActive,
          ready:this.renderProducerCurrent&&!this.spawnRenderDirty&&this.inkProducerPhysicalRevision===this.inkPhysicalRevision},lease};
      const result=use(source);
      if(!sameInkSourceIdentity3D(identity,this.inkSourceIdentity(publication.ownerGeneration))
        ||source.boxMin.some((v,i)=>v!==this.boxMin[i])||source.boxMax.some((v,i)=>v!==this.boxMax[i]))throw new MaterialError('stale');
      return result;
    });
  }
  private inkSourceIdentity(ownerGeneration:number):InkSourceIdentity3D{
    return Object.freeze({sessionGeneration:this.materialGeneration,ownerGeneration,materialEpoch:this.ink!.epoch,
      submittedMaterialRevision:this.ink!.submittedRevision,physicalRevision:this.inkPhysicalRevision,
      geometryRevision:this.inkGeometryRevision,renderProducerRevision:this.inkRenderProducerRevision,capacity:this.CAP});
  }

  private inkSeedPublished():void{
    if(!this.ink)return;
    this.inkPhysicalRevision++;this.inkGeometryRevision++;this.inkRenderProducerRevision++;
    this.inkProducerPhysicalRevision=this.inkPhysicalRevision;
  }
  get materialEnabled(){return !!this.ink&&!this.ink.closed;}
  get materialBusy(){return this.materialActivating||!!this.materialGate?.busy;}
  get materialNeedsFlush(){return !!this.ink?.needsFlush;}
  get materialJournalNeedsDrain(){return !!this.ink?.journalNeedsDrain;}
  get materialState():Readonly<InkMaterialState3D>{return this.ink?.status??{enabled:false,epoch:0,revision:0,submittedRevision:0,executedRevision:0,capacity:this.CAP,residentBytes:0,faulted:false,closed:this.materialClosed};}
  private materialSources():InkMaterialSources3D{return {pv:this.pvBuf,vel:this.velBuf,alive:this.aliveBuf,aliveDst:this.aliveDstBuf,counters:this.statsBuf,sidx:this.sidxBuf,gstart:this._gstart,nCells:this._nc};}
  private materialSync<T>(operation:(lease?:GpuLease3D)=>T,provided?:GpuLease3D,allowFault=false):T{
    if(this.ink?.renderBorrowed)throw new MaterialError('busy');
    if(!this.ink&&!this.materialActivating)return operation(provided);
    if(this.materialClosed)throw new MaterialError('aborted');
    if(this.ink?.terminalFaulted&&!allowFault)throw new MaterialError('faulted');
    const gate=this.materialGate!;const lease=provided??gate.tryAcquire('material-encode');if(!lease)throw new MaterialError('busy');
    try{gate.check(lease);return operation(lease);}finally{if(!provided)gate.release(lease);}
  }
  private async materialOwned<T>(kind:string,operation:(lease?:GpuLease3D)=>Promise<T>,signal?:AbortSignal,provided?:GpuLease3D,allowFault=false):Promise<T>{
    if(this.ink?.renderBorrowed)throw new MaterialError('busy');
    if(!this.ink){if(this.materialActivating)throw new MaterialError('busy');return operation(provided);}
    return this.ink.owned(kind,async lease=>{if(kind==='material-physical-read'){await this.ink!.readDiagnostics(signal,true);if(this.ink!.terminalFaulted)throw new MaterialError('faulted');}return operation(lease);},signal,provided,allowFault,['material-reset','material-growth','material-regrid'].includes(kind));
  }
  preflightMaterialSteps(steps:number,maxPass=99,lease?:GpuLease3D,dt?:number):MaterialPreflight3D{
    if(this.materialActivating||this.ink?.renderBorrowed)return {ok:false,reason:'busy'};
    if(!this.ink)return {ok:true};
    if(!Number.isSafeInteger(steps)||steps<0||(dt!==undefined&&(!Number.isFinite(dt)||dt<0)))return {ok:false,reason:'invalid'};
    if(this.materialClosed)return {ok:false,reason:'aborted'};
    if(this.ink.terminalFaulted)return {ok:false,reason:'faulted'};
    if(!Number.isFinite(maxPass)||maxPass<99||this.materialIncomplete||this.flex||this.ipbf)return {ok:false,reason:'unsupported'};
    if(lease){try{this.materialGate!.check(lease);}catch{return {ok:false,reason:'aborted'};}}else if(this.materialGate?.busy||this.materialActivating)return {ok:false,reason:'busy'};
    if(!Number.isSafeInteger(this.N)||this.N<0||this.N>this.CAP||!Number.isFinite(this.tap.acc)||this.tap.acc<0||!Number.isFinite(this.tap.rate)||this.tap.rate<0)return {ok:false,reason:'invalid'};
    if(steps===0||dt===0)return {ok:true};
    // Admission remains valid if UI tap/pour settings change between awaited ticks.
    return this.ink.preflight(steps,steps*this.CAP);
  }
  async enablePassiveInk(profile:InkProfile,signal?:AbortSignal,provided?:GpuLease3D):Promise<MaterialResult>{
    if(this.materialClosed||signal?.aborted)return {ok:false,reason:'aborted'};
    const invalid=validateInkProfile(profile&&Number.isFinite(profile.diffusionPerSecond)&&profile.diffusionPerSecond>0?{...profile,diffusionPerSecond:0}:profile);if(invalid)return {ok:false,reason:invalid};
    if(profile.diffusionPerSecond!==0||this.flex||this.ipbf||this.materialIncomplete)return {ok:false,reason:'unsupported'};
    if(this.materialActivating||this.ink?.renderBorrowed)return {ok:false,reason:'busy'};
    if(this.ink)return equalInkProfile(profile,this.ink.profile)?this.ink.result():{ok:false,reason:'unsupported'};
    this.materialGate??=new GpuExclusive3D();const gate=this.materialGate;let lease:GpuLease3D|undefined;let candidate:PassiveInkGpu3D|undefined;
    const generation=this.materialGeneration;this.materialActivating=true;
    try{lease=provided??await gate.acquire('material-enable',{signal});gate.check(lease);signal?.throwIfAborted();
      if(this._pollPromise)await this._pollPromise;await this.device.queue.onSubmittedWorkDone();gate.check(lease);
      if(this.materialClosed||generation!==this.materialGeneration)throw new MaterialError('aborted');
      candidate=new PassiveInkGpu3D(nextMaterialEpoch(),profile,this.device,gate,this.CAP,this.materialSources());await candidate.initialize(signal);gate.check(lease);
      if(this.materialClosed||generation!==this.materialGeneration)throw new MaterialError('aborted');
      this.ink=candidate;candidate=undefined;return this.ink.result();
    }catch(error){candidate?.destroy();return {ok:false,reason:signal?.aborted||this.materialClosed?'aborted':error instanceof MaterialError?error.reason:error instanceof RenderAllocationError3D&&error.reason==='budget'?'budget':'allocation'};}
    finally{this.materialActivating=false;if(lease&&!provided)gate.release(lease);}
  }
  addInk(command:InkCommand,lease?:GpuLease3D):MaterialResult{
    if(!this.ink)return {ok:false,reason:this.materialClosed?'aborted':'unsupported'};
    try{return this.materialSync(()=>this.ink!.add(command),lease);}catch(error){return {ok:false,reason:error instanceof MaterialError?error.reason:'aborted'};}
  }
  setInkEmitter(value:number,lease?:GpuLease3D):MaterialResult{
    if(!this.ink)return {ok:false,reason:this.materialClosed?'aborted':'unsupported'};
    try{return this.materialSync(()=>this.ink!.setEmitter(value),lease);}catch(error){return {ok:false,reason:error instanceof MaterialError?error.reason:'aborted'};}
  }
  async flushMaterialCommands(signal?:AbortSignal,lease?:GpuLease3D):Promise<MaterialResult>{
    if(!this.ink)return {ok:false,reason:this.materialClosed?'aborted':'unsupported'};
    try{await this.ink.flush(signal,lease);return this.ink.result();}catch(error){return {ok:false,reason:error instanceof MaterialError?error.reason:signal?.aborted?'aborted':'allocation'};}
  }
  async drainMaterialJournal(signal?:AbortSignal,lease?:GpuLease3D):Promise<MaterialResult>{
    if(!this.ink)return {ok:false,reason:this.materialClosed?'aborted':'unsupported'};
    try{await this.ink.drainJournal(signal,lease);return this.ink.result();}catch(error){return {ok:false,reason:error instanceof MaterialError?error.reason:signal?.aborted?'aborted':'allocation'};}
  }
  async validateMaterialState(signal?:AbortSignal,lease?:GpuLease3D):Promise<MaterialResult>{
    if(!this.ink)return {ok:false,reason:this.materialClosed?'aborted':'unsupported'};
    try{await this.ink.owned('material-diagnostic',async()=>{await this.ink!.readDiagnostics(signal,true);if(this.ink!.terminalFaulted)throw new MaterialError('faulted');},signal,lease);return this.ink.result();}
    catch(error){return {ok:false,reason:error instanceof MaterialError?error.reason:signal?.aborted?'aborted':'allocation'};}
  }
  async getMaterialSnapshot(signal?:AbortSignal,lease?:GpuLease3D):Promise<MaterialSnapshot3DV1>{
    if(!this.ink)throw new MaterialError(this.materialClosed?'aborted':'unsupported');return this.ink.snapshot(()=>this.materialSeconds,signal,lease);
  }
  invalidateMaterialReads(){if(this.ink?.renderBorrowed)throw new MaterialError('busy');this.materialGeneration++;this.ink?.invalidateReads();}
  disposePassiveInk(){if(this.ink?.renderBorrowed)throw new MaterialError('busy');this.materialClosed=true;this.materialGeneration++;this.ink?.destroy();}
  async resetPassiveInkWater(frac=1,signal?:AbortSignal,lease?:GpuLease3D):Promise<void>{
    if(this.ink&&(!Number.isFinite(frac)||frac<0||frac>1))throw new MaterialError('invalid');
    this.invalidateMaterialReads();await this.materialOwned('material-reset',async owned=>{signal?.throwIfAborted();await this.device.queue.onSubmittedWorkDone();signal?.throwIfAborted();if(owned)this.materialGate!.check(owned);this.spawn(frac,owned);},signal,lease,true);
  }

  device: GPUDevice;
  gpu = true;
  dim = 3;
  CAP: number;
  N = 0;
  aliveN = 0;
  waterBallSeed = false;
  maxN = 3200;
  tap: { on: boolean; rate: number; acc: number; x: number; z: number };
  pour: { x: number; y: number; z: number } | null;
  bodies: Body3D[] = [];
  _bodyDirty = true;
  private spawnRenderDirty = false;
  _rockDirty = true;
  mouse: { on: boolean; force: number; ro: [number, number, number]; rd: [number, number, number]; mv: [number, number, number]; rad: number };
  lastErr: string | null = null;

  boxMin: [number, number, number];
  boxMax: [number, number, number];

  pvBuf!: GPUBuffer; velBuf!: GPUBuffer; qqBuf!: GPUBuffer; qvBuf!: GPUBuffer;
  tmpBuf!: GPUBuffer; tmp2Buf!: GPUBuffer; velOldBuf!: GPUBuffer; accBuf!: GPUBuffer;
  outBuf!: GPUBuffer; curlVBuf!: GPUBuffer; lamBuf!: GPUBuffer; aliveBuf!: GPUBuffer;
  aliveDstBuf!: GPUBuffer; sidxBuf!: GPUBuffer; statsBuf!: GPUBuffer; paramsBuf!: GPUBuffer;
  mouseBuf!: GPUBuffer; bStateBuf!: GPUBuffer; bCtlBuf!: GPUBuffer; bOutBuf!: GPUBuffer;
  bAccBuf!: GPUBuffer; obstBuf!: GPUBuffer; indirectBuf!: GPUBuffer;
  renderIndexBuf!: GPUBuffer; renderStatsBuf!: GPUBuffer; renderIndirectBuf!: GPUBuffer;

  rocks: F32; rockN = 0;
  floorOn = 1.0;
  iters = 3;
  /** Expérimental : V7 rejette 2 itérations sur la qualité, donc 3 reste le défaut produit. */
  adaptiveIterations = false;
  /** V8 expérimental : le gate GTX 1070 rejette le gain, le graphe legacy reste produit. */
  optimizeJacobiPingPong = false;
  _errStreak = 0;
  densityErr?: number;
  densityMeanError?: number;
  densityTargetScale = 1;
  spawnMax = 0;
  boxScale = 1;
  surfaceRenderSelection = true;
  renderSelectionActive = false;
  renderSelectedN = 0;
  renderSurfaceN = 0;
  renderInteriorStride = 1;
  vorticityPassActive = true;
  hierarchicalAliveScanActive = false;
  hierarchicalAliveScanSteps = 0;
  emittedTotal = 0;
  subgroupScanActive = false;
  capacityResizeCount = 0;
  ipbf = false;
  ipbfInteriorTension = false;
  ipbfDamping = false;
  gravityMode: GravityMode3D = 'earth';
  diagnosticForceOverrides: { gravity: number; vorticity: number; cohesion: number } | null = null;

  gw = 1; gh = 1; gz = 1; _nc = 0;
  _gcount!: GPUBuffer; _gstart!: GPUBuffer; _gcur!: GPUBuffer;
  _gridScanLevels: GridScanGpuLevel[] = [];
  _aliveScanLevels: GridScanGpuLevel[] = [];
  _aliveScanActiveLevels = 0;
  _pollBusy = false;
  _pollPromise?: Promise<void>;
  _pollTick = 0;
  _gen = 0;
  _zeroStats?: U32; _zeroBAcc?: U32;
  private _seedStats?: U32;
  private _seedSurfaceColumns?: U32;

  _spawnData: F32; _spawnAlive: U32; _zeroVel: F32;
  _bdArr: F32; _ctlArr: F32; _mouseArr: F32;
  _aliveScanParamWords: U32;

  _stageA!: GPUBuffer; _stageB!: GPUBuffer;
  surfaceColumnsBuf!: GPUBuffer;
  bodyColumnsBuf!: GPUBuffer;
  measuredWaterLevel: number | null = null;
  _gpuProfiler: GpuPassProfiler;
  _bgCache!: Map<string, GPUBindGroup>;
  _entries!: Record<string, GPUBuffer[]>;
  _prm?: UniformViews;
  _hc?: [number, number, number];
  _maxPass?: number;
  _passCount = 0;
  _capacityResizePromise?: Promise<CapacityResizeResult3D>;
  _regridPromise?: Promise<void>;

  kGridCount!: GPPipe; kGridCountSubgroup?: GPPipe; kGridScan!: GPPipe; kGridScanSubgroup?: GPPipe; kGridScanAdd!: GPPipe;
  kGridScanFinalize!: GPPipe; kGridScatter!: GPPipe; kGridOrder!: GPPipe;
  kGridReorderA!: GPPipe; kGridReorderB!: GPPipe;
  kPredict!: GPPipe; kLambda!: GPPipe; kDensityAudit!: GPPipe; kDeltaCalc!: GPPipe; kDeltaApply!: GPPipe;
  kIpbfConstraint?: GPPipe; kIpbfNewton?: GPPipe; kIpbfApply?: GPPipe;
  kIpbfNewtonDamped?: GPPipe; kIpbfApplyDamped?: GPPipe; kIpbfFinalizeDamped?: GPPipe;
  kFinalize!: GPPipe; kVelSave!: GPPipe; kCurl!: GPPipe; kVCCCalc!: GPPipe; kVCCApply!: GPPipe;
  kAliveFlags!: GPPipe; kAliveFinalize!: GPPipe; kAliveScan!: GPPipe;
  kCompactA!: GPPipe; kCompactVelA!: GPPipe; kCompactB!: GPPipe; kCompactVelB!: GPPipe;
  kRenderPack!: GPPipe; kFillIndirect!: GPPipe;
  kRenderSelect!: GPPipe; kFillRenderIndirect!: GPPipe;
  kBodyAccum!: GPPipe; kBodyInt!: GPPipe; kBodyPush!: GPPipe; kBodyPack!: GPPipe;
  kSolidPredict?: GPPipe; kSolidCollide?: GPPipe; kShapeMatch?: GPPipe; kSolidPush?: GPPipe;
  solidBuf?: GPUBuffer; solidVelBuf?: GPUBuffer; solidRestBuf?: GPUBuffer;
  _solidDirty = true;
  kRockAccum?: GPPipe; kRockInt?: GPPipe; kWwCluster?: GPPipe;
  rockVelBuf?: GPUBuffer; rAccBuf?: GPUBuffer; rCtlBuf?: GPUBuffer;
  rockHeld = -1;
  _rCtlArr?: F32;
  _zeroRAcc?: U32;
  kWwEmit!: GPPipe; kWwStep!: GPPipe; kWwBody?: GPPipe; kWwRock?: GPPipe;
  kAniso?: GPPipe;
  aniso = true;
  flex = false;
  shapeK = SHAPE_STIFF;
  gBuf?: GPUBuffer;
  smoothBuf?: GPUBuffer;
  wwBuf!: GPUBuffer; wwPrmBuf!: GPUBuffer;
  wwScale = 1;
  _zeroWw?: F32;
  _wwPrm?: Float32Array<ArrayBuffer>;
  _wwZero!: U32;

  static async create(device: GPUDevice, opts?: {
    aniso?: boolean; flex?: boolean; ipbf?: boolean; ipbfInteriorTension?: boolean; ipbfDamping?: boolean; capacity?: number; subgroupScan?: boolean; materialGate?:GpuExclusive3D; signal?: AbortSignal;
  }){
    const sim = new Sim3D(device, opts);
    await sim._init(opts?.signal);
    return sim;
  }

  constructor(device: GPUDevice, opts?: {
    aniso?: boolean; flex?: boolean; ipbf?: boolean; ipbfInteriorTension?: boolean; ipbfDamping?: boolean; capacity?: number; subgroupScan?: boolean; materialGate?:GpuExclusive3D;
  }){
    this.device = device;
    this.materialGate=opts?.materialGate;
    this._gpuProfiler = new GpuPassProfiler(device);
    this.gpu = true;
    this.dim = 3;
    this.CAP = fitParticleCapacity3D(opts?.capacity, device.limits);
    this.N = 0;
    this.aliveN = 0;
    this.maxN = 6000;
    this.tap = { on: false, rate: 600, acc: 0, x: 0.3, z: 0.5 };
    this.pour = null;
    this.bodies = [];
    this._bodyDirty = true;
    this._rockDirty = true;
    this.mouse = { on:false, force:0, ro:[0,0,0], rd:[0,1,0], mv:[0,0,0], rad:90 };
    this.lastErr = null;
    this.aniso = opts?.aniso !== false;
    this.flex = !!opts?.flex;
    this.ipbf = !!opts?.ipbf && !this.flex;
    this.ipbfInteriorTension = this.ipbf && !!opts?.ipbfInteriorTension;
    this.ipbfDamping = this.ipbf && !!opts?.ipbfDamping;
    this.subgroupScanActive = opts?.subgroupScan === true && device.features.has('subgroups');

    // bac : 440 x 300 x 440
    this.boxMin = [-220, 0, -220];
    this.boxMax = [220, 300, 220];
    this.spawnMax = this.spawnCapacity();

    device.lost?.then(info => { this.lastErr = 'lost: ' + (info.reason || ''); this.disposePassiveInk(); });
    device.addEventListener?.('uncapturederror', e => {
      this.lastErr = (e.error && e.error.message) || String(e.error || e);
    });

    const cap = this.CAP;
    this._rCtlArr   = new Float32Array(MAX_ROCKS * 4);
    this.rocks = new Float32Array(MAX_ROCKS * 4);
    this.rockN = 0;
    this.floorOn = 1.0;
    this.iters = 3;
    this._errStreak = 0;
    this.densityErr = 0;
    this.densityMeanError = 0;
    this.wwScale = 1;
    this._zeroWw = new Float32Array(CAP_WW_MAX * 8);
    this._wwZero = new Uint32Array([0]);

    this.gw = 1; this.gh = 1; this.gz = 1;
    this._nc = 0;
    this._pollBusy = false;
    // compteur de génération : ignore les polls périmés après spawn()
    this._gen = 0;

    // tampons réutilisés (aucune allocation par frame ni par spawn)
    this._spawnData = new Float32Array(cap * 4);
    this._spawnAlive = new Uint32Array(cap);
    this._zeroVel = new Float32Array(cap * 4);
    this._bdArr = new Float32Array(MAX_BODIES_3 * 16);
    this._ctlArr = new Float32Array(MAX_BODIES_3 * 4);
    this._mouseArr = new Float32Array(12);
    this._aliveScanParamWords = new Uint32Array(4);
  }

  async _init(signal?: AbortSignal){
    await this._gpuProfiler.allocate(signal);
    await this.allocateSimulationBuffers(signal);
    await this._mkPipelines(signal);
    signal?.throwIfAborted();
    await this.regrid(signal);
    if (this._nc === 0) throw new Error(this.lastErr || 'allocation grille 3D impossible');
  }

  /**
   * Buffers de simulation initiaux. Publiés après les scopes, hors plafond
   * 384/768. La grille, le profiler et les buffers GPU de la simulation 2D
   * passent par les mêmes scopes et restent hors de ce plafond. Le profiler
   * n'alloue que si `timestamp-query` est actif.
   */
  async allocateSimulationBuffers(signal?: AbortSignal): Promise<void> {
    if (this.pvBuf && this._stageB) return;
    signal?.throwIfAborted();
    const device = this.device;
    const created: GPUBuffer[] = [];
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    const uniform = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    const make = (size: number, usage: GPUBufferUsageFlags = storage) => {
      const buffer = device.createBuffer({ size, usage });
      created.push(buffer);
      return buffer;
    };
    const owned = await checkedRenderTargetAllocation3D(device, () => {
      const particles = allocateParticleCapacityGpuSet(device, this.CAP, this.aniso, created);
      const statsBuf = make(64);
      const surfaceColumnsBuf = make(WATER_LEVEL_CELLS_3D * 4);
      const bodyColumnsBuf = make(WATER_LEVEL_CELLS_3D * 4);
      const paramsBuf = make(SIMPARAMS3_SIZE, uniform);
      const mouseBuf = make(48, uniform);
      const bStateBuf = make(MAX_BODIES_3 * 4 * 16);
      const bCtlBuf = make(MAX_BODIES_3 * 4 * 4);
      const bOutBuf = make(MAX_BODIES_3 * 64);
      const bAccBuf = make(MAX_BODIES_3 * 8 * 4);
      const obstBuf = make(MAX_ROCKS * 16);
      const rockVelBuf = make(MAX_ROCKS * 16);
      const rAccBuf = make(MAX_ROCKS * 8 * 4);
      const rCtlBuf = make(MAX_ROCKS * 16);
      const solidBuf = this.flex ? make(MAX_SOLID * 16) : undefined;
      const solidVelBuf = this.flex ? make(MAX_SOLID * 16) : undefined;
      const solidRestBuf = this.flex ? make(MAX_SOLID * 16) : undefined;
      const wwBuf = make(CAP_WW_MAX * 32);
      const wwPrmBuf = make(16, uniform);
      const indirectBuf = make(16, GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
      const renderStatsBuf = make(16);
      const renderIndirectBuf = make(16, GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
      const stageB = make(
        64 + MAX_BODIES_3 * 64 + MAX_ROCKS * 32 + WATER_LEVEL_CELLS_3D * 4,
        GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      );
      const corners = new Uint32Array([CORNERS_PER_PARTICLE, 0, 0, 0]);
      device.queue.writeBuffer(indirectBuf, 0, corners);
      device.queue.writeBuffer(renderIndirectBuf, 0, corners);
      device.queue.writeBuffer(renderStatsBuf, 0, new Uint32Array(4));
      device.queue.writeBuffer(statsBuf, 0, new Uint32Array(16));
      return {
        particles, statsBuf, surfaceColumnsBuf, bodyColumnsBuf, paramsBuf, mouseBuf,
        bStateBuf, bCtlBuf, bOutBuf, bAccBuf, obstBuf, rockVelBuf, rAccBuf, rCtlBuf,
        solidBuf, solidVelBuf, solidRestBuf, wwBuf, wwPrmBuf,
        indirectBuf, renderStatsBuf, renderIndirectBuf, stageB,
      };
    }, () => { destroyBuffers(created); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) { destroyBuffers(created); throw error; }
    this.adoptParticleCapacity(owned.particles);
    this.statsBuf = owned.statsBuf;
    this.surfaceColumnsBuf = owned.surfaceColumnsBuf;
    this.bodyColumnsBuf = owned.bodyColumnsBuf;
    this.paramsBuf = owned.paramsBuf;
    this.mouseBuf = owned.mouseBuf;
    this.bStateBuf = owned.bStateBuf;
    this.bCtlBuf = owned.bCtlBuf;
    this.bOutBuf = owned.bOutBuf;
    this.bAccBuf = owned.bAccBuf;
    this.obstBuf = owned.obstBuf;
    this.rockVelBuf = owned.rockVelBuf;
    this.rAccBuf = owned.rAccBuf;
    this.rCtlBuf = owned.rCtlBuf;
    this.solidBuf = owned.solidBuf;
    this.solidVelBuf = owned.solidVelBuf;
    this.solidRestBuf = owned.solidRestBuf;
    this.wwBuf = owned.wwBuf;
    this.wwPrmBuf = owned.wwPrmBuf;
    this.indirectBuf = owned.indirectBuf;
    this.renderStatsBuf = owned.renderStatsBuf;
    this.renderIndirectBuf = owned.renderIndirectBuf;
    this._stageB = owned.stageB;
  }

  private adoptParticleCapacity(set: ParticleCapacityGpuSet): void {
    this.pvBuf = set.pvBuf;
    this.velBuf = set.velBuf;
    this.qqBuf = set.qqBuf;
    this.qvBuf = set.qvBuf;
    this.tmpBuf = set.tmpBuf;
    this.tmp2Buf = set.tmp2Buf;
    this.velOldBuf = set.velOldBuf;
    this.accBuf = set.accBuf;
    this.outBuf = set.outBuf;
    this.curlVBuf = set.curlVBuf;
    this.lamBuf = set.lamBuf;
    this.aliveBuf = set.aliveBuf;
    this.aliveDstBuf = set.aliveDstBuf;
    this.sidxBuf = set.sidxBuf;
    this.renderIndexBuf = set.renderIndexBuf;
    this.smoothBuf = set.smoothBuf;
    this.gBuf = set.gBuf;
    this._aliveScanLevels = set.aliveScanLevels;
    this._stageA = set.stageA;
  }

  /**
   * Grows all particle-capacity resources between frames while preserving the
   * canonical particle state. M4 also copies existing render derivatives so a
   * paused renderer can consume the candidate immediately, without a step.
   */
  async growCapacity(requested:number,signal?:AbortSignal,prepareBindings?:(next:ParticleCapacityBindings3D)=>ParticleCapacityCommit3D,lease?:GpuLease3D):Promise<CapacityResizeResult3D>{
    return this.materialOwned('material-growth',owned=>this.growCapacityUnreserved(requested,signal,prepareBindings,owned),signal,lease);
  }
  private async growCapacityUnreserved(requested: number, signal?: AbortSignal,prepareBindings?:(next:ParticleCapacityBindings3D)=>ParticleCapacityCommit3D,lease?:GpuLease3D): Promise<CapacityResizeResult3D> {
    if (this._capacityResizePromise) await this._capacityResizePromise;
    signal?.throwIfAborted();
    const pending = this._growCapacity(requested, signal,prepareBindings,lease);
    this._capacityResizePromise = pending;
    try {
      return await pending;
    } finally {
      if (this._capacityResizePromise === pending) this._capacityResizePromise = undefined;
    }
  }

  private capacityBindings(set:ParticleCapacityGpuSet,capacity:number,material?:MaterialResources3D):ParticleCapacityBindings3D{
    return {capacity,pv:set.pvBuf,vel:set.velBuf,alive:set.aliveBuf,...(material?{materialStateGPU:material.state}:{}),out:set.outBuf,smooth:set.smoothBuf,anisotropy:set.gBuf,renderIndex:set.renderIndexBuf};
  }
  private prepareCapacityEntries(set:ParticleCapacityGpuSet,capacity:number):{entries:Record<string,GPUBuffer[]>;cache:Map<string,GPUBindGroup>}{
    const stage=Object.create(this) as Sim3D;stage._bgCache=new Map();stage.CAP=capacity;stage.adoptParticleCapacity(set);stage._buildEntries();stage.prepareAllGroups();
    return {entries:stage._entries,cache:stage._bgCache};
  }
  private prepareAllGroups():void{
    const fields=this as unknown as Record<string,unknown>;
    const aliases:Record<string,string>={gridCountPredicted:'kGridCount',gridCountFinal:'kGridCount',gridScatterPredicted:'kGridScatter',gridScatterFinal:'kGridScatter',lambdaAlt:'kLambda',deltaCalcAlt:'kDeltaCalc',finalizeAlt:'kFinalize',vccCalc:'kVCCCalc',vccApply:'kVCCApply'};
    for(const name of Object.keys(this._entries)){
      let field=aliases[name]??'k'+name[0].toUpperCase()+name.slice(1);
      if(/^(grid|alive)ScanAdd[0-9]+$/.test(name))field='kGridScanAdd';
      else if(/^(grid|alive)Scan[0-9]+$/.test(name))field=this.subgroupScanActive&&this.kGridScanSubgroup?'kGridScanSubgroup':'kGridScan';
      else if(name==='gridCountPredicted'||name==='gridCountFinal')field=this.subgroupScanActive&&this.kGridCountSubgroup?'kGridCountSubgroup':'kGridCount';
      const pipeline=fields[field] as GPPipe|undefined;if(!pipeline)throw new Error('Missing candidate pipeline '+name);this._bg(name,pipeline);
    }
  }
  private async _growCapacity(requested:number,signal?:AbortSignal,prepareBindings?:(next:ParticleCapacityBindings3D)=>ParticleCapacityCommit3D,lease?:GpuLease3D):Promise<CapacityResizeResult3D>{
    signal?.throwIfAborted();const currentOwner=this.ink,currentEpoch=this.ink?.epoch;const previousCapacity=this.CAP,capacity=fitParticleCapacity3D(requested,this.device.limits);
    let preservedCount=Math.min(this.aliveN||this.N,previousCapacity,capacity);
    if(this.ink?.hasCommands)throw new MaterialError('busy');
    if(this.ink){const words=await this.ink.readDiagnostics(signal,true);if(this.ink.terminalFaulted)throw new MaterialError('faulted');preservedCount=words[0];this.ink.checkBudget(this.ink.residentBytes,materialLayout3D(capacity,this.device.limits.minUniformBufferOffsetAlignment).residentBytes);}
    if(capacity<=previousCapacity)return {changed:false,previousCapacity,capacity:previousCapacity,preservedCount};
    if(!this.ink&&this._pollPromise)await this._pollPromise;signal?.throwIfAborted();await this.device.queue.onSubmittedWorkDone();signal?.throwIfAborted();if(lease)this.materialGate!.check(lease);
    const created:GPUBuffer[]=[];let next:ParticleCapacityGpuSet|undefined,material:MaterialResources3D|undefined;
    let entries:{entries:Record<string,GPUBuffer[]>;cache:Map<string,GPUBindGroup>}|undefined,commitConsumer:ParticleCapacityCommit3D|undefined;
    let spawnData:Float32Array<ArrayBuffer>,spawnAlive:Uint32Array<ArrayBuffer>,zeroVel:Float32Array<ArrayBuffer>;
    const scoped=this.ink?checkedMaterialAllocation3D:checkedRenderTargetAllocation3D;
    try{
      next=await scoped(this.device,()=>allocateParticleCapacityGpuSet(this.device,capacity,this.aniso,created),()=>destroyBuffers(created),signal);
      const candidate=next;
      await scoped(this.device,()=>{
        spawnData=new Float32Array(capacity*4);spawnAlive=new Uint32Array(capacity);zeroVel=new Float32Array(capacity*4);
        if(this.ink){const source={...this.materialSources(),pv:candidate.pvBuf,vel:candidate.velBuf,alive:candidate.aliveBuf,aliveDst:candidate.aliveDstBuf,sidx:candidate.sidxBuf};material=this.ink.prepareGrowth(capacity,source);entries=this.prepareCapacityEntries(candidate,capacity);}
        commitConsumer=prepareBindings?.(this.capacityBindings(candidate,capacity,material));
      },()=>{if(material){currentOwner!.destroyResources(material);material=undefined;}},signal);
      const slots=this.ink?previousCapacity:Math.min(this.N,previousCapacity,capacity);
      await scoped(this.device,()=>{
        if(slots>0){const e=this.device.createCommandEncoder();e.copyBufferToBuffer(this.pvBuf,0,candidate.pvBuf,0,slots*16);e.copyBufferToBuffer(this.velBuf,0,candidate.velBuf,0,slots*16);e.copyBufferToBuffer(this.aliveBuf,0,candidate.aliveBuf,0,slots*4);
          if(this.ink){e.copyBufferToBuffer(this.outBuf,0,candidate.outBuf,0,previousCapacity*16);e.copyBufferToBuffer(this.renderIndexBuf,0,candidate.renderIndexBuf,0,previousCapacity*4);
            if(this.smoothBuf&&candidate.smoothBuf)e.copyBufferToBuffer(this.smoothBuf,0,candidate.smoothBuf,0,previousCapacity*16);
            if(this.gBuf&&candidate.gBuf)e.copyBufferToBuffer(this.gBuf,0,candidate.gBuf,0,previousCapacity*32);this.ink.encodeGrowth(e,material!);}
          this.device.queue.submit([e.finish()]);}
      },()=>{},signal);
      await this.device.queue.onSubmittedWorkDone();signal?.throwIfAborted();if(lease)this.materialGate!.check(lease);if(this.materialClosed&&this.ink)throw new MaterialError('aborted');if(this.ink!==currentOwner||this.ink?.epoch!==currentEpoch||this.CAP!==previousCapacity)throw new MaterialError('stale');
      const validation=commitConsumer?.validate?.();if(validation&&typeof (validation as {then?:unknown}).then==='function')throw new MaterialError('invalid');
      signal?.throwIfAborted();if(lease)this.materialGate!.check(lease);if(this.materialClosed&&currentOwner)throw new MaterialError('aborted');if(this.ink!==currentOwner||this.ink?.epoch!==currentEpoch||this.CAP!==previousCapacity)throw new MaterialError('stale');
    }catch(error){if(next)destroyBuffers(created);if(material)currentOwner!.destroyResources(material);throw error;}
    const oldBuffers=new Set<GPUBuffer>([this.pvBuf,this.velBuf,this.qqBuf,this.qvBuf,this.tmpBuf,this.tmp2Buf,this.velOldBuf,this.accBuf,this.outBuf,this.curlVBuf,this.lamBuf,this.aliveBuf,this.aliveDstBuf,this.sidxBuf,this.renderIndexBuf,this._stageA]);
    if(this.smoothBuf)oldBuffers.add(this.smoothBuf);if(this.gBuf)oldBuffers.add(this.gBuf);
    for(const level of this._aliveScanLevels)for(const buffer of [level.params,level.input,level.output,level.blockSums])oldBuffers.add(buffer);
    // Everything above can fail; the common publication below contains no await/allocation.
    const retireMaterial=material?this.ink!.adoptGrowth(material):undefined;
    this.CAP=capacity;this.adoptParticleCapacity(next!);this._aliveScanActiveLevels=0;this._spawnData=spawnData!;this._spawnAlive=spawnAlive!;this._zeroVel=zeroVel!;
    this.N=this.ink?preservedCount:Math.min(this.N,capacity);this.aliveN=this.ink?preservedCount:Math.min(this.aliveN,capacity);this.maxN=Math.min(this.maxN,capacity);this.renderSelectedN=Math.min(this.renderSelectedN,capacity);this.renderSurfaceN=Math.min(this.renderSurfaceN,capacity);
    if(entries){this._entries=entries.entries;this._bgCache=entries.cache;}else this._buildEntries();commitConsumer?.();this.capacityResizeCount++;
    if(this.ink)this.inkRenderProducerRevision++;
    destroyBuffers(oldBuffers);retireMaterial?.();return {changed:true,previousCapacity,capacity,preservedCount};
  }

  async _mkPipelines(signal?: AbortSignal){
    const d = this.device;
    const mkPipe = async (name: string, code: string, kinds: string[]): Promise<GPPipe> => {
      signal?.throwIfAborted();
      const mod = d.createShaderModule({ label: 'sim3d.' + name, code });
      const info = await Promise.race<GPUCompilationInfo | null>([
        mod.getCompilationInfo(),
        new Promise(r => setTimeout(() => r(null), 2500))
      ]);
      signal?.throwIfAborted();
      if (info){
        for (const m of info.messages){
          if (m.type === 'error'){
            throw new Error('WGSL3D ' + m.lineNum + ':' + m.linePos + ' ' + m.message);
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
          label: 'sim3d.' + name,
          layout: d.createPipelineLayout({ bindGroupLayouts: [layout] }),
          compute: { module: mod, entryPoint: 'main' }
        })
      };
    };
    this.kGridCount   = await mkPipe('gridCount', kGridCount,   ['u','r','r','w']);
    this.kGridScan    = await mkPipe('gridScan', kGridScan,    ['u','r','w','w']);
    if (this.subgroupScanActive){
      this.kGridCountSubgroup = await mkPipe('gridCountSubgroup', kGridCountSubgroup, ['u','r','r','w']);
      this.kGridScanSubgroup = await mkPipe('gridScanSubgroup', kGridScanSubgroup, ['u','r','w','w']);
    }
    this.kGridScanAdd = await mkPipe('gridScanAdd', kGridScanAdd, ['u','w','r']);
    this.kGridScanFinalize = await mkPipe('gridScanFinalize', kGridScanFinalize, ['u','r','w','w','w']);
    this.kGridScatter = await mkPipe('gridScatter', kGridScatter, ['u','r','r','w','w']);
    this.kGridOrder = await mkPipe('gridOrder', kGridOrder, ['r','w']);
    // Deux gathers pour rester à 7 buffers storage maximum par shader.
    this.kGridReorderA = await mkPipe('gridReorderA', kGridReorderA, ['u','r','r','r','r','w','w','w']);
    this.kGridReorderB = await mkPipe('gridReorderB', kGridReorderB, ['u','w','r','r','r','w','w']);
    this.kPredict     = await mkPipe('predict', kPredict,     ['u','r','r','w','w','r','u','r']);
    this.kLambda      = await mkPipe('lambda', kLambda,      ['u','r','r','r','r','w','w']);
    this.kDensityAudit = await mkPipe('densityAudit', kDensityAudit, ['u','r','r','r','r','w']);
    this.kDeltaCalc   = await mkPipe('deltaCalc', kDeltaCalc,   ['u','r','r','r','r','r','w','r','w']);
    this.kDeltaApply  = await mkPipe('deltaApply', kDeltaApply,   ['u','w','r','r','w']);
    if (this.ipbf){
      this.kIpbfConstraint = await mkPipe('ipbfConstraint', kIpbfConstraint, ['u','r','r','r','r','w','w']);
      this.kIpbfNewton = await mkPipe('ipbfNewton', kIpbfNewton, ['u','r','r','r','r','r','w','r']);
      this.kIpbfApply = await mkPipe('ipbfApply', kIpbfApply, ['u','w','r','r']);
      if (this.ipbfDamping){
        this.kIpbfNewtonDamped = await mkPipe('ipbfNewtonDamped', kIpbfNewtonDamped, ['u','r','r','r','r','r','w','r','w']);
        this.kIpbfApplyDamped = await mkPipe('ipbfApplyDamped', kIpbfApplyDamped, ['u','w','r','r','w','r']);
        this.kIpbfFinalizeDamped = await mkPipe('ipbfFinalizeDamped', kIpbfFinalizeDamped, ['u','w','w','r','r','w','r','r']);
      }
    }
    this.kFinalize    = await mkPipe('finalize', kFinalize,    ['u','w','w','r','r','w','r']);
    this.kVelSave     = await mkPipe('velSave', kVelSave,     ['u','r','w']);
    this.kCurl        = await mkPipe('curl', kCurl,        ['u','r','r','r','r','r','w','w']);
    this.kVCCCalc     = await mkPipe('vccCalc', kVCCCalc,     ['u','r','r','r','r','r','r','r','w']);
    this.kVCCApply    = await mkPipe('vccApply', kVCCApply,    ['u','w','r','r']);
    this.kAliveFlags  = await mkPipe('aliveFlags', kAliveFlags,  ['u','r','w']);
    this.kAliveFinalize = await mkPipe('aliveFinalize', kAliveFinalize, ['u','r','r','w']);
    this.kAliveScan   = await mkPipe('aliveScan', kAliveScan,   ['u','r','w','w']);
    this.kCompactA    = await mkPipe('compactA', kCompactA,    ['u','r','r','r','w']);
    this.kCompactVelA = await mkPipe('compactVelA', kCompactVelA, ['u','r','r','r','w']);
    this.kCompactB    = await mkPipe('compactB', kCompactB,    ['u','w','r','w','w']);
    this.kCompactVelB = await mkPipe('compactVelB', kCompactVelB, ['u','w','r','w','w']);
    this.kRenderPack  = await mkPipe('renderPack', kRenderPack,  ['u','r','r','w','w']);
    this.kFillIndirect= await mkPipe('fillIndirect', kFillIndirect,['u','w','w']);
    this.kRenderSelect = await mkPipe('renderSelect', kRenderSelect, ['u','r','r','r','w','w']);
    this.kFillRenderIndirect = await mkPipe('fillRenderIndirect', kFillRenderIndirect, ['u','w','w']);
    this.kBodyAccum   = await mkPipe('bodyAccum', kBodyAccum,   ['u','r','r','r','r','w','w']);
    this.kBodyInt     = await mkPipe('bodyInt', kBodyInt,     ['u','r','w','r','r']);
    this.kBodyPush    = await mkPipe('bodyPush', kBodyPush,    ['u','w','w','r','r']);
    this.kBodyPack    = await mkPipe('bodyPack', kBodyPack,    ['u','r','w']);
    this.kRockAccum    = await mkPipe('rockAccum', kRockAccum,    ['u','r','r','r','r','w']);
    this.kRockInt      = await mkPipe('rockInt', kRockInt,      ['u','r','w','w','r','r']);
    this.kWwBody       = await mkPipe('wwBody', kWwBody3,       ['u','r','w','w','u','r']);
    this.kWwRock       = await mkPipe('wwRock', kWwRock3,       ['u','r','r','w','w','u']);
    if (this.flex){
      this.kSolidPredict = await mkPipe('solidPredict', kSolidPredict, ['u','w','w','r']);
      this.kSolidCollide = await mkPipe('solidCollide', kSolidCollide, ['u','w','r','r','r','r']);
      this.kShapeMatch   = await mkPipe('shapeMatch', kShapeMatch,   ['u','w','r','w']);
      this.kSolidPush    = await mkPipe('solidPush', kSolidPush,    ['u','w','w','r','r']);
      this.kWwCluster    = await mkPipe('wwCluster', kWwCluster,    ['u','r','r','r','r','w','w','u']);
    }
    this.kWwEmit      = await mkPipe('wwEmit', kWwEmit3,     ['u','r','r','r','r','r','r','w','w','u']);
    this.kWwStep      = await mkPipe('wwStep', kWwStep3,     ['u','r','r','r','r','r','w','w','u']);
    if (this.aniso){
      this.kAniso = await mkPipe('aniso', kAniso, ['u','r','r','r','r','w','w']);
    }

    this._bgCache = new Map();
    this._buildEntries();
  }

  _buildEntries(): void {
    const e: Record<string, GPUBuffer[]> = {
      gridCountPredicted:  [this.paramsBuf, this.qqBuf, this.aliveBuf, this._gcount],
      gridScatterPredicted:[this.paramsBuf, this.qqBuf, this.aliveBuf, this._gcur, this.sidxBuf],
      gridOrder: [this._gstart, this.sidxBuf],
      gridReorderA: [this.paramsBuf, this.sidxBuf, this._gstart, this.pvBuf, this.qqBuf, this.tmpBuf, this.velOldBuf, this.aliveDstBuf],
      gridReorderB: [this.paramsBuf, this.sidxBuf, this._gstart, this.velBuf, this.qvBuf, this.tmp2Buf, this.accBuf],
      gridCountFinal:  [this.paramsBuf, this.pvBuf, this.aliveBuf, this._gcount],
      gridScatterFinal:[this.paramsBuf, this.pvBuf, this.aliveBuf, this._gcur, this.sidxBuf],
      densityAudit: [this.paramsBuf, this.pvBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.statsBuf],
      predict:    [this.paramsBuf, this.pvBuf, this.velBuf, this.qqBuf, this.qvBuf, this.aliveBuf],
      lambda:     [this.paramsBuf, this.qqBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.statsBuf],
      lambdaAlt:  [this.paramsBuf, this.tmpBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.statsBuf],
      deltaCalc:  [this.paramsBuf, this.qqBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.tmpBuf, this.obstBuf, this.tmp2Buf],
      deltaCalcAlt:[this.paramsBuf, this.tmpBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.qqBuf, this.obstBuf, this.tmp2Buf],
      deltaApply: [this.paramsBuf, this.qqBuf, this.aliveBuf, this.tmpBuf, this.tmp2Buf],
      finalize:   [this.paramsBuf, this.pvBuf, this.velBuf, this.qqBuf, this.qvBuf, this.aliveBuf, this.obstBuf],
      finalizeAlt:[this.paramsBuf, this.pvBuf, this.velBuf, this.tmpBuf, this.qvBuf, this.aliveBuf, this.obstBuf],
      velSave:    [this.paramsBuf, this.velBuf, this.velOldBuf],
      curl:       [this.paramsBuf, this.pvBuf, this.velBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.curlVBuf, this.statsBuf],
      vccCalc:    [this.paramsBuf, this.pvBuf, this.velBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.velOldBuf, this.curlVBuf, this.accBuf],
      vccApply:   [this.paramsBuf, this.velBuf, this.aliveBuf, this.accBuf],
      aliveScan:  [this.paramsBuf, this.aliveBuf, this.aliveDstBuf, this.statsBuf],
      aliveFlags: [this.paramsBuf, this.aliveBuf, this.sidxBuf],
      aliveFinalize: [this.paramsBuf, this.sidxBuf, this.aliveDstBuf, this.statsBuf],
      compactA:   [this.paramsBuf, this.pvBuf, this.aliveBuf, this.aliveDstBuf, this.tmpBuf],
      compactVelA:[this.paramsBuf, this.velBuf, this.aliveBuf, this.aliveDstBuf, this.tmp2Buf],
      compactB:   [this.paramsBuf, this.pvBuf, this.tmpBuf, this.aliveBuf, this.statsBuf],
      compactVelB:[this.paramsBuf, this.velBuf, this.tmp2Buf, this.aliveBuf, this.statsBuf],
      renderPack: [this.paramsBuf, this.pvBuf, this.aliveBuf, this.outBuf, this.surfaceColumnsBuf],
      fillIndirect:[this.paramsBuf, this.statsBuf, this.indirectBuf],
      renderSelect:[this.paramsBuf, this.aliveBuf, this.gBuf ?? this.outBuf, this.pvBuf, this.renderIndexBuf, this.renderStatsBuf],
      fillRenderIndirect:[this.paramsBuf, this.renderStatsBuf, this.renderIndirectBuf],
      bodyAccum:  [this.paramsBuf, this.pvBuf, this.velBuf, this.aliveBuf, this.bStateBuf, this.bAccBuf, this.bodyColumnsBuf],
      bodyInt:    [this.paramsBuf, this.bAccBuf, this.bStateBuf, this.bCtlBuf, this.bodyColumnsBuf],
      bodyPush:   [this.paramsBuf, this.pvBuf, this.velBuf, this.aliveBuf, this.bStateBuf],
      bodyPack:   [this.paramsBuf, this.bStateBuf, this.bOutBuf],
      wwEmit:     [this.paramsBuf, this.pvBuf, this.velBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.curlVBuf, this.wwBuf, this.statsBuf, this.wwPrmBuf],
      wwStep:     [this.paramsBuf, this.pvBuf, this.velOldBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.wwBuf, this.statsBuf, this.wwPrmBuf]
    };
    if (this.ipbf){
      e.ipbfConstraint = [this.paramsBuf, this.qqBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.statsBuf];
      e.ipbfNewton = [this.paramsBuf, this.qqBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.tmpBuf, this.obstBuf];
      e.ipbfApply = [this.paramsBuf, this.qqBuf, this.aliveBuf, this.tmpBuf];
      if (this.ipbfDamping){
        e.ipbfNewtonDamped = [this.paramsBuf, this.qqBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.tmpBuf, this.tmp2Buf, this.velOldBuf];
        e.ipbfApplyDamped = [this.paramsBuf, this.qqBuf, this.aliveBuf, this.tmpBuf, this.velOldBuf, this.obstBuf];
        e.ipbfFinalizeDamped = [this.paramsBuf, this.pvBuf, this.velBuf, this.qqBuf, this.qvBuf, this.aliveBuf, this.obstBuf, this.velOldBuf];
      }
    }
    for (let i = 0; i < this._gridScanLevels.length; i++){
      const level = this._gridScanLevels[i];
      e[`gridScan${i}`] = [level.params, level.input, level.output, level.blockSums];
      if (i + 1 < this._gridScanLevels.length){
        e[`gridScanAdd${i}`] = [level.params, level.output, this._gridScanLevels[i + 1].output];
      }
    }
    for (let i = 0; i < this._aliveScanLevels.length; i++){
      const level = this._aliveScanLevels[i];
      e[`aliveScan${i}`] = [level.params, level.input, level.output, level.blockSums];
      if (i + 1 < this._aliveScanLevels.length){
        e[`aliveScanAdd${i}`] = [level.params, level.output, this._aliveScanLevels[i + 1].output];
      }
    }
    if (this._gridScanLevels.length > 0){
      e.gridScanFinalize = [
        this._gridScanLevels[0].params,
        this._gcount,
        this._gstart,
        this._gcur,
        this.statsBuf
      ];
    }
    if (this.aniso && this.smoothBuf && this.gBuf){
      e.aniso = [this.paramsBuf, this.pvBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.smoothBuf, this.gBuf];
    }
    if (this.flex && this.solidBuf && this.solidVelBuf && this.solidRestBuf){
      e.solidPredict = [this.paramsBuf, this.solidBuf, this.solidVelBuf, this.bStateBuf];
      e.solidCollide = [this.paramsBuf, this.solidBuf, this.pvBuf, this.aliveBuf, this._gstart, this.sidxBuf];
      e.shapeMatch   = [this.paramsBuf, this.solidBuf, this.solidRestBuf, this.bStateBuf];
      e.solidPush    = [this.paramsBuf, this.pvBuf, this.velBuf, this.aliveBuf, this.solidBuf];
    }
    if (this.rockVelBuf && this.rAccBuf && this.rCtlBuf){
      e.rockAccum = [this.paramsBuf, this.pvBuf, this.velBuf, this.aliveBuf, this.obstBuf, this.rAccBuf];
      e.rockInt   = [this.paramsBuf, this.rAccBuf, this.obstBuf, this.rockVelBuf, this.rCtlBuf, this.bStateBuf];
    }
    if (this.kWwBody){
      e.wwBody = [this.paramsBuf, this.bStateBuf, this.wwBuf, this.statsBuf, this.wwPrmBuf, this.bodyColumnsBuf];
    }
    if (this.kWwRock && this.rockVelBuf){
      e.wwRock = [this.paramsBuf, this.obstBuf, this.rockVelBuf, this.wwBuf, this.statsBuf, this.wwPrmBuf];
    }
    if (this.flex && this.solidBuf && this.solidVelBuf && this.solidRestBuf){
      e.wwCluster = [this.paramsBuf, this.solidBuf, this.solidVelBuf, this.solidRestBuf, this.bStateBuf, this.wwBuf, this.statsBuf, this.wwPrmBuf];
    }
    // predict gagne le binding mouse uniform + obstacles
    e.predict = [this.paramsBuf, this.pvBuf, this.velBuf, this.qqBuf, this.qvBuf, this.aliveBuf, this.mouseBuf, this.obstBuf];
    this._entries = e;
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

  _pass(enc: GPUCommandEncoder, name: string, k: GPPipe, n = this.CAP, bindingName = name): void {
    const p = enc.beginComputePass(this._gpuProfiler.computePassDescriptor(name));
    p.setPipeline(k.pipe);
    p.setBindGroup(0, this._bg(bindingName, k));
    const threads = Math.max(0, Math.min(Math.trunc(n) || 0, this.CAP));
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

  _passGroups(enc: GPUCommandEncoder, name: string, k: GPPipe, groups: number): void {
    const p = enc.beginComputePass(this._gpuProfiler.computePassDescriptor(name));
    p.setPipeline(k.pipe);
    p.setBindGroup(0, this._bg(name, k));
    p.dispatchWorkgroups(Math.max(1, Math.trunc(groups)));
    p.end();
  }

  /** Order all cells, including grids larger than particle capacity. */
  _encodeGridOrder(enc: GPUCommandEncoder, sharedPass?: GPUComputePassEncoder | null): void {
    const groups = Math.ceil(this._nc / WG);
    const columns = Math.min(groups, this.device.limits.maxComputeWorkgroupsPerDimension);
    if (columns === 0) return;
    const pass = sharedPass ?? enc.beginComputePass(this._gpuProfiler.computePassDescriptor('gridOrder'));
    pass.setPipeline(this.kGridOrder.pipe);
    pass.setBindGroup(0, this._bg('gridOrder', this.kGridOrder));
    pass.dispatchWorkgroups(columns, Math.ceil(groups / columns));
    if (!sharedPass) pass.end();
  }

  /** Encodes one complete hierarchy; callers treat it as one logical pass. */
  _encodeGridScan(enc: GPUCommandEncoder, sharedPass?: GPUComputePassEncoder | null): void {
    const levels = this._gridScanLevels;
    if (levels.length === 0) return;
    const scanPipeline = this.kGridScanSubgroup ?? this.kGridScan;
    const groups = (name: string, k: GPPipe, count: number) => {
      if (!sharedPass){
        this._passGroups(enc, name, k, count);
        return;
      }
      sharedPass.setPipeline(k.pipe);
      sharedPass.setBindGroup(0, this._bg(name, k));
      sharedPass.dispatchWorkgroups(Math.max(1, Math.trunc(count)));
    };
    for (let i = 0; i < levels.length; i++){
      groups(`gridScan${i}`, scanPipeline, levels[i].blockCount);
    }
    for (let i = levels.length - 2; i >= 0; i--){
      groups(
        `gridScanAdd${i}`,
        this.kGridScanAdd,
        Math.ceil(levels[i].count / GRID_SCAN_WORKGROUP_SIZE)
      );
    }
    groups(
      'gridScanFinalize',
      this.kGridScanFinalize,
      Math.ceil(this._nc / GRID_SCAN_WORKGROUP_SIZE)
    );
  }

  /** Encodes flags, recursive prefix scan and total publication as one logical pass. */
  _encodeAliveScan(enc: GPUCommandEncoder, n: number, sharedPass?: GPUComputePassEncoder | null): void {
    const count = Math.max(1, Math.min(Math.trunc(n) || 1, this.CAP));
    let levelCount = count;
    let activeLevels = 0;
    for (;;) {
      const blockCount = Math.ceil(levelCount / GRID_SCAN_BLOCK_SIZE);
      const i = activeLevels++;
      const level = this._aliveScanLevels[i];
      level.count = levelCount;
      level.blockCount = blockCount;
      this._aliveScanParamWords[0] = level.count;
      this.device.queue.writeBuffer(level.params, 0, this._aliveScanParamWords);
      if (blockCount <= 1) break;
      levelCount = blockCount;
    }
    this._aliveScanActiveLevels = activeLevels;
    const groups = (name: string, k: GPPipe, groupCount: number) => {
      if (!sharedPass){
        this._passGroups(enc, name, k, groupCount);
        return;
      }
      sharedPass.setPipeline(k.pipe);
      sharedPass.setBindGroup(0, this._bg(name, k));
      sharedPass.dispatchWorkgroups(Math.max(1, Math.trunc(groupCount)));
    };
    groups('aliveFlags', this.kAliveFlags, Math.ceil(count / WG));
    const scanPipeline = this.kGridScanSubgroup ?? this.kGridScan;
    for (let i = 0; i < activeLevels; i++){
      groups(`aliveScan${i}`, scanPipeline, this._aliveScanLevels[i].blockCount);
    }
    for (let i = activeLevels - 2; i >= 0; i--){
      groups(
        `aliveScanAdd${i}`,
        this.kGridScanAdd,
        Math.ceil(this._aliveScanLevels[i].count / GRID_SCAN_WORKGROUP_SIZE)
      );
    }
    groups('aliveFinalize', this.kAliveFinalize, 1);
  }

  _destroyGridSet(
    gcount: GPUBuffer | undefined,
    gstart: GPUBuffer | undefined,
    gcur: GPUBuffer | undefined,
    levels: GridScanGpuLevel[]
  ): void {
    const buffers = new Set<GPUBuffer>();
    if (gcount) buffers.add(gcount);
    if (gstart) buffers.add(gstart);
    if (gcur) buffers.add(gcur);
    for (const level of levels){
      buffers.add(level.params);
      buffers.add(level.input);
      buffers.add(level.output);
      buffers.add(level.blockSums);
    }
    for (const buffer of buffers) buffer.destroy();
  }

  async regrid(signal?:AbortSignal,boxMin:readonly [number,number,number]=this.boxMin,boxMax:readonly [number,number,number]=this.boxMax,lease?:GpuLease3D):Promise<void>{
    return this.materialOwned('material-regrid',async owned=>this.regridUnreserved(signal,boxMin,boxMax,owned),signal,lease);
  }
  private async regridUnreserved(signal?:AbortSignal,boxMin:readonly [number,number,number]=this.boxMin,boxMax:readonly [number,number,number]=this.boxMax,lease?:GpuLease3D):Promise<void>{
    if(this.ink?.hasCommands)throw new MaterialError('busy');
    if(this._regridPromise){try{await this._regridPromise;}catch{ /* Prior transaction retained its old grid. */ }}
    signal?.throwIfAborted();const pending=this._regridOnce(signal,boxMin,boxMax,lease);this._regridPromise=pending;
    try{await pending;}finally{if(this._regridPromise===pending)this._regridPromise=undefined;}
  }
  private async _regridOnce(
    signal: AbortSignal | undefined,
    boxMin: readonly [number, number, number],
    boxMax: readonly [number, number, number],
    lease?:GpuLease3D,
  ): Promise<void> {
    const currentOwner=this.ink,currentEpoch=this.ink?.epoch;
    const gw = Math.ceil((boxMax[0] - boxMin[0]) / HRAD) + 1;
    const gh = Math.ceil((boxMax[1] - boxMin[1]) / HRAD) + 1;
    const gz = Math.ceil((boxMax[2] - boxMin[2]) / HRAD) + 1;
    const nc = gw * gh * gz;
    const maxCells = maxGridCells3D(this.device.limits);
    // Validate before changing dimensions: every active bind group must keep
    // matching the dimensions packed into SimParams after a rejected resize.
    if (!Number.isSafeInteger(nc) || nc < 1 || gw > GRID_CELL_MAX || gh > GRID_CELL_MAX || gz > GRID_CELL_MAX){
      if(this.ink)throw new MaterialError('invalid');
      this.lastErr = 'dimensions de grille 3D invalides';
      return;
    }
    if (nc > maxCells){
      if(this.ink)throw new MaterialError('budget');
      this.lastErr = `grille 3D trop grande (${nc} cellules, limite GPU ${maxCells})`;
      return;
    }
    if (this._nc === nc){
      this.gw = gw; this.gh = gh; this.gz = gz;
      if(this.ink)this.inkGeometryRevision++;
      return;
    }

    const U = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const S = GPUBufferUsage.STORAGE;
    const created: GPUBuffer[] = [];
    const make = (size: number, usage: GPUBufferUsageFlags) => {
      const buffer = this.device.createBuffer({ size, usage });
      created.push(buffer);
      return buffer;
    };
    let owned: {
      nextCount: GPUBuffer; nextStart: GPUBuffer; nextCur: GPUBuffer; nextLevels: GridScanGpuLevel[];
    } | undefined;
    try {
      owned = await (this.ink?checkedMaterialAllocation3D:checkedRenderTargetAllocation3D)(this.device, () => {
        const nextCount = make(nc * 4, U);
        const nextStart = make((nc + 1) * 4, U);
        const nextCur = make(nc * 4, U);
        const nextLevels: GridScanGpuLevel[] = [];
        const plan = hierarchicalScanPlan(nc);
        let input = nextCount;
        for (let i = 0; i < plan.length; i++){
          const level = plan[i];
          const output = i === 0 ? nextStart : make(level.count * 4, S);
          const blockSums = make(level.blockCount * 4, S);
          const params = make(16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
          this.device.queue.writeBuffer(params, 0, new Uint32Array([level.count, 0, 0, 0]));
          nextLevels.push({ ...level, params, input, output, blockSums });
          input = blockSums;
        }
        return { nextCount, nextStart, nextCur, nextLevels };
      }, () => { destroyBuffers(created); }, signal);
      signal?.throwIfAborted();
    } catch (error) {
      if (owned) this._destroyGridSet(owned.nextCount, owned.nextStart, owned.nextCur, owned.nextLevels);
      if(this.ink)throw error;
      this.lastErr = 'allocation grille 3D: ' + (error instanceof Error ? error.message : String(error));
      if (signal?.aborted) throw error;
      return;
    }

    let candidateEntries:Record<string,GPUBuffer[]>|undefined,candidateCache:Map<string,GPUBindGroup>|undefined,commitMaterial:(()=>void)|undefined;
    if(this.ink){
      try{await checkedMaterialAllocation3D(this.device,()=>{
        const stage=Object.create(this) as Sim3D;stage._bgCache=new Map();stage._gcount=owned!.nextCount;stage._gstart=owned!.nextStart;stage._gcur=owned!.nextCur;stage._gridScanLevels=owned!.nextLevels;stage.gw=gw;stage.gh=gh;stage.gz=gz;stage._nc=nc;
        stage._buildEntries();stage.prepareAllGroups();candidateEntries=stage._entries;candidateCache=stage._bgCache;
        commitMaterial=this.ink!.prepareSourceGroups({...this.materialSources(),gstart:owned!.nextStart,nCells:nc});
      },()=>{},signal);}catch(error){this._destroyGridSet(owned!.nextCount,owned!.nextStart,owned!.nextCur,owned!.nextLevels);throw error;}
    }
    try{if(lease)this.materialGate!.check(lease);signal?.throwIfAborted();if(this.ink&&(this.materialClosed||this.ink.closed))throw new MaterialError('aborted');if(this.ink!==currentOwner||this.ink?.epoch!==currentEpoch)throw new MaterialError('stale');}
    catch(error){this._destroyGridSet(owned.nextCount,owned.nextStart,owned.nextCur,owned.nextLevels);throw error;}
    const oldCount = this._gcount;
    const oldStart = this._gstart;
    const oldCur = this._gcur;
    const oldLevels = this._gridScanLevels;
    this.gw = gw; this.gh = gh; this.gz = gz;
    this._nc = nc;
    this._gcount = owned.nextCount;
    this._gstart = owned.nextStart;
    this._gcur = owned.nextCur;
    this._gridScanLevels = owned.nextLevels;
    if(candidateEntries){this._entries=candidateEntries;this._bgCache=candidateCache!;}else this._buildEntries();
    commitMaterial?.();
    if(this.ink)this.inkGeometryRevision++;
    this._destroyGridSet(oldCount, oldStart, oldCur, oldLevels);
  }

  spawnCapacity(scale = this.boxScale): number {
    return spawnCapacity3D(scale);
  }

  /** Fits a larger domain while preserving the 16-unit physical spacing. */
  async fitBoxForParticleCount(count: number,signal?:AbortSignal,lease?:GpuLease3D): Promise<number> {
    await this.setBoxScale(boxScaleForParticleCount3D(count, this.CAP),signal,lease);
    return this.boxScale;
  }

  async setBoxScale(scale:number,signal?:AbortSignal,lease?:GpuLease3D):Promise<void>{return this.materialOwned('material-regrid',owned=>this.setBoxScaleUnreserved(scale,signal,owned),signal,lease);}
  private async setBoxScaleUnreserved(scale: number,signal?:AbortSignal,lease?:GpuLease3D): Promise<void> {
    const s = Math.min(BOX_SCALE_MAX_3D, Math.max(0.7, Number.isFinite(scale) ? scale : 1));
    const nextMin: [number, number, number] = [-220 * s, 0, -220 * s];
    const nextMax: [number, number, number] = [220 * s, 300 * s, 220 * s];
    this.lastErr = null;
    // Le domaine publié ne change qu'après les scopes : une frame ne doit pas
    // voir la nouvelle boîte avec l'ancienne grille.
    await this.regridUnreserved(signal, nextMin, nextMax,lease);
    this.measuredWaterLevel = null;
    this.boxScale = s;
    this.boxMin = nextMin;
    this.boxMax = nextMax;
    this.spawnMax = this.spawnCapacity(s);
    if(this.ink)this.inkGeometryRevision++;
  }

  spawn(frac = 1, lease?: GpuLease3D, random = Math.random): void {
    if(this.ink&&(!Number.isFinite(frac)||frac<0||frac>1))throw new MaterialError('invalid');
    this.materialSync(()=>{this.spawnUnreserved(frac, random);this.publishSeedTelemetry();this.materialIncomplete=false;this.materialSeconds=0;if(this.ink){this.ink.resetMaterial(nextMaterialEpoch());this.inkSeedPublished();}},lease,true);
  }
  /** Publish the final seed census without borrowing the step's zero scratch. */
  private publishSeedTelemetry(): void {
    const stats = this._seedStats ||= new Uint32Array(16);
    const columns = this._seedSurfaceColumns ||= new Uint32Array(WATER_LEVEL_CELLS_3D);
    stats.fill(0);
    stats[0] = stats[5] = this.N;
    this.device.queue.writeBuffer(this.statsBuf, 0, stats);
    this.device.queue.writeBuffer(this.surfaceColumnsBuf, 0, columns);
    this.measuredWaterLevel = null;
    this.densityErr = this.densityMeanError = this._errStreak = 0;
    this.renderSelectionActive = false;
    this.renderSelectedN = this.renderSurfaceN = this.N;
    this.renderInteriorStride = 1;
  }
  private spawnUnreserved(frac = 1, random = Math.random): void {
    this.renderProducerCurrent=false;
    this.spawnRenderDirty = true;
    this.measuredWaterLevel = null;
    const f = Math.min(Math.max(frac, 0.02), 1);
    const target = Math.min(Math.round(this.maxN * f), this.CAP);
    const s = 16, M = 10;
    const boxW = this.boxMax[0] - this.boxMin[0];
    const boxH = this.boxMax[1] - this.boxMin[1];
    const boxD = this.boxMax[2] - this.boxMin[2];
    const maxNx = Math.max(1, Math.floor((boxW - 2 * M) / s));
    const maxNz = Math.max(1, Math.floor((boxD - 2 * M) / s));
    const maxLayers = Math.max(1, Math.floor((boxH - 2 * M) / s));
    this.spawnMax = maxNx * maxNz * maxLayers;
    const lay = spawnLayout3(target, boxW, boxH, boxD, s, M, 0.76);
    const { nx, nz, layers, x0, z0 } = lay;
    const perLayer = nx * nz;
    const data = this._spawnData, alive = this._spawnAlive;
    data.fill(0); alive.fill(0);
    let i = 0;
    if (this.waterBallSeed) i = seedWaterBall(data, target, this.boxMin, this.boxMax, s);
    else for (let ly = 0; ly < layers; ly++){
      const layerCount = Math.min(perLayer, target - i);
      for (let k = 0; k < layerCount; k++){
        // La couche supérieure partielle est répartie sur toute la section,
        // au lieu d'être tassée dans un seul coin par l'ordre des boucles.
        const cell = layerCount === perLayer ? k : Math.floor(k * perLayer / layerCount);
        const x = cell % nx;
        const z = Math.floor(cell / nx);
        const ox = ((ly + z) & 1) ? s * 0.5 : 0;
        const oz = (ly & 1) ? s * 0.5 : 0;
        const j = 7.5;
        data[i*4]   = Math.min(this.boxMax[0] - M, Math.max(this.boxMin[0] + M,
          this.boxMin[0] + M + x0 + s/2 + x * s + ox + (random() - 0.5) * j));
        data[i*4+1] = M + s/2 + ly * s + (random() - 0.5) * j;
        data[i*4+2] = Math.min(this.boxMax[2] - M, Math.max(this.boxMin[2] + M,
          this.boxMin[2] + M + z0 + s/2 + z * s + oz + (random() - 0.5) * j));
        data[i*4+3] = 1;
        i++;
      }
    }
    this.N = i;
    this.aliveN = i;
    this.tap.acc = 0;
    this.hierarchicalAliveScanSteps = 0;
    this.emittedTotal = 0;
    this._gen++;
    alive.fill(1, 0, i);
    const q = this.device.queue;
    q.writeBuffer(this.pvBuf, 0, data);
    q.writeBuffer(this.velBuf, 0, this._zeroVel);
    q.writeBuffer(this.aliveBuf, 0, alive);
    if (this._zeroWw) q.writeBuffer(this.wwBuf, 0, this._zeroWw);
    if (this.gBuf){
      const iso = 1 / HRAD;
      const g = new Float32Array(this.CAP * 8);
      for (let k = 0; k < this.CAP; k++){
        g[k * 8] = iso; g[k * 8 + 3] = iso; g[k * 8 + 5] = iso;
        g[k * 8 + 6] = iso * iso * iso;
      }
      q.writeBuffer(this.gBuf, 0, g);
    }
  }

  /** Deterministic 3D counterparts of the four CPU long-run scenarios. */
  configureCanonicalScene(scene:GpuCanonicalScene3D,lease?:GpuLease3D):void{this.materialSync(()=>{this.configureCanonicalSceneUnreserved(scene);this.publishSeedTelemetry();this.materialIncomplete=false;this.materialSeconds=0;if(this.ink){this.ink.resetMaterial(nextMaterialEpoch());this.inkSeedPublished();}},lease,true);}
  private configureCanonicalSceneUnreserved(scene: GpuCanonicalScene3D): void {
    this.renderProducerCurrent=false;
    this.measuredWaterLevel = null;
    this.diagnosticForceOverrides = null;
    this.tap.on = false;
    this.pour = null;
    this.floorOn = 1;
    this.bodies.length = 0;
    this.clearRocks();
    this._bodyDirty = true;
    this._solidDirty = true;
    this.spawnUnreserved();
    if (scene === 'rest') return;

    const data = this._spawnData;
    if (scene === 'dam-break'){
      data.fill(0);
      const spacing = 16;
      const margin = 10;
      const maxNz = Math.max(1, Math.floor((this.boxMax[2] - this.boxMin[2] - 2 * margin) / spacing));
      const maxLayers = Math.max(1, Math.floor((this.boxMax[1] - this.boxMin[1] - 2 * margin) / spacing));
      const nx = Math.max(1, Math.ceil(this.N / (maxNz * maxLayers)));
      let i = 0;
      outer:
      for (let y = 0; y < maxLayers; y++){
        for (let z = 0; z < maxNz; z++){
          for (let x = 0; x < nx; x++){
            if (i >= this.N) break outer;
            data[i * 4] = this.boxMin[0] + margin + spacing * (x + 0.5);
            data[i * 4 + 1] = this.boxMin[1] + margin + spacing * (y + 0.5);
            data[i * 4 + 2] = this.boxMin[2] + margin + spacing * (z + 0.5);
            data[i * 4 + 3] = 1;
            i++;
          }
        }
      }
      this.device.queue.writeBuffer(this.pvBuf, 0, data, 0, this.N * 4);
      this.device.queue.writeBuffer(this.velBuf, 0, this._zeroVel);
      return;
    }

    if (scene === 'rotation'){
      const cx = (this.boxMin[0] + this.boxMax[0]) * 0.5;
      const cz = (this.boxMin[2] + this.boxMax[2]) * 0.5;
      const omega = 0.85;
      for (let i = 0; i < this.N; i++){
        const x = data[i * 4], z = data[i * 4 + 2];
        data[i * 4] = -(z - cz) * omega;
        data[i * 4 + 1] = 0;
        data[i * 4 + 2] = (x - cx) * omega;
        data[i * 4 + 3] = 0;
      }
      this.device.queue.writeBuffer(this.velBuf, 0, data, 0, this.N * 4);
      return;
    }

    const body = this.dropBody(1, 0, this.boxMax[1] - 42, 0);
    body.vy = -720;
    this._bodyDirty = true;
  }

  /**
   * Cube libre étiré de 20 % sur x. Sans force externe ni vitesse initiale,
   * toute contraction mesure une pression négative produite par le solveur.
   */
  configureTractionScene(lease?:GpuLease3D):TractionLattice3D{return this.materialSync(()=>{const result=this.configureTractionSceneUnreserved();this.publishSeedTelemetry();this.materialIncomplete=false;this.materialSeconds=0;if(this.ink){this.ink.resetMaterial(nextMaterialEpoch());this.inkSeedPublished();}return result;},lease,true);}
  private configureTractionSceneUnreserved(): TractionLattice3D {
    this.renderProducerCurrent=false;
    if (this.CAP < TRACTION_PARTICLE_COUNT_3D) {
      throw new RangeError(`traction requires capacity >= ${TRACTION_PARTICLE_COUNT_3D}`);
    }
    this.tap.on = false;
    this.tap.acc = 0;
    this.pour = null;
    this.floorOn = 1;
    this.bodies.length = 0;
    this.clearRocks();
    this._bodyDirty = true;
    this._solidDirty = true;
    this.diagnosticForceOverrides = { gravity: 0, vorticity: 0, cohesion: 0 };
    const lattice = createTractionLattice3D();
    this.N = lattice.particleCount;
    this.aliveN = lattice.particleCount;
    this.maxN = lattice.particleCount;
    this.hierarchicalAliveScanSteps = 0;
    this.emittedTotal = 0;
    this._spawnData.fill(0);
    this._spawnData.set(lattice.positions);
    this._spawnAlive.fill(0);
    this._spawnAlive.fill(1, 0, lattice.particleCount);
    this._gen++;
    const queue = this.device.queue;
    queue.writeBuffer(this.pvBuf, 0, lattice.positions);
    queue.writeBuffer(this.velBuf, 0, lattice.velocities);
    queue.writeBuffer(this.aliveBuf, 0, this._spawnAlive);
    if (this._zeroWw) queue.writeBuffer(this.wwBuf, 0, this._zeroWw);
    return lattice;
  }

  dropBody(type: number, x?: number, y?: number, z?: number): Body3D {
    if (this.bodies.length >= MAX_BODIES_3) this.bodies.shift();
    const board = type === SURFBOARD_TYPE;
    const r = board ? SURFBOARD_SCALE : type === 1 ? 30 : 22;
    const m = (board ? SURFBOARD_HALF_EXTENTS[0] : 1) * r + 8;
    const depthMargin = board ? SURFBOARD_HALF_EXTENTS[2] * r + 8 : m;
    const verticalExtent = board ? SURFBOARD_HALF_EXTENTS[1] * r : r;
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const b: Body3D = {
      type,
      r,
      x: clamp(x ?? (Math.random() - 0.5) * 200, this.boxMin[0] + m, this.boxMax[0] - m),
      y: clamp(y ?? this.boxMin[1] + (this.boxMax[1] - this.boxMin[1]) * 0.58, this.boxMin[1] + verticalExtent, this.boxMax[1] - verticalExtent),
      z: clamp(z ?? (Math.random() - 0.5) * 200, this.boxMin[2] + depthMargin, this.boxMax[2] - depthMargin),
      vx: 0, vy: 0, vz: 0,
      wx: 0, wy: 0, wz: 0, yaw: 0,
      qx: 0, qy: 0, qz: 0, qw: 1,
      ratio: board ? surfboardProfile.densityRatio : type === 1
        ? DEFAULT_DUCK_DISPLACEMENT_RATIO_3D
        : DEFAULT_BALL_DISPLACEMENT_RATIO_3D,
      tx: null, ty: null, tz: null
    };
    this.bodies.push(b);
    this._bodyDirty = true;
    this._solidDirty = true;
    return b;
  }

  addRock(x: number, z: number, r: number): void {
    if (this.rockN >= MAX_ROCKS) return;
    this.rocks[this.rockN * 4]     = x;
    this.rocks[this.rockN * 4 + 1] = r * 0.55;
    this.rocks[this.rockN * 4 + 2] = z;
    this.rocks[this.rockN * 4 + 3] = r;
    this.rockN++;
    this._rockDirty = true;
    if (this.rockVelBuf){
      this.device.queue.writeBuffer(this.rockVelBuf, (this.rockN - 1) * 16, new Float32Array(4));
    }
  }

  removeRock(i: number): void {
    if (i < 0 || i >= this.rockN) return;
    this.rocks.copyWithin(i * 4, (i + 1) * 4);
    this.rockN--;
    this.rocks.fill(0, this.rockN * 4);
    this._rockDirty = true;
  }

  removeBody(i: number): void {
    if (i < 0 || i >= this.bodies.length) return;
    this.bodies.splice(i, 1);
    this._bodyDirty = true;
    this._solidDirty = true;
    // Évite qu'un frame en pause affiche encore le corps supprimé.
    this._writeBodies();
    if (this.flex) this._writeSolids();
  }

  clearRocks(): void {
    this.rockN = 0;
    this.rocks.fill(0);
    this._rockDirty = true;
  }

  randomRocks(n = 6): void {
    this.clearRocks();
    for (let i = 0; i < n; i++){
      const a = Math.random() * Math.PI * 2;
      const d = 60 + Math.random() * 130;
      this.addRock(Math.cos(a) * d, Math.sin(a) * d, 18 + Math.random() * 26);
    }
    const extra = Math.min(10, MAX_ROCKS - this.rockN);
    for (let i = 0; i < extra; i++){
      const a = Math.random() * Math.PI * 2;
      const d = 40 + Math.random() * 160;
      this.addRock(Math.cos(a) * d, Math.sin(a) * d, 7 + Math.random() * 8);
    }
  }

  _writeBodies(){
    const q = this.device.queue;
    const bd = this._bdArr;
    bd.fill(0);
    for (let i = 0; i < this.bodies.length && i < MAX_BODIES_3; i++){
      const b = this.bodies[i], o = i * 16;
      const board = b.type === SURFBOARD_TYPE;
      bd[o]   = b.x; bd[o+1] = b.y; bd[o+2] = b.z; bd[o+3] = b.type === 1 ? b.r : -b.r;
      bd[o+4] = b.vx; bd[o+5] = b.vy; bd[o+6] = b.vz; bd[o+7] = board ? -Math.max(b.ratio, 0.08) : Math.max(b.ratio, 0);
      bd[o+8] = b.wx; bd[o+9] = b.wy; bd[o+10] = b.wz; bd[o+11] = b.yaw;
      bd[o+12] = b.qx; bd[o+13] = b.qy; bd[o+14] = b.qz; bd[o+15] = b.qw;
    }
    q.writeBuffer(this.bStateBuf, 0, bd);
    q.writeBuffer(this.bCtlBuf, 0, this._ctlSnapshot());
    this._bodyDirty = false;
  }

  _writeSolids(){
    if (!this.flex || !this.solidBuf || !this.solidRestBuf || !this.solidVelBuf) return;
    const pos = new Float32Array(MAX_SOLID * 4);
    const rest = new Float32Array(MAX_SOLID * 4);
    const vel = new Float32Array(MAX_SOLID * 4);
    for (let i = 0; i < this.bodies.length && i < MAX_BODIES_3; i++){
      const b = this.bodies[i];
      if (b.type === SURFBOARD_TYPE) continue; // The thin board is rigid in Flex too.
      const offs = restOffsets(b.r);
      const qBody = normalizeQuaternion([b.qx, b.qy, b.qz, b.qw]);
      for (let k = 0; k < SOLID_PER_BODY; k++){
        const o = (i * SOLID_PER_BODY + k) * 4;
        const [rx, ry, rz] = offs[k];
        const [ox, oy, oz] = qRotate(qBody, [rx, ry, rz]);
        rest[o] = rx; rest[o + 1] = ry; rest[o + 2] = rz;
        pos[o]     = b.x + ox;
        pos[o + 1] = b.y + oy;
        pos[o + 2] = b.z + oz;
        pos[o + 3] = i + 1;
        vel[o]     = b.vx + b.wy * oz - b.wz * oy;
        vel[o + 1] = b.vy + b.wz * ox - b.wx * oz;
        vel[o + 2] = b.vz + b.wx * oy - b.wy * ox;
      }
    }
    const q = this.device.queue;
    q.writeBuffer(this.solidBuf, 0, pos);
    q.writeBuffer(this.solidRestBuf, 0, rest);
    q.writeBuffer(this.solidVelBuf, 0, vel);
    this._solidDirty = false;
  }

  _ctlSnapshot(){
    const ctl = this._ctlArr;
    ctl.fill(0);
    for (let i = 0; i < this.bodies.length && i < MAX_BODIES_3; i++){
      const b = this.bodies[i];
      const grab = b.tx !== null && b.tx !== undefined;
      ctl[i*4]   = grab ? b.tx ?? 0 : 0;
      ctl[i*4+1] = grab ? b.ty ?? 0 : 0;
      ctl[i*4+2] = grab ? b.tz ?? 0 : 0;
      ctl[i*4+3] = grab ? 1 : 0;
    }
    return ctl;
  }

  _rockCtlSnapshot(){
    const ctl = this._rCtlArr;
    if (!ctl) return null;
    ctl.fill(0);
    const h = this.rockHeld;
    if (h >= 0 && h < this.rockN){
      ctl[h * 4]     = this.rocks[h * 4];
      ctl[h * 4 + 1] = this.rocks[h * 4 + 1];
      ctl[h * 4 + 2] = this.rocks[h * 4 + 2];
      ctl[h * 4 + 3] = 1;
    }
    return ctl;
  }

  holeCenter3(out?: number[] | Float32Array): [number, number, number] {
    const o = out ?? [];
    const anchor = tapAnchorOnRim(this.boxMin, this.boxMax, this.tap.x);
    o[0] = anchor[0]; o[1] = anchor[1]; o[2] = anchor[2];
    return o as [number, number, number];
  }

  emitCenter3(out?: number[] | Float32Array): [number, number, number] {
    if (this.pour){
      const o = out ?? [];
      o[0] = this.pour.x; o[1] = this.pour.y; o[2] = this.pour.z;
      return o as [number, number, number];
    }
    const c = this.holeCenter3(out);
    c[1] -= 24;
    c[2] -= 38;
    return c;
  }

  /** Publish explicit scene edits without prediction, forces, emission or a tick. */
  syncSceneForRender(lease?:GpuLease3D):void{this.materialSync(()=>this.syncSceneForRenderUnreserved(),lease);}
  private syncSceneForRenderUnreserved(): void {
    const q = this.device.queue;
    const geometryPublished=this._bodyDirty||this._rockDirty||(this.flex&&this._solidDirty);
    const producerPublished=this.spawnRenderDirty;
    if (this._bodyDirty) {
      this._writeBodies();
      // Same layout/inactive sentinels as kBodyPack; no simulation dispatch.
      const packed = this._bdArr.slice();
      for (let i = this.bodies.length; i < MAX_BODIES_3; i++) {
        packed[i * 16 + 3] = -1;
        packed[i * 16 + 15] = 1;
      }
      q.writeBuffer(this.bOutBuf, 0, packed);
    }
    if (this.flex && this._solidDirty) this._writeSolids();
    if (this._rockDirty) {
      q.writeBuffer(this.obstBuf, 0, this.rocks);
      this._rockDirty = false;
    }
    if (this.spawnRenderDirty) {
      // spawn already wrote these exact positions and alive flags to the solver.
      q.writeBuffer(this.outBuf, 0, this._spawnData);
      q.writeBuffer(this.indirectBuf, 0, new Uint32Array([CORNERS_PER_PARTICLE, this.N, 0, 0]));
      this.renderSelectionActive = false;
      this.renderSelectedN = this.renderSurfaceN = this.N;
      this.renderInteriorStride = 1;
      this.spawnRenderDirty = false;
    }
    if(this.ink){
      if(geometryPublished)this.inkGeometryRevision++;
      if(producerPublished)this.inkRenderProducerRevision++;
    }
  }

  step(dt:number,poll=true,prepareRender=true,lease?:GpuLease3D):void {
    if(this.materialActivating)throw new MaterialError('busy');
    if(!this.ink){this.stepUnreserved(dt,poll,prepareRender);return;}
    const a=this.preflightMaterialSteps(1,this._maxPass??99,lease,dt);if(!a.ok)throw new MaterialError(a.reason);if(dt===0)return;
    this.materialSync(()=>this.stepUnreserved(dt,false,prepareRender),lease);
    if(poll&&++this._pollTick>=4){this._pollTick=0;this._poll(lease);}
  }
  private stepUnreserved(dt: number, poll = true, prepareRender = true): void {
    this._maxPass = this._maxPass ?? 99;
    const q = this.device.queue;
    let emitK = 0;
    const tp = this.tap;
    if(this.ink){const rate=this.pour?Math.max(tp.rate,280):tp.rate;const emits=(tp.on||!!this.pour)&&tp.rate>0?Math.max(0,Math.min(Math.floor(tp.acc+rate*dt),this.CAP-this.N)):0;this.ink.prepareStep(Math.min(this.N+emits,this.CAP),emits);}
    const emitting = (tp.on || !!this.pour) && tp.rate > 0;
    if (emitting){
      const rate = this.pour ? Math.max(tp.rate, 280) : tp.rate;
      tp.acc += rate * dt;
      while (tp.acc >= 1 && this.N + emitK < this.CAP){ tp.acc -= 1; emitK++; }
      if (tp.acc > 60) tp.acc = 0;
    } else {
      tp.acc = 0;
    }
    this.emittedTotal += emitK;
    this.N = Math.min(this.N + emitK, this.CAP);

    if (this._bodyDirty) this._writeBodies();
    else q.writeBuffer(this.bCtlBuf, 0, this._ctlSnapshot());
    if (this.flex && this._solidDirty) this._writeSolids();
    if (this._rockDirty){
      q.writeBuffer(this.obstBuf, 0, this.rocks);
      this._rockDirty = false;
    }
    if (this.rCtlBuf){
      const rc = this._rockCtlSnapshot();
      if (rc) q.writeBuffer(this.rCtlBuf, 0, rc);
    }

    const m = this.mouse;
    const ma = this._mouseArr;
    const force = Number.isFinite(m.force) ? m.force : (m.on ? 1 : 0);
    ma[0] = force > 0.01 || m.on ? 1 : 0;
    ma.set(m.ro, 1); ma.set(m.rd, 4); ma.set(m.mv, 7);
    ma[10] = m.rad;
    ma[11] = force > 0.01 ? force : (m.on ? 1 : 0);
    q.writeBuffer(this.mouseBuf, 0, ma);

    const prmViews = this._prm || (this._prm = createUniformViews(SIMPARAMS3_SIZE));
    const prm = prmViews.f32;
    prm.fill(0);
    // Ordre strict du struct SimParams (wgsl3d), avec une vue u32 dédiée
    // pour ne jamais transformer les compteurs en motifs binaires de f32.
    prm[0] = dt; prm[3] = performance.now() % 1000;
    prm[5] = 1e-6; prm[6] = 1e-6;
    const gravity = this.diagnosticForceOverrides?.gravity ?? TUNE3.grav;
    const vorticity = this.diagnosticForceOverrides?.vorticity ?? TUNE3.vortEps;
    const baseCohesion = this.diagnosticForceOverrides?.cohesion ?? TUNE3.cohK;
    const cohesion = (this.gravityMode === 'sphere' || this.gravityMode === 'zero')
      ? Math.max(baseCohesion, 85)
      : baseCohesion;
    this.vorticityPassActive = this.N <= 80_000 && vorticity > 0;
    prm[10] = gravity;
    prm[11] = this.vorticityPassActive ? vorticity : 0;
    prm[12] = cohesion;
    prm[13] = this.boxMin[0]; prm[14] = this.boxMax[0];
    prm[15] = this.boxMin[1]; prm[16] = this.boxMax[1];
    prm[17] = this.boxMin[2]; prm[18] = this.boxMax[2];
    const hc = this.emitCenter3(this._hc || (this._hc = [0, 0, 0]));
    prm[19] = hc[0]; prm[20] = hc[1]; prm[21] = hc[2];
    prm[24] = this.floorOn;
    prm[26] = this.flex ? TUNE3.tension : 0;
    prm[27] = this.flex ? this.shapeK : 0;
    prm[28] = Math.min(2, Math.max(0.5, this.densityTargetScale));
    prm[29] = this.measuredWaterLevel ?? 0;
    prm[30] = this.measuredWaterLevel === null ? 0 : 1;
    prm[31] = this.waterBallSeed ? 0 : 1;
    writeSim3DU32(
      prmViews.u32,
      Math.min(this.N, this.CAP),
      Math.min(emitK, this.CAP),
      packSim3DModeFlags({
        ipbfInteriorTension: this.ipbfInteriorTension,
        tapAperture: !!(tp.on || this.pour),
        gravityMode: this.gravityMode,
      }),
      this.gw,
      this.gh,
      this.gz,
      Math.min(this.bodies.length, MAX_BODIES_3),
      Math.min(this.rockN, MAX_ROCKS),
      Math.min(Math.max(this.iters, 1), MAX_CONSTRAINT_ITERATIONS)
    );
    q.writeBuffer(this.paramsBuf, 0, prm);
    this._zeroStats ||= new Uint32Array(16);
    this._zeroBAcc ||= new Uint32Array(MAX_BODIES_3 * 8);
    q.writeBuffer(this.statsBuf, 0, this._zeroStats.subarray(0, 8));
    q.writeBuffer(this.statsBuf, 32, this._wwZero);
    q.writeBuffer(this.statsBuf, 40, this._wwZero);
    q.writeBuffer(this.statsBuf, 44, this._zeroStats.subarray(11, 16));
    q.writeBuffer(this.bAccBuf, 0, this._zeroBAcc);

    const enc = this.device.createCommandEncoder();
    if (this.bodies.length > 0) enc.clearBuffer(this.bodyColumnsBuf);
    this.ink?.encodeInjections(enc);
    this.ink?.encodeBeginStep();
    this._gpuProfiler.beginFrame();
    const nSim = Math.min(Math.max(this.N, 1), this.CAP);
    this.hierarchicalAliveScanActive = nSim > ALIVE_HIERARCHICAL_THRESHOLD_3D;
    if (this.hierarchicalAliveScanActive) this.hierarchicalAliveScanSteps++;
    let pi = 0;
    const maxPass = this._maxPass ?? 99;
    const batched = nSim > 80_000 && maxPass >= 99;
    let batch: GPUComputePassEncoder | null = null;
    const beginBatch = (name: string) => {
      if (batched) batch = enc.beginComputePass(this._gpuProfiler.computePassDescriptor(name));
    };
    const endBatch = () => {
      batch?.end();
      batch = null;
    };
    const dispatch = (name: string, k: GPPipe, n: number, bindingName = name) => {
      if (!batch){ this._pass(enc, name, k, n, bindingName); return; }
      batch.setPipeline(k.pipe);
      batch.setBindGroup(0, this._bg(bindingName, k));
      const threads = Math.max(0, Math.min(Math.trunc(n) || 0, this.CAP));
      batch.dispatchWorkgroups(threads === 0 ? 0 : Math.ceil(threads / WG));
    };
    const pass = (name: string, k: GPPipe, n: number, bindingName = name) => {
      if (++pi <= maxPass) dispatch(name, k, n, bindingName);
    };
    const pass1 = (name: string, k: GPPipe) => { if (++pi <= maxPass) dispatch(name, k, 1); };
    const gridScan = () => { if (++pi <= maxPass) this._encodeGridScan(enc, batch); };
    const gridOrder = () => { if (++pi <= maxPass) this._encodeGridOrder(enc, batch); };
    const aliveScan = () => {
      if (++pi > maxPass) return;
      if (this.hierarchicalAliveScanActive) this._encodeAliveScan(enc, nSim, batch);
      else dispatch('aliveScan', this.kAliveScan, 1);
    };
    const reorder = () => {
      const ranA = ++pi <= maxPass;
      if (ranA) dispatch('gridReorderA', this.kGridReorderA, nSim);
      if(this.ink&&ranA){endBatch();this.ink.encodeGridGather(enc);}
      const ranB = ++pi <= maxPass;
      if (ranB) dispatch('gridReorderB', this.kGridReorderB, nSim);
      endBatch();
      if (!ranA || !ranB) return;
      const bytes4 = Math.min(nSim, this.CAP) * 16;
      const bytes1 = Math.min(nSim, this.CAP) * 4;
      enc.copyBufferToBuffer(this.tmpBuf, 0, this.pvBuf, 0, bytes4);
      enc.copyBufferToBuffer(this.tmp2Buf, 0, this.velBuf, 0, bytes4);
      enc.copyBufferToBuffer(this.velOldBuf, 0, this.qqBuf, 0, bytes4);
      enc.copyBufferToBuffer(this.accBuf, 0, this.qvBuf, 0, bytes4);
      enc.copyBufferToBuffer(this.aliveDstBuf, 0, this.aliveBuf, 0, bytes1);
      this.ink?.encodeGridPublish(enc);
    };
    // Comme jeantimex/fluid : prédire, trier les positions prédites, puis
    // rendre les canaux physiques contigus avant toutes les boucles voisins.
    enc.clearBuffer(this._gcount);
    beginBatch('gridPredictBatch');
    const gridCountPipe = this.kGridCountSubgroup ?? this.kGridCount;
    pass('predict', this.kPredict, nSim);
    pass('gridCountPredicted', gridCountPipe, nSim);
    gridScan();
    pass('gridScatterPredicted', this.kGridScatter, nSim);
    gridOrder();
    reorder();
    enc.copyBufferToBuffer(this.qqBuf, 0, this.tmp2Buf, 0, Math.min(nSim, this.CAP) * 16);
    beginBatch('solveCompactBatch');
    const jacobiPlan = planJacobiProjection(this.iters, this.optimizeJacobiPingPong);
    for (let it = 0; it < this.iters; it++){
      if (this.ipbf && this.kIpbfConstraint && this.kIpbfNewton && this.kIpbfApply){
        pass('ipbfConstraint', this.kIpbfConstraint, nSim);
        const dampLast = this.ipbfDamping && it === this.iters - 1
          && this.kIpbfNewtonDamped && this.kIpbfApplyDamped;
        if (dampLast){
          pass('ipbfNewtonDamped', this.kIpbfNewtonDamped!, nSim);
          pass('ipbfApplyDamped', this.kIpbfApplyDamped!, nSim);
        } else {
          pass('ipbfNewton', this.kIpbfNewton, nSim);
          pass('ipbfApply', this.kIpbfApply, nSim);
        }
      } else {
        const correction = jacobiPlan.steps[it];
        const alternateSource = correction.source === 'alternate';
        pass('lambda', this.kLambda, nSim, alternateSource ? 'lambdaAlt' : 'lambda');
        pass('deltaCalc', this.kDeltaCalc, nSim, alternateSource ? 'deltaCalcAlt' : 'deltaCalc');
        if (correction.apply) pass('deltaApply', this.kDeltaApply, nSim);
      }
    }
    if (this.ipbfDamping && this.kIpbfFinalizeDamped) pass('ipbfFinalizeDamped', this.kIpbfFinalizeDamped, nSim);
    else pass('finalize', this.kFinalize, nSim,
      !this.ipbf && jacobiPlan.finalBuffer === 'alternate' ? 'finalizeAlt' : 'finalize');
    pass('velSave', this.kVelSave, nSim);
    if (this.vorticityPassActive) pass('curl', this.kCurl, nSim);
    pass('vccCalc', this.kVCCCalc, nSim);
    pass('vccApply', this.kVCCApply, nSim);
    const wwP = this._wwPrm || (this._wwPrm = new Float32Array(4));
    wwP[0] = this.wwScale;
    wwP[1] = dt;
    wwP[3] = performance.now() % 1000;
    new Uint32Array(wwP.buffer)[2] = CAP_WW_MAX;
    q.writeBuffer(this.wwPrmBuf, 0, wwP);
    if (this.bodies.length) pass('bodyAccum', this.kBodyAccum, nSim);
    // Give a one-step water entry access to the shared budget before ambient spray.
    if (this.kWwBody && this.bodies.length > 0){
      pass('wwBody', this.kWwBody, MAX_BODIES_3);
    }
    pass('wwEmit', this.kWwEmit, nSim);
    if (this.kWwRock && this.rockN > 0){
      pass('wwRock', this.kWwRock, MAX_ROCKS);
    }
    if (this.flex && this.kWwCluster && this.bodies.length > 0){
      pass('wwCluster', this.kWwCluster, MAX_SOLID);
    }
    pass('wwStep', this.kWwStep, CAP_WW_MAX);
    if (this.rockN > 0 && this.kRockAccum && this.kRockInt){
      this._zeroRAcc ||= new Uint32Array(MAX_ROCKS * 8);
      q.writeBuffer(this.rAccBuf!, 0, this._zeroRAcc);
      pass('rockAccum', this.kRockAccum, nSim);
      pass1('rockInt', this.kRockInt);
    }
    if (this.bodies.length > 0){
      pass1('bodyInt', this.kBodyInt);
      if (this.flex && this.kSolidPredict && this.kSolidCollide && this.kShapeMatch && this.kSolidPush){
        pass('solidPredict', this.kSolidPredict, MAX_SOLID);
        pass('solidCollide', this.kSolidCollide, MAX_SOLID);
        pass1('shapeMatch', this.kShapeMatch);
        pass('solidPush', this.kSolidPush, nSim);
      }
      pass('bodyPush', this.kBodyPush, nSim);
      pass('bodyPack', this.kBodyPack, MAX_BODIES_3);
    }
    aliveScan();
    if(this.ink){endBatch();this.ink.encodeCompact(enc);}
    pass('compactA', this.kCompactA, nSim);
    pass('compactVelA', this.kCompactVelA, nSim);
    pass('compactB', this.kCompactB, nSim);
    pass('compactVelB', this.kCompactVelB, nSim);
    endBatch();
    this.ink?.encodePublish(enc);
    if (prepareRender){
      enc.clearBuffer(this.surfaceColumnsBuf);
      this.renderSelectionActive = this.surfaceRenderSelection && this.aniso && !!this.gBuf && nSim > 32_000;
      if (this.renderSelectionActive){
        this.renderInteriorStride = nSim > 80_000 ? 32 : 8;
        enc.clearBuffer(this.renderStatsBuf);
      } else {
        this.renderSelectedN = this.aliveN || this.N;
        this.renderSurfaceN = this.renderSelectedN;
        this.renderInteriorStride = 1;
      }
      if (this.aniso && this.kAniso) enc.clearBuffer(this._gcount);
      beginBatch('renderPrepBatch');
    }
    if (prepareRender && this.aniso && this.kAniso){
      pass('gridCountFinal', gridCountPipe, nSim);
      gridScan();
      pass('gridScatterFinal', this.kGridScatter, nSim);
      gridOrder();
      pass('aniso', this.kAniso, nSim);
    }
    if (prepareRender){
      pass('renderPack', this.kRenderPack, nSim);
      pass1('fillIndirect', this.kFillIndirect);
      if (this.renderSelectionActive){
        pass('renderSelect', this.kRenderSelect, nSim);
        pass1('fillRenderIndirect', this.kFillRenderIndirect);
      }
      endBatch();
    }
    this._passCount = pi;
    this._gpuProfiler.resolve(enc);
    q.submit([enc.finish()]);
    this.materialIncomplete=maxPass<99;
    this.renderProducerCurrent=prepareRender&&maxPass>=99;
    if(this.ink){
      this.materialSeconds+=dt;this.inkPhysicalRevision++;this.inkGeometryRevision++;
      if(prepareRender){this.inkRenderProducerRevision++;this.inkProducerPhysicalRevision=this.inkPhysicalRevision;}
    }

    if (prepareRender) this.spawnRenderDirty = false;

    // Un readback CPU par frame sérialise la queue sans aider la simulation
    // ni le rendu, qui restent entièrement GPU. 15 Hz suffit aux compteurs,
    // à l'inspecteur et à l'adaptation du nombre d'itérations.
    if (poll && ++this._pollTick >= 4){
      this._pollTick = 0;
      this._poll();
    }
  }

  get gpuTimestampSupported(): boolean { return this._gpuProfiler.supported; }

  readGpuProfile(): Promise<GpuPassTiming[] | null> {
    return this._gpuProfiler.read();
  }

  /** Forces one telemetry readback and waits until counters are published. */
  async syncTelemetry(lease?:GpuLease3D):Promise<void>{
    if(this.ink&&!lease)return this.materialOwned('material-poll-sync',owned=>this.syncTelemetry(owned));
    if(this._pollPromise)await this._pollPromise;
    this._poll(lease);if(this._pollPromise)await this._pollPromise;
  }

  /** Full finite/bounds audit used at sparse long-run checkpoints. */
  async getPhysicalDiagnostics(lease?:GpuLease3D):Promise<GpuPhysicalDiagnostics3D>{return this.materialOwned('material-physical-read',async()=>this.getPhysicalDiagnosticsUnreserved(),undefined,lease);}
  private async getPhysicalDiagnosticsUnreserved(): Promise<GpuPhysicalDiagnostics3D> {
    const n = Math.min(this.aliveN || this.N || 0, this.CAP);
    const bytes = n * 16;
    if (bytes === 0){
      return {
        particleCount: 0,
        totalVolume: 0,
        kineticEnergy: 0,
        finitePositions: true,
        finiteVelocities: true,
        finiteBodies: this.bodies.every(body => [
          body.x, body.y, body.z, body.vx, body.vy, body.vz,
          body.wx, body.wy, body.wz, body.qx, body.qy, body.qz, body.qw,
        ].every(Number.isFinite)),
        outsideDomain: 0,
        maxSpeed: 0,
        maxBodySpeed: Math.max(0, ...this.bodies.map(body => Math.hypot(body.vx, body.vy, body.vz))),
      };
    }
    try {
      await this.device.queue.onSubmittedWorkDone();
      let finitePositions = true;
      const centerOfMass = [0, 0, 0];
      let outsideDomain = 0;
      let encoder = this.device.createCommandEncoder();
      encoder.copyBufferToBuffer(this.pvBuf, 0, this._stageA, 0, bytes);
      this.device.queue.submit([encoder.finish()]);
      await this._stageA.mapAsync(GPUMapMode.READ, 0, bytes);
      let values = mappedFloat32(this._stageA, bytes);
      for (let i = 0; i < n; i++){
        const x = values[i * 4], y = values[i * 4 + 1], z = values[i * 4 + 2];
        centerOfMass[0] += x / n; centerOfMass[1] += y / n; centerOfMass[2] += z / n;
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) finitePositions = false;
        if (x < this.boxMin[0] - 1 || x > this.boxMax[0] + 1 ||
            y < this.boxMin[1] - 1 || y > this.boxMax[1] + 1 ||
            z < this.boxMin[2] - 1 || z > this.boxMax[2] + 1) outsideDomain++;
      }
      this._stageA.unmap();

      let finiteVelocities = true;
      let kineticEnergy = 0;
      let maxSpeed = 0;
      encoder = this.device.createCommandEncoder();
      encoder.copyBufferToBuffer(this.velBuf, 0, this._stageA, 0, bytes);
      this.device.queue.submit([encoder.finish()]);
      await this._stageA.mapAsync(GPUMapMode.READ, 0, bytes);
      values = mappedFloat32(this._stageA, bytes);
      for (let i = 0; i < n; i++){
        const vx = values[i * 4], vy = values[i * 4 + 1], vz = values[i * 4 + 2];
        if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) finiteVelocities = false;
        const speed = Math.hypot(vx, vy, vz);
        maxSpeed = Math.max(maxSpeed, speed);
        kineticEnergy += 0.5 * speed * speed;
      }
      this._stageA.unmap();
      return {
        particleCount: n,
        totalVolume: n * 16 * 16 * 16,
        kineticEnergy,
        centerOfMass,
        finitePositions,
        finiteVelocities,
        finiteBodies: this.bodies.every(body => [
          body.x, body.y, body.z, body.vx, body.vy, body.vz,
          body.wx, body.wy, body.wz, body.qx, body.qy, body.qz, body.qw,
        ].every(Number.isFinite)),
        outsideDomain,
        maxSpeed,
        maxBodySpeed: Math.max(0, ...this.bodies.map(body => Math.hypot(body.vx, body.vy, body.vz))),
      };
    } catch (error) {
      try { this._stageA.unmap(); } catch {}
      return {
        particleCount: n,
        readError: error instanceof Error ? error.message : String(error),
        finitePositions: false,
        finiteVelocities: false,
        finiteBodies: false,
        outsideDomain: n,
        maxSpeed: Number.NaN,
        maxBodySpeed: Number.NaN,
      };
    }
  }

  /** Full particle readback for the sparse traction curve checkpoints. */
  async getTractionDiagnostics(referenceSeparation: number, lease?:GpuLease3D):Promise<TractionDiagnostics3D>{return this.materialOwned('material-physical-read',async()=>this.getTractionDiagnosticsUnreserved(referenceSeparation),undefined,lease);}
  private async getTractionDiagnosticsUnreserved(referenceSeparation: number): Promise<TractionDiagnostics3D> {
    const n = Math.min(this.aliveN || this.N || 0, this.CAP);
    const bytes = n * 16;
    if (n !== TRACTION_PARTICLE_COUNT_3D || bytes === 0) {
      throw new Error(`traction particle count is ${n}, expected ${TRACTION_PARTICLE_COUNT_3D}`);
    }
    await this.device.queue.onSubmittedWorkDone();
    let encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.pvBuf, 0, this._stageA, 0, bytes);
    this.device.queue.submit([encoder.finish()]);
    await this._stageA.mapAsync(GPUMapMode.READ, 0, bytes);
    const positions = mappedFloat32(this._stageA, bytes).slice();
    this._stageA.unmap();
    encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.velBuf, 0, this._stageA, 0, bytes);
    this.device.queue.submit([encoder.finish()]);
    await this._stageA.mapAsync(GPUMapMode.READ, 0, bytes);
    const velocities = mappedFloat32(this._stageA, bytes).slice();
    this._stageA.unmap();
    return analyzeTractionState3D(positions, velocities, {
      particleCount: n,
      restSpacing: TRACTION_REST_SPACING_3D,
      referenceSeparation,
      boxMin: this.boxMin,
      boxMax: this.boxMax,
    });
  }

  /** Rebuilds an exact grid on corrected positions, then measures final density. */
  async measurePostProjectionDensity(lease?:GpuLease3D):Promise<GpuDensityDiagnostics3D>{return this.materialOwned('material-physical-read',async()=>this.measurePostProjectionDensityUnreserved(),undefined,lease);}
  private async measurePostProjectionDensityUnreserved(): Promise<GpuDensityDiagnostics3D> {
    const n = Math.min(this.aliveN || this.N || 0, this.CAP);
    if (n === 0) return {
      maximumRelativeError: 0,
      meanAbsoluteRelativeError: 0,
      particleSamples: 0,
      interiorMaximumRelativeError: 0,
      interiorMeanAbsoluteRelativeError: 0,
      interiorMeanSignedRelativeError: 0,
      interiorParticleSamples: 0,
    };
    await this.device.queue.onSubmittedWorkDone();
    // kLambda writes lambda/max at counters 2/4 and the fixed-point sum/count at 6/7.
    this.device.queue.writeBuffer(this.statsBuf, 8, new Uint32Array(6));
    this.device.queue.writeBuffer(this.statsBuf, 44, new Uint32Array(5));
    const encoder = this.device.createCommandEncoder();
    encoder.clearBuffer(this._gcount);
    this._pass(encoder, 'gridCountFinal', this.kGridCountSubgroup ?? this.kGridCount, n);
    this._encodeGridScan(encoder);
    this._pass(encoder, 'gridScatterFinal', this.kGridScatter, n);
    this._encodeGridOrder(encoder);
    this._pass(encoder, 'densityAudit', this.kDensityAudit, n);
    encoder.copyBufferToBuffer(this.statsBuf, 16, this._stageB, 0, 48);
    this.device.queue.submit([encoder.finish()]);
    await this._stageB.mapAsync(GPUMapMode.READ, 0, 48);
    try {
      const range = this._stageB.getMappedRange(0, 48);
      const values = new Uint32Array(range);
      const maximumRelativeError = new Float32Array(Uint32Array.of(values[0]).buffer)[0] || 0;
      const particleSamples = values[3];
      const interiorMaximumRelativeError = new Float32Array(Uint32Array.of(values[7]).buffer)[0] || 0;
      const interiorParticleSamples = values[9];
      return {
        maximumRelativeError,
        meanAbsoluteRelativeError: particleSamples > 0 ? values[2] / 4096 / particleSamples : 0,
        particleSamples,
        interiorMaximumRelativeError,
        interiorMeanAbsoluteRelativeError: interiorParticleSamples > 0
          ? values[8] / 4096 / interiorParticleSamples
          : 0,
        interiorMeanSignedRelativeError: interiorParticleSamples > 0
          ? (values[10] - values[11]) / 4096 / interiorParticleSamples
          : 0,
        interiorParticleSamples,
      };
    } finally {
      this._stageB.unmap();
    }
  }

  /** Snapshot physique lu après achèvement de la queue GPU. */
  async getPhysicalState(lease?:GpuLease3D):Promise<PhysicalState>{return this.materialOwned('material-physical-read',async()=>this.getPhysicalStateUnreserved(),undefined,lease);}
  private async getPhysicalStateUnreserved(): Promise<PhysicalState> {
    try {
      await this.device.queue.onSubmittedWorkDone();
      const n = Math.min(this.aliveN || this.N || 0, this.CAP);
      const bytes = n * 16;
      if (bytes === 0) return { particleCount: 0, totalVolume: 0, kineticEnergy: 0 };
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.velBuf, 0, this._stageA, 0, bytes);
      this.device.queue.submit([enc.finish()]);
      await this._stageA.mapAsync(GPUMapMode.READ, 0, bytes);
      const d = mappedFloat32(this._stageA, bytes);
      let kineticEnergy = 0;
      for (let i = 0; i < n; i++){
        const vx = d[i * 4], vy = d[i * 4 + 1], vz = d[i * 4 + 2];
        kineticEnergy += 0.5 * (vx * vx + vy * vy + vz * vz);
      }
      this._stageA.unmap();
      return { particleCount: n, totalVolume: n * 16 * 16 * 16, kineticEnergy };
    } catch (error) {
      try { this._stageA.unmap(); } catch {}
      return {
        particleCount: Math.min(this.aliveN || this.N || 0, this.CAP),
        readError: error instanceof Error ? error.message : String(error),
      };
    }
  }

  _poll(lease?:GpuLease3D){
    if (this._pollBusy) return;
    const acquired=this.ink&&!lease?this.materialGate!.tryAcquire('material-poll'):undefined;
    if(this.ink&&!lease&&!acquired)return;
    const owned=lease??acquired??undefined;
    if(this.ink&&owned)this.materialGate!.check(owned);
    this._pollBusy = true;
    const gen = this._gen,materialGeneration=this.materialGeneration;
    const copyBodies = this.bodies.length > 0 && !this._bodyDirty;
    const copyRocks = this.rockN > 0 && !this._rockDirty;
    const run = async () => {
      const enc = this.device.createCommandEncoder();
      const renderStatsOffset = 64 + MAX_BODIES_3 * 64 + MAX_ROCKS * 16;
      const surfaceOffset = 64 + MAX_BODIES_3 * 64 + MAX_ROCKS * 32;
      enc.copyBufferToBuffer(this.statsBuf, 0, this._stageB, 0, 64);
      if (copyBodies) enc.copyBufferToBuffer(this.bStateBuf, 0, this._stageB, 64, MAX_BODIES_3 * 64);
      if (copyRocks){
        enc.copyBufferToBuffer(this.obstBuf, 0, this._stageB, 64 + MAX_BODIES_3 * 64, MAX_ROCKS * 16);
      }
      if (this.renderSelectionActive){
        enc.copyBufferToBuffer(this.renderStatsBuf, 0, this._stageB, renderStatsOffset, 16);
      }
      enc.copyBufferToBuffer(this.surfaceColumnsBuf, 0, this._stageB, surfaceOffset, WATER_LEVEL_CELLS_3D * 4);
      this.device.queue.submit([enc.finish()]);
      await this._stageB.mapAsync(GPUMapMode.READ);
      try {
        // spawn() entre-temps : lecture périmée, on n'écrase pas l'état
        if (gen !== this._gen || this.ink&&(materialGeneration!==this.materialGeneration||this.materialClosed)) return;
        if(this.ink&&owned)this.materialGate!.check(owned);
        // Un seul getMappedRange : deux appels sur des plages qui se recouvrent
        // jettent OperationError, laissent le tampon mappé, et la frame suivante
        // freeze le GPU (copy vers un buffer mapped).
        const range = this._stageB.getMappedRange();
        const u = new Uint32Array(range, 0, 16);
        const surface = measuredWaterLevel3D(
          new Uint32Array(range, surfaceOffset, WATER_LEVEL_CELLS_3D), this.boxMin[1], this.boxMax[1],
        );
        this.measuredWaterLevel = surface === null ? null
          : this.measuredWaterLevel === null ? surface
          : this.measuredWaterLevel + (surface - this.measuredWaterLevel) * 0.35;
        this.N = this.aliveN = Math.min(u[0], this.CAP);
        if (this.renderSelectionActive){
          const rs = new Uint32Array(range, renderStatsOffset, 4);
          this.renderSelectedN = Math.min(rs[0], this.CAP);
          this.renderSurfaceN = Math.min(rs[1], this.renderSelectedN);
          this.renderInteriorStride = Math.max(1, rs[2] || this.renderInteriorStride);
        }
        const bitsToF = (b: number) => { const a = new Uint32Array(1); a[0] = b; return new Float32Array(a.buffer)[0]; };
        const dErr = bitsToF(u[4]) || 0;
        this.densityErr = dErr;
        this.densityMeanError = u[7] > 0 ? u[6] / 4096 / u[7] : 0;
        if (this.adaptiveIterations && u[7] > 0){
          if (dErr < 0.06){
            if (++this._errStreak > 40 && this.iters > 1){ this.iters--; this._errStreak = 0; }
          } else {
            this._errStreak = 0;
            if (dErr > 0.5 && this.iters < 3) this.iters = 3;
          }
        }
        if (copyBodies && !this._bodyDirty){
          const bf = new Float32Array(range, 64, MAX_BODIES_3 * 16);
          for (let i = 0; i < this.bodies.length && i < MAX_BODIES_3; i++){
            const b = this.bodies[i], o = i * 16;
            if (b.tx === null){
              b.x = bf[o]; b.y = bf[o+1]; b.z = bf[o+2];
              b.vx = bf[o+4]; b.vy = bf[o+5]; b.vz = bf[o+6];
              b.wx = bf[o+8]; b.wy = bf[o+9]; b.wz = bf[o+10]; b.yaw = bf[o+11];
              b.qx = bf[o+12]; b.qy = bf[o+13]; b.qz = bf[o+14]; b.qw = bf[o+15];
            }
          }
        }
        if (copyRocks && !this._rockDirty){
          const rf = new Float32Array(range, 64 + MAX_BODIES_3 * 64, MAX_ROCKS * 4);
          for (let i = 0; i < this.rockN && i < MAX_ROCKS; i++){
            if (i === this.rockHeld) continue;
            const o = i * 4;
            this.rocks[o] = rf[o];
            this.rocks[o + 1] = rf[o + 1];
            this.rocks[o + 2] = rf[o + 2];
            this.rocks[o + 3] = rf[o + 3];
          }
        }
      } finally {
        this._stageB.unmap();
      }
    };
    const pending = this.materialOwned('material-poll',async()=>run(),undefined,owned)
      .catch(e => { if(gen!==this._gen||this.materialClosed||e instanceof MaterialError&&['faulted','stale','aborted','busy'].includes(e.reason))return; if (!this.lastErr) this.lastErr = 'poll: ' + (e && e.message || e); })
      .finally(() => {
        this._pollBusy = false;
        this._pollPromise = undefined;
        if(acquired)this.materialGate!.release(acquired);
      });
    this._pollPromise = pending;
  }
}
