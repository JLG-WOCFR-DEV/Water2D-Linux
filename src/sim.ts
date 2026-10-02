import { InkDiffusionCpu2D, InkDiffusionError, diffusionCoefficient, diffusionTankSolids, validDiffusionSolids, offInkDiffusionStatus, preflightInkDiffusion, type InkDiffusionBudgetContext, type InkDiffusionPreflight, type InkDiffusionStatus, type InkDiffusionCpuSource, type InkDiffusionSolid2D } from './inkDiffusion2d';
import { CAP2D_MAX, MAX_BODIES, MAX_ROCKS, fitGrid2D } from './renderSafety';
import { clampStep, jacobiMomentumCorrect } from './jacobiMomentum';
import { FLEX_MU, resolveDisks2 } from './flex';
import { MAX_SOLID2, SHAPE_STIFF, SOLID2_PER, restOffsets2, shapeMatch2 } from './shapeMatch';
import type { PhysicalState } from './benchmark';
import { pbfCompressionConstraint, pbfLambda, PBF_LAMBDA_EPSILON } from './pbfConstraint';
import {
  BODY_CONTACT_MARGIN_2D, BODY_GRAVITY_SCALE, buoyancySampleRadius, buoyancyVerticalAcceleration,
  submergedShellFraction2D, verticalWakeDamping,
} from './buoyancy';
import {
  MAX_CELL_CANDIDATES, interiorDensityReport, neighborSaturationReport, occupiedVolumeFromInteriorDensity,
  referenceVolume,
} from './fluidDiagnostics';
import { MaterialError, PassiveInkCpu, equalInkProfile, nextMaterialEpoch, validateInkProfile, type InkCommand, type InkProfile, type MaterialResult } from './fluidMaterial';
import { materialSnapshot, type MaterialSnapshotV1 } from './fluidMaterialSnapshot';

export const S = 11;
export const HRAD = 26;
const HR2 = HRAD * HRAD;
const MAXSPD = 1800;
export const MAX_NEIGHBORS_2D = 40;
const MAXN = MAX_NEIGHBORS_2D;
const MARGIN = 4;

const K_POLY = 315 / (64 * Math.PI * Math.pow(HRAD, 9));
const K_SPKY = 45 / (Math.PI * Math.pow(HRAD, 6));
function poly6(r2: number): number { return r2 >= HR2 ? 0 : K_POLY * (HR2 - r2) * (HR2 - r2) * (HR2 - r2); }

let RHO0 = 0;
let REST_NEIGHBORS_2D = 0;
for (let dy = -HRAD; dy <= HRAD; dy += S)
for (let dx = -HRAD; dx <= HRAD; dx += S) {
  if (dx * dx + dy * dy < HR2) {
    RHO0 += poly6(dx * dx + dy * dy);
    if (dx !== 0 || dy !== 0) REST_NEIGHBORS_2D++;
  }
}
const INTERIOR_NEIGHBOR_FLOOR_2D = Math.max(8, Math.floor(REST_NEIGHBORS_2D * 0.75));

const LAMBDA_EPS = PBF_LAMBDA_EPSILON;
const XSPH = 0.05;
export const TUNE = { vortEps: 4, cohK: 45, grav: 1500, bodyGravMul: BODY_GRAVITY_SCALE };
export const MAX_OBSTACLES = MAX_ROCKS;
export const CAP = CAP2D_MAX;
export { MAX_BODIES };

const COH_NORM = (function(){
  const r = HRAD / 2;
  return Math.pow(HRAD - r, 3) * Math.pow(r, 3);
})();

function cohesionC(r: number, h: number): number {
  if (r > h || r < 1e-6) return 0;
  const q = r / h;
  if (q > 0.5) return Math.pow(h - r, 3) * Math.pow(r, 3) / COH_NORM;
  // Akinci 2013 : 2(h−r)³r³ − h⁶/64 pour r ≤ h/2, normalisé par COH_NORM
  // (= (h/2)⁶ ici, d'où v − 1) ; continu en r = h/2. L'ancien « 2v³ − 1 »
  // valait ≈ 13 pour les voisins directs (r ≈ S) au lieu de ≈ 0,9 : une colle
  // 14× trop forte, discontinue en r = h/2.
  const v = (2 * Math.pow(h - r, 3) * Math.pow(r, 3)) / COH_NORM;
  return v - Math.pow(h / 2, 6) / COH_NORM;
}

export interface Body2D {
  type: number; r: number; x: number; y: number;
  vx: number; vy: number; ang: number; angV: number;
  ratio: number; tx: number | null; ty: number | null;
  id?: string;
}

export class Sim {
  private ink?: PassiveInkCpu;
  private materialEpoch = nextMaterialEpoch();
  private simulatedSeconds = 0;
  private inkClosed = false;
  get materialBusy(): boolean { return false; }
  get materialEnabled(): boolean { return !!this.ink; }
  get inkMaterialResidentBytes():number{return 0;}
  get materialNeedsFlush(): boolean { return false; }
  get inkDiffusionState():Readonly<InkDiffusionStatus>{return this.ink?.diffusionState??offInkDiffusionStatus(this.materialEpoch);}
  private diffusionSource():InkDiffusionCpuSource {
    const ink=this.ink!;return {count:this.N,px:this.px,py:this.py,idAt:i=>ink.idAt(i),
      concentrationAt:i=>ink.concentrationAt(i),publishConcentration:(i,c)=>ink.publishConcentration(i,c)};
  }
  private assertDiffusionSource():void {
    const ink=this.ink;if(!ink?.diffusion)return;ink.assertHealthy();
    if(!ink.diffusion.validateSource(this.diffusionSource())||this.vx.subarray(0,this.N).some(v=>!Number.isFinite(v))
      ||this.vy.subarray(0,this.N).some(v=>!Number.isFinite(v))){ink.markTerminalFault();throw new MaterialError('faulted');}
  }
  private diffusionSolids():InkDiffusionSolid2D[]{
    const solids=diffusionTankSolids(this.tank,this.holeCenter(),this.hole.w/2);
    for(let i=0;i<this.obstN;i++){
      const o=i*4;if(this.obst[o+2]>0)solids.push({kind:'circle',x:this.obst[o],y:this.obst[o+1],radius:this.obst[o+2]});
    }
    return solids;
  }
  private diffusionGeometrySupported():boolean {
    if(this.bodies.length>0||!Number.isSafeInteger(this.obstN)||this.obstN<0||this.obstN>this.obst.length/4)return false;
    for(let i=0;i<this.obstN;i++){
      const o=i*4;if(this.obst.subarray(o,o+4).some(v=>!Number.isFinite(v))||this.obst[o+2]<0)return false;
    }
    return validDiffusionSolids(this.diffusionSolids());
  }
  preflightMaterialBatch(steps:number,dtPerStep:number):InkDiffusionPreflight {
    if(!Number.isSafeInteger(steps)||steps<0)return {ok:false,reason:'invalid',detail:'parameter'};
    const ink=this.ink,admission=preflightInkDiffusion(ink?.profile.diffusionPerSecond??0,dtPerStep,CAP,ink?.configurationRevision??0);
    if(!admission.ok)return admission;
    if(this.inkClosed||ink?.closed||ink?.terminalFaulted)return {ok:false,reason:'faulted',detail:'terminal'};
    if(!ink||steps===0||dtPerStep===0)return admission;
    const emission=this.tap.on&&this.tap.rate>0?Math.max(0,Math.floor(this.tap.acc+this.tap.rate*steps*dtPerStep)):0;
    if(ink.revision+3*steps+ink.commands.length>0xffffffff||ink.nextId+Math.min(emission,steps*CAP)>0x100000000)
      return {ok:false,reason:'budget',detail:'journal'};
    if(ink.diffusion){
      if(!this.diffusionGeometrySupported())return {ok:false,reason:'unsupported',detail:'geometry'};
      if(!ink.diffusion.validateSource(this.diffusionSource())||this.vx.subarray(0,this.N).some(v=>!Number.isFinite(v))
        ||this.vy.subarray(0,this.N).some(v=>!Number.isFinite(v)))return {ok:false,reason:'faulted',detail:'terminal'};
    }
    return admission;
  }
  async configureInkDiffusion(D:number,_budgetContext?:InkDiffusionBudgetContext,signal?:AbortSignal):Promise<MaterialResult>{
    const ink=this.ink;if(!ink)return {ok:false,reason:this.inkClosed?'aborted':'unsupported'};
    if(signal?.aborted||ink.closed)return {ok:false,reason:'aborted'};
    try{this.assertDiffusionSource();}catch{return {ok:false,reason:'faulted'};}
    if(ink.terminalFaulted)return {ok:false,reason:'faulted'};
    if(ink.commands.length>0)return {ok:false,reason:'busy'};
    try{
      diffusionCoefficient(D);
      if(D===ink.profile.diffusionPerSecond)return ink.result();
      if(ink.revision>=0xffffffff||ink.configurationRevision>=0xffffffff)return {ok:false,reason:'budget'};
      if(D>0&&(!this.diffusionGeometrySupported()))return {ok:false,reason:'unsupported'};
      const candidate=D>0?new InkDiffusionCpu2D(CAP,D,ink.epoch,ink.configurationRevision+1):undefined;
      if(candidate&&CAP*16+candidate.hostBytes>2*1024*1024)return {ok:false,reason:'budget'};
      if(signal?.aborted)return {ok:false,reason:'aborted'};
      ink.commitDiffusionProfile(D);ink.diffusion=candidate;ink.executedRevision=ink.revision;return ink.result();
    }catch(error){return {ok:false,reason:error instanceof InkDiffusionError&&error.reason==='invalid'?'invalid':'allocation'};}
  }
  async refreshInkDiffusionDiagnostics(signal?:AbortSignal):Promise<Readonly<InkDiffusionStatus>>{
    if(this.inkClosed||signal?.aborted)throw new MaterialError('aborted');
    try{this.assertDiffusionSource();}catch(error){if(error instanceof MaterialError&&error.reason==='aborted')throw error;}
    return this.inkDiffusionState;
  }

  /** Internal synchronous scalar visitor, independent of renderPack and snapshots. */
  withInkRenderSource<T>(operation: (source: import('./inkField2d').InkCpuSource2D) => T): T {
    if (!this.ink || this.inkClosed) throw new MaterialError('aborted');
    const ink = this.ink;
    this.assertDiffusionSource();
    ink.flush(this.N, this.px, this.py);
    return operation({ kind: 'cpu', capacity: CAP, epoch: ink.epoch, revision: ink.executedRevision,
      profile: ink.profile, width: this.W, height: this.H, residentBytes: 0,
      visit: visit => { for (let i = 0; i < this.N; i++) visit(i, this.px[i], this.py[i], ink.concentrationAt(i)); } });
  }
  async enablePassiveInk(profile: InkProfile, signal?: AbortSignal): Promise<MaterialResult> {
    if (this.inkClosed) return { ok: false, reason: 'aborted' };
    if (signal?.aborted) return { ok: false, reason: 'aborted' };
    const invalid = validateInkProfile(profile);
    if (invalid) return { ok: false, reason: invalid };
    if (this.ink) return equalInkProfile(this.ink.profile, profile) ? this.ink.result() : { ok: false, reason: 'unsupported' };
    try {
      if(profile.diffusionPerSecond>0&&(!this.diffusionGeometrySupported()))return {ok:false,reason:'unsupported'};
      const candidate = new PassiveInkCpu(this.materialEpoch, profile, CAP, this.N);
      if (signal?.aborted) return { ok: false, reason: 'aborted' };
      this.ink = candidate;
      return candidate.result();
    } catch { return { ok: false, reason: 'allocation' }; }
  }
  setEmitterConcentration(value: number): MaterialResult { return this.ink?.setEmitter(value) ?? { ok: false, reason: this.inkClosed ? 'aborted' : 'unsupported' }; }
  addInk(command: InkCommand): MaterialResult { return this.ink?.add(command) ?? { ok: false, reason: this.inkClosed ? 'aborted' : 'unsupported' }; }
  async flushMaterialCommands(signal?: AbortSignal): Promise<MaterialResult> {
    if (this.ink?.closed) return { ok: false, reason: 'aborted' };
    if (signal?.aborted) return { ok: false, reason: 'aborted' };
    if (!this.ink) return { ok: false, reason: this.inkClosed ? 'aborted' : 'unsupported' };
    try{this.assertDiffusionSource();this.ink.flush(this.N,this.px,this.py);return this.ink.result();}
    catch(error){if(error instanceof MaterialError)return {ok:false,reason:error.reason};throw error;}
  }
  async readMaterialSnapshot(signal?: AbortSignal): Promise<MaterialSnapshotV1> {
    if (this.ink?.closed) throw new MaterialError('aborted');
    if (signal?.aborted) throw new MaterialError('aborted');
    if (!this.ink) throw new MaterialError(this.inkClosed ? 'aborted' : 'unsupported');
    this.assertDiffusionSource();
    this.ink.flush(this.N, this.px, this.py);
    const physical = new Float32Array(CAP * 4);
    for (let i = 0; i < this.N; i++) physical.set([this.px[i], this.py[i], this.vx[i], this.vy[i]], i * 4);
    return materialSnapshot(this.ink.epoch, this.ink.executedRevision, this.ink.profile, CAP, this.N, S, this.simulatedSeconds,
      physical, this.ink.copyWords(), this.ink.ledger(), this.ink.diffusion?this.ink.diffusionState:undefined);
  }
  destroyPassiveInk(): void { this.inkClosed = true; if (this.ink) { this.ink.closed = true; this.ink.commands.length = 0; } }
  gpu = false;
  lastErr: string | null = null;
  W: number; H: number; N = 0;
  mouse: { x: number; y: number; vx: number; vy: number; active: boolean };
  mR = 62;
  obst: Float32Array<ArrayBuffer>; obstN = 0;
  obstVel: Float32Array<ArrayBuffer>;
  rockHeld = -1;
  _rockDirty = true;
  tankCfg: { w: number; h: number; cx: number };
  hole: { w: number; x: number };
  tap: { on: boolean; x: number; rate: number; acc: number };
  lamScale = 1e-6; curlScale = 1e-6;
  iters = 3;
  bodies: Body2D[] = [];
  maxN = 3200;
  px!: Float32Array; py!: Float32Array; vx!: Float32Array; vy!: Float32Array;
  qx!: Float32Array; qy!: Float32Array; qpx!: Float32Array; qpy!: Float32Array; lam!: Float32Array;
  tvx!: Float32Array; tvy!: Float32Array; curl!: Float32Array;
  nbr!: Int32Array; nbrC!: Uint8Array;
  neighborsOmitted = 0;
  gw = 1; gh = 1;
  cnt!: Int32Array; start!: Int32Array; cur!: Int32Array; ord!: Int32Array;
  tank!: { L: number; R: number; top: number; floor: number };
  _bp?: Float32Array<ArrayBuffer>;
  _geo?: Float32Array<ArrayBuffer>;
  s2x!: Float32Array; s2y!: Float32Array; s2vx!: Float32Array; s2vy!: Float32Array;
  s2rx!: Float32Array; s2ry!: Float32Array;
  _solid2Dirty = true;
  shapeK = SHAPE_STIFF;
  _sp?: Float32Array<ArrayBuffer>;

  constructor(W: number, H: number){
    this.W = W; this.H = H; this.N = 0;
    this.mouse = { x:-1e4, y:-1e4, vx:0, vy:0, active:false };
    this.mR = 62;
    this.obst = new Float32Array(MAX_OBSTACLES * 4);
    this.obstVel = new Float32Array(MAX_OBSTACLES * 2);
    this.obstN = 0;
    this.tankCfg = { w: 0.94, h: 0.62, cx: 0.5 };
    this.hole = { w: 0, x: 0.5 };
    this.tap = { on: false, x: 0.3, rate: 240, acc: 0 };
    this.lamScale = 1e-6;
    this.curlScale = 1e-6;
    this.bodies = [];
    this.maxN = 3200;
    this.alloc();
    this.applyTank();
    this.spawn();
  }
  alloc(){
    const n = CAP;
    this.px = new Float32Array(n); this.py = new Float32Array(n);
    this.vx = new Float32Array(n); this.vy = new Float32Array(n);
    this.qx = new Float32Array(n); this.qy = new Float32Array(n);
    this.qpx = new Float32Array(n); this.qpy = new Float32Array(n);
    this.lam = new Float32Array(n);
    this.tvx = new Float32Array(n); this.tvy = new Float32Array(n);
    this.curl = new Float32Array(n);
    this.nbr = new Int32Array(n * MAXN); this.nbrC = new Uint8Array(n);
    this.gw = 1; this.gh = 1;
    this.cnt = new Int32Array(1); this.start = new Int32Array(2);
    this.cur = new Int32Array(1); this.ord = new Int32Array(n);
    this.s2x = new Float32Array(MAX_SOLID2); this.s2y = new Float32Array(MAX_SOLID2);
    this.s2vx = new Float32Array(MAX_SOLID2); this.s2vy = new Float32Array(MAX_SOLID2);
    this.s2rx = new Float32Array(MAX_SOLID2); this.s2ry = new Float32Array(MAX_SOLID2);
    this._solid2Dirty = true;
  }
  applyTank(){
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
    this.regrid();
  }
  regrid(){
    const fitted = fitGrid2D(this.W, this.H, HRAD);
    this.gw = fitted.gw;
    this.gh = fitted.gh;
    const nc = fitted.nc;
    if (this.cnt.length !== nc){
      this.cnt = new Int32Array(nc);
      this.start = new Int32Array(nc + 1);
      this.cur = new Int32Array(nc);
    }
  }
  resize(fx: number, fy: number){
    this.W *= fx; this.H *= fy;
    for (let i = 0; i < this.N; i++){
      this.px[i] *= fx; this.py[i] *= fy;
      this.vx[i] *= fx; this.vy[i] *= fy;
    }
    this.applyTank();
  }
  spawn(frac = 1){
    this.materialEpoch = nextMaterialEpoch();
    this.simulatedSeconds = 0;
    const t = this.tank, M = MARGIN + S;
    const cols = Math.max(4, Math.floor((t.R - t.L - 2 * M) / S));
    const rowsMax = Math.max(2, Math.floor((t.floor - t.top - M) / S));
    const f = Math.min(Math.max(frac, 0.02), 1);
    const target = Math.min(Math.round(this.maxN * f), CAP);
    const rows = Math.max(1, Math.min(rowsMax, Math.ceil(target / cols)));
    const n = Math.min(cols * rows, target, CAP);
    this.N = n;
    const ox = t.L + M + S / 2, oy = t.floor - MARGIN - S / 2;
    let i = 0;
    for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++, i++){
      if (i >= n) break;
      this.px[i] = ox + c * S + (Math.random() - 0.5) * 1.4;
      this.py[i] = oy - r * S - (c % 2) * (S * 0.5);
      this.vx[i] = 0; this.vy[i] = 0;
    }
    this.lamScale = 1e-6; this.curlScale = 1e-6;
    if (this.ink) { this.ink.reset(this.materialEpoch); this.ink.initialize(n); }
  }
  cellOf(x: number, y: number){
    let cx = x / HRAD | 0, cy = y / HRAD | 0;
    if (cx < 0) cx = 0; else if (cx >= this.gw) cx = this.gw - 1;
    if (cy < 0) cy = 0; else if (cy >= this.gh) cy = this.gh - 1;
    return cx + cy * this.gw;
  }
  buildGrid(){
    this.regrid();
    this.cnt.fill(0);
    for (let i = 0; i < this.N; i++) this.cnt[this.cellOf(this.px[i], this.py[i])]++;
    let acc = 0;
    for (let c = 0; c < this.cnt.length; c++){ this.start[c] = acc; acc += this.cnt[c]; }
    this.start[this.cnt.length] = acc;
    for (let c = 0; c < this.cnt.length; c++) this.cur[c] = this.start[c];
    for (let i = 0; i < this.N; i++) this.ord[this.cur[this.cellOf(this.px[i], this.py[i])]++] = i;
  }
  findNeighbors(){
    this.neighborsOmitted = 0;
    for (let i = 0; i < this.N; i++){
      let k = 0;
      const xi = this.px[i], yi = this.py[i];
      let cx = xi / HRAD | 0, cy = yi / HRAD | 0;
      if (cx < 0) cx = 0; else if (cx >= this.gw) cx = this.gw - 1;
      if (cy < 0) cy = 0; else if (cy >= this.gh) cy = this.gh - 1;
      const base = i * MAXN;
      const y0 = cy > 0 ? cy - 1 : 0, y1 = cy < this.gh - 1 ? cy + 1 : this.gh - 1;
      const x0 = cx > 0 ? cx - 1 : 0, x1 = cx < this.gw - 1 ? cx + 1 : this.gw - 1;
      for (let yy = y0; yy <= y1; yy++)
      for (let xx = x0; xx <= x1; xx++){
        const cell = xx + yy * this.gw;
        for (let e = this.start[cell], en = this.start[cell + 1]; e < en; e++){
          const j = this.ord[e];
          if (j === i) continue;
          const dx = xi - this.px[j], dy = yi - this.py[j];
          if (dx*dx + dy*dy >= HR2) continue;
          if (k < MAXN) this.nbr[base + k++] = j;
          else this.neighborsOmitted++;
        }
      }
      this.nbrC[i] = k;
    }
  }
  /** Snapshot déterministe pour les benchmarks CPU (masse particulaire unitaire). */
  getPhysicalState(): PhysicalState {
    this.assertDiffusionSource();
    if (this.N <= 0) {
      return { particleCount: 0, totalVolume: 0, referenceVolume: 0, occupiedVolume: 0, meanDensity: 0, kineticEnergy: 0 };
    }
    this.buildGrid();
    this.findNeighbors();
    const densities = new Array<number>(this.N);
    let kineticEnergy = 0;
    let finitePositions = true;
    let finiteVelocities = true;
    for (let i = 0; i < this.N; i++){
      let rho = poly6(0);
      const base = i * MAXN;
      for (let k = 0; k < this.nbrC[i]; k++){
        const j = this.nbr[base + k];
        const dx = this.px[i] - this.px[j], dy = this.py[i] - this.py[j];
        rho += poly6(dx * dx + dy * dy);
      }
      densities[i] = rho;
      kineticEnergy += 0.5 * (this.vx[i] * this.vx[i] + this.vy[i] * this.vy[i]);
      if (!Number.isFinite(this.px[i]) || !Number.isFinite(this.py[i])) finitePositions = false;
      if (!Number.isFinite(this.vx[i]) || !Number.isFinite(this.vy[i])) finiteVelocities = false;
    }
    const interior = interiorDensityReport(densities, this.nbrC, RHO0, INTERIOR_NEIGHBOR_FLOOR_2D);
    const ref = referenceVolume(this.N, S, 2);
    const saturation = neighborSaturationReport(
      this.nbrC, this.N, MAXN, this.neighborsOmitted, this.cnt, MAX_CELL_CANDIDATES,
    );
    const occupied = occupiedVolumeFromInteriorDensity(ref, RHO0, interior.interiorMeanDensity);
    return {
      particleCount: this.N,
      totalVolume: ref,
      referenceVolume: ref,
      occupiedVolume: occupied ?? undefined,
      meanDensity: interior.meanDensity / Math.max(RHO0, 1e-12) * 1000,
      interiorMeanDensity: interior.interiorMeanDensity / Math.max(RHO0, 1e-12) * 1000,
      interiorMeanSignedRelativeError: interior.interiorMeanSignedRelativeError,
      interiorMeanAbsoluteRelativeError: interior.interiorMeanAbsoluteRelativeError,
      interiorP95AbsoluteRelativeError: interior.interiorP95AbsoluteRelativeError,
      interiorParticleSamples: interior.interiorParticleSamples,
      kineticEnergy,
      neighborsOmitted: saturation.neighborsOmitted,
      particlesAtNeighborCap: saturation.particlesAtNeighborCap,
      cellsOverCandidateCap: saturation.cellsOverCandidateCap,
      saturatesNeighborCap: saturation.saturatesComparison,
      finitePositions,
      finiteVelocities,
    };
  }
  holeCenter(){
    const t = this.tank;
    return t.L + (t.R - t.L) * this.hole.x;
  }
  dropBody(type: number, x?: number, y?: number, r?: number){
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
    this._solid2Dirty = true;
    return b;
  }
  removeBody(i: number): void {
    if (i < 0 || i >= this.bodies.length) return;
    this.bodies.splice(i, 1);
    this._solid2Dirty = true;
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

  stepRocks(dt: number): void {
    const t = this.tank;
    const g = TUNE.grav * 1.15;
    for (let k = 0; k < this.obstN; k++){
      const o = k * 4, v = k * 2;
      const r = Math.max(this.obst[o + 2], 6);
      if (k === this.rockHeld){
        this.obstVel[v] = 0; this.obstVel[v + 1] = 0;
        continue;
      }
      let vx = this.obstVel[v], vy = this.obstVel[v + 1] + g * dt;
      let x = this.obst[o], y = this.obst[o + 1];
      let cnt = 0, fvx = 0, fvy = 0;
      const Racc = r + S, R2 = Racc * Racc;
      for (let i = 0; i < this.N; i++){
        const dx = this.px[i] - x, dy = this.py[i] - y;
        if (dx * dx + dy * dy < R2){ cnt++; fvx += this.vx[i]; fvy += this.vy[i]; }
      }
      if (cnt > 0){
        fvx /= cnt; fvy /= cnt;
        const sub = Math.min(cnt * S * S / Math.max(Math.PI * r * r, 1), 1.15);
        const dr = Math.min(1, 2.4 * sub * dt);
        vx += (fvx - vx) * dr;
        vy += (fvy - vy) * dr;
        vy -= g * (sub / 2.15) * dt;
      }
      x += vx * dt; y += vy * dt;
      const rest = 0.22;
      if (x - r < t.L){ x = t.L + r; vx = Math.abs(vx) * rest; }
      if (x + r > t.R){ x = t.R - r; vx = -Math.abs(vx) * rest; }
      if (y + r > t.floor - 2){ y = t.floor - 2 - r; vy = -Math.abs(vy) * rest; }
      if (y - r < 0){ y = r; vy = Math.abs(vy) * rest; vx *= (1 - FLEX_MU); }
      this.obst[o] = x; this.obst[o + 1] = y;
      this.obst[o + 3] = Math.hypot(vx, vy);
      this.obstVel[v] = vx; this.obstVel[v + 1] = vy;
    }
    for (let i = 0; i < this.obstN; i++){
      if (i === this.rockHeld) continue;
      const a = i * 4, av = i * 2;
      for (let j = i + 1; j < this.obstN; j++){
        const b = j * 4, bv = j * 2;
        const hit = resolveDisks2(
          this.obst[a], this.obst[a + 1], this.obstVel[av], this.obstVel[av + 1], this.obst[a + 2],
          this.obst[b], this.obst[b + 1], this.obstVel[bv], this.obstVel[bv + 1], this.obst[b + 2]
        );
        this.obst[a] = hit.ax; this.obst[a + 1] = hit.ay;
        this.obstVel[av] = hit.avx; this.obstVel[av + 1] = hit.avy;
        this.obst[b] = hit.bx; this.obst[b + 1] = hit.by;
        this.obstVel[bv] = hit.bvx; this.obstVel[bv + 1] = hit.bvy;
      }
      for (const body of this.bodies){
        const dx = this.obst[a] - body.x, dy = this.obst[a + 1] - body.y;
        const dist = Math.hypot(dx, dy);
        const minD = Math.max(this.obst[a + 2], 6) + body.r + 2;
        if (dist < minD && dist > 1e-3){
          const nx = dx / dist, ny = dy / dist;
          this.obst[a] += nx * (minD - dist);
          this.obst[a + 1] += ny * (minD - dist);
          const vn = (this.obstVel[av] - body.vx) * nx + (this.obstVel[av + 1] - body.vy) * ny;
          if (vn < 0){
            this.obstVel[av] -= nx * vn * 0.62;
            this.obstVel[av + 1] -= ny * vn * 0.62;
          }
        }
      }
    }
  }
  stepBodies(dt: number){
    const t = this.tank;
    for (const b of this.bodies){
      const gB = TUNE.grav * TUNE.bodyGravMul;
      if (b.tx !== null && b.ty !== null){
        b.vx = Math.max(-3000, Math.min(3000, (b.tx - b.x) * 12));
        b.vy = Math.max(-3000, Math.min(3000, (b.ty - b.y) * 12));
      } else {
        b.vy += gB * dt;
      }
      let cnt = 0, fvx = 0, fvy = 0;
      const R = buoyancySampleRadius(b.r, S), R2 = R * R;
      const innerR = b.r + BODY_CONTACT_MARGIN_2D, innerR2 = innerR * innerR;
      for (let i = 0; i < this.N; i++){
        const dx = this.px[i] - b.x, dy = this.py[i] - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= innerR2 && d2 < R2){ cnt++; fvx += this.vx[i]; fvy += this.vy[i]; }
      }
      let sub = 0;
      if (cnt > 0){
        fvx /= cnt; fvy /= cnt;
        sub = submergedShellFraction2D(cnt, b.r, S);
        // Le suivi horizontal conserve les vagues. Verticalement, la traînée
        // d'entrée dans l'eau est plus forte et le courant transmis est borné
        // pour éviter une boucle corps → eau → corps qui injecte de l'énergie.
        if (sub > 0.08){
          const dr = 1 - Math.exp(-2.8 * sub * dt);
          b.vx += (fvx - b.vx) * dr;
          const flowVy = Math.min(b.vy + 360, Math.max(b.vy - 360, fvy));
          b.vy += (flowVy - b.vy) * (1 - Math.exp(-1.4 * sub * dt));
          b.angV += ((fvx - b.vx) * 0.004 - b.angV) * dr;
        }
      }
      if (b.tx === null){
        b.vy += buoyancyVerticalAcceleration(gB, sub, b.ratio) * dt;
        b.vy *= verticalWakeDamping(sub, dt);
      }
      b.angV *= Math.max(0, 1 - 1.2 * dt);
      b.ang += b.angV * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      const rest = 0.3;
      if (b.x - b.r < t.L){ b.x = t.L + b.r; b.vx = Math.abs(b.vx) * rest; b.angV *= 0.6; }
      if (b.x + b.r > t.R){ b.x = t.R - b.r; b.vx = -Math.abs(b.vx) * rest; b.angV *= 0.6; }
      if (b.y + b.r > t.floor - 2){ b.y = t.floor - 2 - b.r; b.vy = -Math.abs(b.vy) * rest; }
      if (b.y - b.r < 0){
        b.y = b.r; b.vy = Math.abs(b.vy) * rest;
        b.vx *= (1 - FLEX_MU);
        b.angV *= (1 - FLEX_MU * 0.6);
      }
    }
    for (let i = 0; i < this.bodies.length; i++){
      const a = this.bodies[i];
      for (let j = i + 1; j < this.bodies.length; j++){
        const c = this.bodies[j];
        const hit = resolveDisks2(a.x, a.y, a.vx, a.vy, a.r, c.x, c.y, c.vx, c.vy, c.r);
        a.x = hit.ax; a.y = hit.ay; a.vx = hit.avx; a.vy = hit.avy;
        c.x = hit.bx; c.y = hit.by; c.vx = hit.bvx; c.vy = hit.bvy;
      }
    }
    for (const b of this.bodies){
      const rr = b.r + 2, rr2 = rr * rr;
      for (let i = 0; i < this.N; i++){
        const dx = this.px[i] - b.x, dy = this.py[i] - b.y;
        const d2 = dx*dx + dy*dy;
        if (d2 < rr2 && d2 > 1e-9){
          const d = Math.sqrt(d2);
          const nx = dx / d, ny = dy / d;
          const px = b.x + dx * (rr / d), py = b.y + dy * (rr / d);
          const svx = b.vx - b.angV * (py - b.y);
          const svy = b.vy + b.angV * (px - b.x);
          const rvx = this.vx[i] - svx, rvy = this.vy[i] - svy;
          const vn = rvx * nx + rvy * ny;
          const vtx = rvx - nx * vn, vty = rvy - ny * vn;
          this.vx[i] = svx + nx * Math.max(vn, 0) * 0.22 + vtx;
          this.vy[i] = svy + ny * Math.max(vn, 0) * 0.22 + vty;
          this.px[i] = px; this.py[i] = py;
        }
      }
    }
  }
  _initSolids2(): void {
    this.s2x.fill(0); this.s2y.fill(0);
    this.s2vx.fill(0); this.s2vy.fill(0);
    this.s2rx.fill(0); this.s2ry.fill(0);
    for (let i = 0; i < this.bodies.length; i++){
      const b = this.bodies[i];
      const rest = restOffsets2(b.r);
      const cth = Math.cos(b.ang), sth = Math.sin(b.ang);
      for (let k = 0; k < SOLID2_PER; k++){
        const idx = i * SOLID2_PER + k;
        const qx = rest[k][0], qy = rest[k][1];
        this.s2rx[idx] = qx; this.s2ry[idx] = qy;
        this.s2x[idx] = b.x + cth * qx - sth * qy;
        this.s2y[idx] = b.y + sth * qx + cth * qy;
        this.s2vx[idx] = b.vx - b.angV * (this.s2y[idx] - b.y);
        this.s2vy[idx] = b.vy + b.angV * (this.s2x[idx] - b.x);
      }
    }
    this._solid2Dirty = false;
  }
  stepShape2(dt: number): void {
    if (this.bodies.length === 0) return;
    if (this._solid2Dirty) this._initSolids2();
    const t = this.tank;
    const rs = 8, rs2 = rs * rs;
    const kS = Math.min(Math.max(this.shapeK > 0.01 ? this.shapeK : SHAPE_STIFF, 0.15), 1);
    for (let bi = 0; bi < this.bodies.length; bi++){
      const b = this.bodies[bi];
      const base = bi * SOLID2_PER;
      const rest = restOffsets2(b.r);
      for (let k = 0; k < SOLID2_PER; k++){
        this.s2rx[base + k] = rest[k][0];
        this.s2ry[base + k] = rest[k][1];
      }
      if (b.tx !== null && b.ty !== null){
        const cth = Math.cos(b.ang), sth = Math.sin(b.ang);
        for (let k = 0; k < SOLID2_PER; k++){
          const qx = this.s2rx[base + k], qy = this.s2ry[base + k];
          this.s2x[base + k] = b.x + cth * qx - sth * qy;
          this.s2y[base + k] = b.y + sth * qx + cth * qy;
          this.s2vx[base + k] = b.vx; this.s2vy[base + k] = b.vy;
        }
        continue;
      }
      for (let k = 0; k < SOLID2_PER; k++){
        const relX = this.s2x[base + k] - b.x, relY = this.s2y[base + k] - b.y;
        const vx = b.vx - b.angV * relY;
        const vy = b.vy + b.angV * relX;
        let x = this.s2x[base + k] + vx * dt;
        let y = this.s2y[base + k] + vy * dt;
        x = Math.min(Math.max(x, t.L + MARGIN), t.R - MARGIN);
        y = Math.min(Math.max(y, MARGIN), t.floor - MARGIN);
        this.s2vx[base + k] = vx; this.s2vy[base + k] = vy;
        this.s2x[base + k] = x; this.s2y[base + k] = y;
      }
      for (let k = 0; k < SOLID2_PER; k++){
        const xi = this.s2x[base + k], yi = this.s2y[base + k];
        let cx = xi / HRAD | 0, cy = yi / HRAD | 0;
        if (cx < 0) cx = 0; else if (cx >= this.gw) cx = this.gw - 1;
        if (cy < 0) cy = 0; else if (cy >= this.gh) cy = this.gh - 1;
        const y0 = cy > 0 ? cy - 1 : 0, y1 = cy < this.gh - 1 ? cy + 1 : this.gh - 1;
        const x0 = cx > 0 ? cx - 1 : 0, x1 = cx < this.gw - 1 ? cx + 1 : this.gw - 1;
        let px = 0, py = 0, nHit = 0;
        for (let yy = y0; yy <= y1; yy++)
        for (let xx = x0; xx <= x1; xx++){
          const cell = xx + yy * this.gw;
          for (let e = this.start[cell], en = this.start[cell + 1]; e < en; e++){
            const j = this.ord[e];
            const dx = xi - this.px[j], dy = yi - this.py[j];
            const d2 = dx * dx + dy * dy;
            if (d2 < rs2 && d2 > 1e-8){
              const dist = Math.sqrt(d2);
              px += dx / dist * (rs - dist);
              py += dy / dist * (rs - dist);
              nHit++;
            }
          }
        }
        if (nHit > 0){
          this.s2x[base + k] += px / nHit * 0.45;
          this.s2y[base + k] += py / nHit * 0.45;
        }
      }
      const pos: [number, number][] = [];
      const qrest: [number, number][] = [];
      for (let k = 0; k < SOLID2_PER; k++){
        pos.push([this.s2x[base + k], this.s2y[base + k]]);
        qrest.push([this.s2rx[base + k], this.s2ry[base + k]]);
      }
      const { com, theta } = shapeMatch2(pos, qrest);
      const cth = Math.cos(theta), sth = Math.sin(theta);
      for (let k = 0; k < SOLID2_PER; k++){
        const qx = this.s2rx[base + k], qy = this.s2ry[base + k];
        const centeredX = this.s2x[base + k] + b.x - com[0];
        const centeredY = this.s2y[base + k] + b.y - com[1];
        const gx = b.x + cth * qx - sth * qy;
        const gy = b.y + sth * qx + cth * qy;
        this.s2x[base + k] = centeredX + (gx - centeredX) * kS;
        this.s2y[base + k] = centeredY + (gy - centeredY) * kS;
      }
      b.ang = theta;
    }
    // The analytic circular contact already projects water in stepBodies.
    // Shape samples orient the body; they must not create invisible footholds.
  }
  bodyPack(){
    const out = this._bp || (this._bp = new Float32Array(MAX_BODIES * 8));
    out.fill(0);
    for (let i = 0; i < this.bodies.length; i++){
      const b = this.bodies[i], o = i * 8;
      out[o] = b.x; out[o+1] = b.y; out[o+2] = b.r; out[o+3] = b.type;
      out[o+4] = b.vx; out[o+5] = b.vy; out[o+6] = b.ang;
    }
    return out;
  }
  solidPack(): Float32Array<ArrayBuffer> {
    const out = this._sp || (this._sp = new Float32Array(MAX_SOLID2 * 4));
    out.fill(0);
    const nB = Math.min(this.bodies.length, MAX_BODIES);
    for (let i = 0; i < nB; i++){
      for (let k = 0; k < SOLID2_PER; k++){
        const src = i * SOLID2_PER + k;
        const o = src * 4;
        out[o] = this.s2x[src]; out[o + 1] = this.s2y[src];
        out[o + 3] = i + 1;
      }
    }
    return out;
  }
  project(i: number){
    let x = this.qx[i], y = this.qy[i];
    const t = this.tank, M = MARGIN;
    if (y > t.top){
      x = Math.min(Math.max(x, t.L + M), t.R - M);
    }
    if (y > t.floor - M){
      const hw = this.hole.w;
      const inHole = hw > 0 && Math.abs(x - this.holeCenter()) < hw / 2;
      if (!inHole && y > t.floor - M && x >= t.L - M && x <= t.R + M) y = t.floor - M;
    }
    const ob = this.obst;
    for (let k = 0; k < this.obstN; k++){
      const ox = ob[k*4], oy = ob[k*4+1], orad = ob[k*4+2];
      const dx = x - ox, dy = y - oy;
      const d2 = dx*dx + dy*dy, rr = orad + 2;
      if (d2 < rr*rr && d2 > 1e-9){
        const d = Math.sqrt(d2);
        const f = rr / d;
        let mx = dx * f - dx, my = dy * f - dy;
        const md = Math.sqrt(mx*mx + my*my);
        const MP = 0.9;
        if (md > MP){ const s = MP / md; mx *= s; my *= s; }
        x += mx; y += my;
      }
    }
    for (const b of this.bodies){
      const dx = x - b.x, dy = y - b.y;
      const d2 = dx*dx + dy*dy, rr = b.r + 2;
      if (d2 < rr*rr && d2 > 1e-9){
        const d = Math.sqrt(d2), f = rr / d;
        x = b.x + dx * f; y = b.y + dy * f;
      }
    }
    if (this.mouse.active){
      const mr = this.mR;
      const dx = x - this.mouse.x, dy = y - this.mouse.y, d2 = dx*dx + dy*dy;
      if (d2 < mr*mr && d2 > 1e-9){
        const f = mr / Math.sqrt(d2);
        x = this.mouse.x + dx * f; y = this.mouse.y + dy * f;
      }
    }
    this.qx[i] = x; this.qy[i] = y;
  }
  emitTap(dt: number){
    const tp = this.tap;
    if (!tp.on || tp.rate <= 0) { tp.acc = 0; return; }
    const before = this.N;
    const reserved = this.ink?.reserveIds(Math.max(0, Math.min(Math.floor(tp.acc + tp.rate * dt), CAP - this.N))) ?? 0;
    tp.acc += tp.rate * dt;
    while (tp.acc >= 1 && this.N < CAP){
      tp.acc -= 1;
      const i = this.N++;
      this.px[i] = this.W * tp.x + (Math.random() - 0.5) * 20;
      this.py[i] = this.H * 0.08 + Math.random() * 8;
      this.vx[i] = (Math.random() - 0.5) * 70;
      this.vy[i] = 220;
      this.lam[i] = 0; this.curl[i] = 0; this.nbrC[i] = 0;
      this.ink?.birth(i, reserved + i - before);
    }
    if (tp.acc > 60) tp.acc = 0;
    if (this.ink && this.N !== before) {
      this.ink.record({ revision: ++this.ink.revision, kind: 'transport', acceptedQ: 0, clippedQ: 0,
        emittedQ: (this.N - before) * this.ink.emitter, removedQ: 0 });
      this.ink.executedRevision = this.ink.revision;
    }
  }
  cull(){
    let n = this.N;
    let removedQ = 0;
    for (let i = 0; i < n; i++){
      if (this.py[i] > this.H + 130 || this.px[i] < -180 || this.px[i] > this.W + 180){
        n--;
        removedQ += this.ink?.remove(i, n) ?? 0;
        if (i !== n){
          this.px[i] = this.px[n]; this.py[i] = this.py[n];
          this.vx[i] = this.vx[n]; this.vy[i] = this.vy[n];
          this.qx[i] = this.qx[n]; this.qy[i] = this.qy[n];
          this.qpx[i] = this.qpx[n]; this.qpy[i] = this.qpy[n];
          this.lam[i] = this.lam[n];
          this.tvx[i] = this.tvx[n]; this.tvy[i] = this.tvy[n];
          this.curl[i] = this.curl[n]; this.nbrC[i] = this.nbrC[n];
          this.nbr.copyWithin(i * MAXN, n * MAXN, n * MAXN + MAXN);
        }
        i--;
      }
    }
    this.N = n;
    if (this.ink && removedQ > 0) {
      this.ink.record({ revision: ++this.ink.revision, kind: 'transport', acceptedQ: 0, clippedQ: 0, emittedQ: 0, removedQ });
      this.ink.executedRevision = this.ink.revision;
    }
  }
  step(dt: number){
    if(this.ink?.closed)throw new MaterialError('aborted');
    if(this.ink?.diffusion){
      const admission=this.preflightMaterialBatch(1,dt);
      if(!admission.ok){if(admission.reason==='faulted')this.ink.markTerminalFault();
        throw new MaterialError(admission.reason==='faulted'?'faulted':admission.reason==='unsupported'?'unsupported':admission.reason==='budget'?'budget':'invalid');}
      if(dt===0)return;
    }
    if (this.ink?.closed) throw new MaterialError('aborted');
    this.ink?.flush(this.N, this.px, this.py);
    this.ink?.diffusion?.execute(this.diffusionSource(),dt,this.diffusionSolids(),this.ink.revision+1);
    const px = this.px, py = this.py, vx = this.vx, vy = this.vy;
    const qx = this.qx, qy = this.qy, lam = this.lam;
    const nbr = this.nbr, nbrC = this.nbrC;
    this.emitTap(dt);
    this.buildGrid();
    this.findNeighbors();
    const m = this.mouse, mR = this.mR;
    for (let i = 0; i < this.N; i++){
      vy[i] += TUNE.grav * dt;
      const sp = Math.sqrt(vx[i]*vx[i] + vy[i]*vy[i]);
      if (sp > MAXSPD){ const f = MAXSPD / sp; vx[i] *= f; vy[i] *= f; }
      if (m.active){
        const dx = px[i] - m.x, dy = py[i] - m.y, d2 = dx*dx + dy*dy;
        const rr = mR*mR*1.7;
        if (d2 < rr){
          const fall = 1 - d2 / rr;
          vx[i] += m.vx * fall * dt * 10;
          vy[i] += m.vy * fall * dt * 10;
        }
      }
      qx[i] = px[i] + vx[i] * dt; qy[i] = py[i] + vy[i] * dt;
      this.project(i);
    }
    const maxCorr = S * 0.45;
    this.qpx.set(qx.subarray(0, this.N));
    this.qpy.set(qy.subarray(0, this.N));
    for (let it = 0; it < this.iters; it++){
      for (let i = 0; i < this.N; i++){
        let rho = poly6(0), sgx = 0, sgy = 0, s2 = 0;
        const base = i * MAXN, k = nbrC[i];
        for (let mm = 0; mm < k; mm++){
          const j = nbr[base + mm];
          const dx = qx[i] - qx[j], dy = qy[i] - qy[j];
          const r2 = dx*dx + dy*dy;
          if (r2 >= HR2) continue;
          rho += poly6(r2);
          const r = Math.sqrt(r2) || 1e-6;
          const g = K_SPKY * (HRAD - r) * (HRAD - r) / r / RHO0;
          const gx = g * dx, gy = g * dy;
          s2 += gx*gx + gy*gy;
          sgx -= gx; sgy -= gy;
        }
        s2 += sgx*sgx + sgy*sgy;
        lam[i] = pbfLambda(pbfCompressionConstraint(rho, RHO0), s2, LAMBDA_EPS);
      }
      const dxs = this.tvx, dys = this.tvy;
      for (let i = 0; i < this.N; i++){
        let dlx = 0, dly = 0;
        const base = i * MAXN, k = nbrC[i];
        for (let mm = 0; mm < k; mm++){
          const j = nbr[base + mm];
          const dx = qx[i] - qx[j], dy = qy[i] - qy[j];
          const r2 = dx*dx + dy*dy;
          if (r2 >= HR2 || r2 < 1e-12) continue;
          const r = Math.sqrt(r2);
          // ∇W_spiky(d) = K_SPKY (h−r)² d/r : le /r normalise d. Un second /r
          // (ancienne version) divisait Δp par r (5–26 px) : λ était juste mais
          // la correction 10× trop faible, d'où une colonne comprimée de 27 %.
          const g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
          const c = -(lam[i] + lam[j]) / RHO0 * g;
          dlx += c * dx; dly += c * dy;
        }
        const cl = Math.sqrt(dlx*dlx + dly*dly);
        if (cl > maxCorr){ const f = maxCorr / cl; dlx *= f; dly *= f; }
        dxs[i] = dlx; dys[i] = dly;
      }
      for (let i = 0; i < this.N; i++){
        const nx = jacobiMomentumCorrect(qx[i], this.qpx[i], dxs[i]);
        const ny = jacobiMomentumCorrect(qy[i], this.qpy[i], dys[i]);
        const [sx, sy] = clampStep(nx - qx[i], ny - qy[i], 0, S * 0.50);
        this.qpx[i] = qx[i]; this.qpy[i] = qy[i];
        qx[i] += sx; qy[i] += sy;
        this.project(i);
      }
    }
    const inv = 1 / dt;
    for (let i = 0; i < this.N; i++){
      vx[i] = (qx[i] - px[i]) * inv;
      vy[i] = (qy[i] - py[i]) * inv;
      const sp2 = vx[i]*vx[i] + vy[i]*vy[i];
      if (sp2 > MAXSPD*MAXSPD){ const f = MAXSPD / Math.sqrt(sp2); vx[i] *= f; vy[i] *= f; }
      px[i] = qx[i]; py[i] = qy[i];
    }
    if (this.obstN > 0){
      const ob = this.obst;
      for (let i = 0; i < this.N; i++){
        for (let k = 0; k < this.obstN; k++){
          const dx = qx[i] - ob[k*4], dy = qy[i] - ob[k*4+1];
          const rr = ob[k*4+2] + 2.5;
          const d2 = dx*dx + dy*dy;
          if (d2 < rr*rr && d2 > 1e-9){
            const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
            const vn = vx[i]*nx + vy[i]*ny;
            if (vn < 0){ vx[i] -= vn*nx; vy[i] -= vn*ny; }
            else if (vn > 90){
              const ex = vn - 90;
              vx[i] -= ex*nx; vy[i] -= ex*ny;
            }
            vx[i] *= 0.96; vy[i] *= 0.96;
            const vn2 = vx[i] * nx + vy[i] * ny;
            vx[i] -= (vx[i] - vn2 * nx) * FLEX_MU;
            vy[i] -= (vy[i] - vn2 * ny) * FLEX_MU;
          }
        }
      }
    }
    this.tvx.set(vx.subarray(0, this.N), 0);
    this.tvy.set(vy.subarray(0, this.N), 0);
    const tvx = this.tvx, tvy = this.tvy;
    for (let i = 0; i < this.N; i++){
      let ax = 0, ay = 0;
      const base = i * MAXN, k = nbrC[i];
      for (let mm = 0; mm < k; mm++){
        const j = nbr[base + mm];
        const dx = qx[i] - qx[j], dy = qy[i] - qy[j];
        const w = poly6(dx*dx + dy*dy);
        ax += (tvx[j] - tvx[i]) * w;
        ay += (tvy[j] - tvy[i]) * w;
      }
      vx[i] += XSPH / RHO0 * ax;
      vy[i] += XSPH / RHO0 * ay;
    }
    {
      const cw = this.curl;
      for (let i = 0; i < this.N; i++){
        let curl = 0;
        const base = i * MAXN, k = nbrC[i];
        for (let mm = 0; mm < k; mm++){
          const j = nbr[base + mm];
          const dx = px[i] - px[j], dy = py[i] - py[j];
          const r2 = dx*dx + dy*dy;
          if (r2 >= HR2 || r2 < 1e-12) continue;
          const r = Math.sqrt(r2);
          const g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
          curl += (vx[j] - vx[i]) * g * dy - (vy[j] - vy[i]) * g * dx;
        }
        cw[i] = curl;
      }
      if (TUNE.vortEps > 0){
        for (let i = 0; i < this.N; i++){
          let gx = 0, gy = 0;
          const wi = Math.abs(cw[i]);
          const base = i * MAXN, k = nbrC[i];
          for (let mm = 0; mm < k; mm++){
            const j = nbr[base + mm];
            const dx = px[i] - px[j], dy = py[i] - py[j];
            const r2 = dx*dx + dy*dy;
            if (r2 >= HR2 || r2 < 1e-12) continue;
            const r = Math.sqrt(r2);
            const g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
            const dwj = Math.abs(cw[j]) - wi;
            gx -= g * dx * dwj;
            gy -= g * dy * dwj;
          }
          const gl = Math.sqrt(gx*gx + gy*gy);
          if (gl > 1e-9 && wi > 1e-9){
            const nx = gx / gl, ny = gy / gl;
            vx[i] += TUNE.vortEps * wi * ny * dt;
            vy[i] += -TUNE.vortEps * wi * nx * dt;
          }
        }
      }
    }
    if (TUNE.cohK > 0){
      for (let i = 0; i < this.N; i++){
        let cx = 0, cy = 0;
        const base = i * MAXN, k = nbrC[i];
        for (let mm = 0; mm < k; mm++){
          const j = nbr[base + mm];
          const dx = px[j] - px[i], dy = py[j] - py[i];
          const d2 = dx*dx + dy*dy;
          if (d2 >= HR2 || d2 < 1e-12) continue;
          const d = Math.sqrt(d2);
          const c = TUNE.cohK * cohesionC(d, HRAD) * dt;
          cx += c * dx / d;
          cy += c * dy / d;
        }
        vx[i] += cx;
        vy[i] += cy;
      }
    }
    this.cull();
    this.stepBodies(dt);
    this.stepShape2(dt);
    this.stepRocks(dt);
    let mLam = 1e-6;
    for (let i = 0; i < this.N; i++) mLam = Math.max(mLam, Math.abs(this.lam[i]));
    this.lamScale = Math.min(Math.max(this.lamScale * 0.98, mLam), 1e9);
    let mCurl = 1e-6;
    for (let i = 0; i < this.N; i++) mCurl = Math.max(mCurl, Math.abs(this.curl[i]));
    this.curlScale = Math.min(Math.max(this.curlScale * 0.98, mCurl), 1e9);
    this.simulatedSeconds += dt;
    if (this.ink) { this.ink.revision++; this.ink.executedRevision = this.ink.revision;this.ink.diffusion?.noteRevision(this.ink.revision); }
  }
  geoPack(){
    const t = this.tank, h = this.hole;
    const out = this._geo || (this._geo = new Float32Array(8));
    out[0] = 1;
    out[1] = t.L; out[2] = t.R; out[3] = t.top; out[4] = t.floor;
    out[5] = h.w > 0 ? this.holeCenter() : -1e5;
    out[6] = h.w > 0 ? h.w / 2 : 0;
    out[7] = h.w > 0 ? 1 : 0;
    return out;
  }
  packInto(buf: Float32Array<ArrayBuffer>, mode = 0){
    const cl = (v: number) => Math.min(Math.max(v, -1), 1);
    for (let i = 0; i < this.N; i++){
      const spd = Math.min(Math.sqrt(this.vx[i]*this.vx[i] + this.vy[i]*this.vy[i]), 1000);
      let val = spd;
      if (mode === 1)      val = spd / 600;
      else if (mode === 2) val = cl(this.lam[i] / this.lamScale);
      else if (mode === 3) val = cl(this.curl[i] / this.curlScale);
      else if (mode === 4) val = this.nbrC[i] / MAXN;
      buf[i*4]   = this.px[i];
      buf[i*4+1] = this.py[i];
      buf[i*4+2] = val;
      buf[i*4+3] = mode === 0 ? Math.atan2(this.vy[i], this.vx[i]) : 0;
    }
  }
}
