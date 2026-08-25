import {
  SIMPARAMS_SIZE, MAX_OBST,
  kGridCount, kGridScan, kGridScatter,
  kPredict, kLambda, kDeltaCalc, kDeltaApply, kFinalize,
  kVelSave, kCurl, kVCCCalc, kVCCApply,
  kBodyAccum, kBodiesInt, kBodyPush,
  kAliveScan, kCompactA, kCompactB,
  kRenderPack
} from './wgslComp';
import type { Body2D } from './sim';

export const S = 11;
const HRAD = 26;
const MARGIN = 4;
const CAP = 4000;
const MAX_BODIES = 4;
export const TUNE = { vortEps: 4, cohK: 45, grav: 1500 };

const WG = 64;

export interface GPPipe { layout: GPUBindGroupLayout; pipe: GPUComputePipeline; }
type F32 = Float32Array<ArrayBuffer>;
type U32 = Uint32Array<ArrayBuffer>;

export class SimGPU {
  device: GPUDevice;
  W: number; H: number; N = 0;
  CAP = CAP;
  gpu = true;
  mouse: { x: number; y: number; vx: number; vy: number; active: boolean };
  mR = 62;
  obst: F32; obstN = 0;
  tankCfg: { w: number; h: number; cx: number };
  hole: { w: number; x: number };
  tap: { on: boolean; x: number; rate: number; acc: number };
  lamScale = 1e-6; curlScale = 1e-6;
  iters = 3;
  _errStreak = 0;
  densityErr?: number;
  bodies: Body2D[] = [];
  maxN = 3200;
  lastErr: string | null = null;

  pvBuf!: GPUBuffer; qqBuf!: GPUBuffer; tmpBuf!: GPUBuffer; velOldBuf!: GPUBuffer;
  outBuf!: GPUBuffer; lamBuf!: GPUBuffer; curlBuf!: GPUBuffer; aliveBuf!: GPUBuffer;
  aliveDstBuf!: GPUBuffer; sidxBuf!: GPUBuffer; bodyBuf!: GPUBuffer; bodyCtlBuf!: GPUBuffer;
  bAccBuf!: GPUBuffer; obstBuf!: GPUBuffer; statsBuf!: GPUBuffer; paramsBuf!: GPUBuffer;
  indirectBuf!: GPUBuffer;

  _zeroStats: U32; _zeroBAcc: U32;
  _spawnData: F32; _spawnAlive: U32;

  tank!: { L: number; R: number; top: number; floor: number };

  gw = 1; gh = 1; _nc = 0;
  _gcount!: GPUBuffer; _gstart!: GPUBuffer; _gcur!: GPUBuffer;
  _zeroG?: U32;
  _bodyDirty = true;
  _viewMode = 0;
  _pollBusy = false;
  _gen = 0;
  _pendingResize: [number, number] | null = null;
  _stageA!: GPUBuffer; _stageB!: GPUBuffer; _stageC!: GPUBuffer;
  _bgCache!: Map<string, GPUBindGroup>;
  _entries!: Record<string, GPUBuffer[]>;
  _prm?: F32;
  _geo?: F32;
  _bp?: F32;
  _bdArr?: F32;
  _ctlArr?: F32;
  kGridCount!: GPPipe; kGridScan!: GPPipe; kGridScatter!: GPPipe;
  kPredict!: GPPipe; kLambda!: GPPipe; kDeltaCalc!: GPPipe; kDeltaApply!: GPPipe;
  kFinalize!: GPPipe; kVelSave!: GPPipe; kCurl!: GPPipe; kVCCCalc!: GPPipe; kVCCApply!: GPPipe;
  kBodyAccum!: GPPipe; kBodiesInt!: GPPipe; kBodyPush!: GPPipe;
  kAliveScan!: GPPipe; kCompactA!: GPPipe; kCompactB!: GPPipe;
  kRenderPack!: GPPipe;

  static async create(W: number, H: number, existingDevice?: GPUDevice){
    const mk = async (device: GPUDevice) => {
      const s = new SimGPU(W, H, device);
      await s._init();
      return s;
    };
    if (existingDevice) return await mk(existingDevice);
    if (!navigator.gpu) throw new Error('WebGPU requis pour la sim GPU');
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error('pas d\'adaptateur GPU');
    const device = await adapter.requestDevice();
    return await mk(device);
  }

  constructor(W: number, H: number, device: GPUDevice){
    this.device = device;
    this.W = W; this.H = H;
    this.N = 0;
    this.CAP = CAP;
    this.gpu = true;
    this.mouse = { x:-1e4, y:-1e4, vx:0, vy:0, active:false };
    this.mR = 62;
    this.obst = new Float32Array(MAX_OBST * 4);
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

    device.lost?.then(info => { this.lastErr = 'lost: ' + (info.reason || 'unknown'); });
    device.addEventListener?.('uncapturederror', e => {
      this.lastErr = (e.error && e.error.message) || String(e.error || e);
    });

    const U = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    const B = (size: number) => device.createBuffer({ size, usage: U });
    this.pvBuf       = B(CAP * 16);
    this.qqBuf       = B(CAP * 16);
    this.tmpBuf      = B(CAP * 16);
    this.velOldBuf   = B(CAP * 16);
    this.outBuf      = B(CAP * 16);
    this.lamBuf      = B(CAP * 4);
    this.curlBuf     = B(CAP * 4);
    this.aliveBuf    = B(CAP * 4);
    this.aliveDstBuf = B(CAP * 4);
    this.sidxBuf     = B(CAP * 4);
    this.bodyBuf     = B(MAX_BODIES * 8 * 4);
    this.bodyCtlBuf  = B(MAX_BODIES * 4 * 4);
    this.bAccBuf     = B(MAX_BODIES * 4 * 4);
    this.obstBuf     = B(MAX_OBST * 4 * 4);
    this.statsBuf    = B(64);
    this.paramsBuf   = device.createBuffer({ size: SIMPARAMS_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.indirectBuf = device.createBuffer({ size: 16, usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST });

    // tampons réutilisés (aucune allocation par frame)
    this._zeroStats = new Uint32Array(16);
    this._zeroBAcc  = new Uint32Array(MAX_BODIES * 4);
    this._spawnData = new Float32Array(CAP * 4);
    this._spawnAlive = new Uint32Array(CAP);

    device.queue.writeBuffer(this.indirectBuf, 0, new Uint32Array([6, 0, 0, 0]));
    device.queue.writeBuffer(this.statsBuf, 0, new Uint32Array(16));

    this.gw = 1; this.gh = 1;
    this._nc = 0;
    this._bodyDirty = true;
    this._viewMode = 0;
    this._pollBusy = false;
    // compteur de génération : ignore les polls périmés après spawn()
    this._gen = 0;
    this._pendingResize = null;
  }

  async _init(){
    const device = this.device;
    await this._mkPipelines();
    this.regrid();
    this.applyTank();
    this._stageA = device.createBuffer({ size: CAP * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    this._stageB = device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    this._stageC = device.createBuffer({ size: 128, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  }

  async _mkPipelines(){
    const d = this.device;
    const mkPipe = async (code: string, kinds: string[]): Promise<GPPipe> => {
      const mod = d.createShaderModule({ code });
      const info = await Promise.race<GPUCompilationInfo | null>([
        mod.getCompilationInfo(),
        new Promise(r => setTimeout(() => r(null), 2500))
      ]);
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
    this.kDeltaCalc   = await mkPipe(kDeltaCalc,   ['u','r','r','r','r','r','w']);
    this.kDeltaApply  = await mkPipe(kDeltaApply,  ['u','w','r','r']);
    this.kFinalize    = await mkPipe(kFinalize,    ['u','w','r','w','r']);
    this.kVelSave     = await mkPipe(kVelSave,     ['u','r','w']);
    this.kCurl        = await mkPipe(kCurl,        ['u','r','r','r','r','w','w']);
    this.kVCCCalc     = await mkPipe(kVCCCalc,     ['u','r','r','r','r','r','r','w']);
    this.kVCCApply    = await mkPipe(kVCCApply,    ['u','w','r','r']);
    this.kBodiesInt   = await mkPipe(kBodiesInt,   ['u','r','w','r']);
    this.kBodyAccum   = await mkPipe(kBodyAccum,   ['u','r','r','r','w']);
    this.kBodyPush    = await mkPipe(kBodyPush,    ['u','w','r']);
    this.kAliveScan   = await mkPipe(kAliveScan,   ['u','r','w','w']);
    this.kCompactA    = await mkPipe(kCompactA,    ['u','r','r','r','w']);
    this.kCompactB    = await mkPipe(kCompactB,    ['u','w','r','w','w']);
    this.kRenderPack  = await mkPipe(kRenderPack,  ['u','r','r','r','r','w','r','r']);
    this._bgCache = new Map();
  }

  _buildEntries(): void {
    this._entries = {
      gridCount:  [this.paramsBuf, this.pvBuf, this.aliveBuf, this._gcount],
      gridScan:   [this.paramsBuf, this._gcount, this._gstart, this._gcur, this.statsBuf],
      gridScatter:[this.paramsBuf, this.pvBuf, this.aliveBuf, this._gcur, this.sidxBuf],
      predict:    [this.paramsBuf, this.pvBuf, this.qqBuf, this.aliveBuf, this.obstBuf, this.bodyBuf],
      lambda:     [this.paramsBuf, this.qqBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.statsBuf],
      deltaCalc:  [this.paramsBuf, this.qqBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.tmpBuf],
      deltaApply: [this.paramsBuf, this.qqBuf, this.aliveBuf, this.tmpBuf],
      finalize:   [this.paramsBuf, this.pvBuf, this.qqBuf, this.aliveBuf, this.obstBuf],
      velSave:    [this.paramsBuf, this.pvBuf, this.velOldBuf],
      curl:       [this.paramsBuf, this.pvBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.curlBuf, this.statsBuf],
      vccCalc:    [this.paramsBuf, this.pvBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.velOldBuf, this.curlBuf, this.tmpBuf],
      vccApply:   [this.paramsBuf, this.pvBuf, this.aliveBuf, this.tmpBuf],
      bodiesInt:  [this.paramsBuf, this.bAccBuf, this.bodyBuf, this.bodyCtlBuf],
      bodyAccum:  [this.paramsBuf, this.pvBuf, this.aliveBuf, this.bodyBuf, this.bAccBuf],
      bodyPush:   [this.paramsBuf, this.pvBuf, this.bodyBuf],
      aliveScan:  [this.paramsBuf, this.aliveBuf, this.aliveDstBuf, this.statsBuf],
      compactA:   [this.paramsBuf, this.pvBuf, this.aliveBuf, this.aliveDstBuf, this.tmpBuf],
      compactB:   [this.paramsBuf, this.pvBuf, this.tmpBuf, this.aliveBuf, this.statsBuf],
      renderPack: [this.paramsBuf, this.pvBuf, this.aliveBuf, this.lamBuf, this.curlBuf, this.outBuf, this._gstart, this.sidxBuf]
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

  _pass(enc: GPUCommandEncoder, name: string, k: GPPipe, n = CAP): void {
    const p = enc.beginComputePass();
    p.setPipeline(k.pipe);
    p.setBindGroup(0, this._bg(name, k));
    p.dispatchWorkgroups(Math.ceil(n / WG));
    p.end();
  }

  regrid(): void {
    this.gw = Math.ceil(this.W / HRAD) + 1;
    this.gh = Math.ceil(this.H / HRAD) + 1;
    const nc = this.gw * this.gh;
    if (this._nc !== nc){
      this._nc = nc;
      this._zeroG = new Uint32Array(nc);
      this._gcount?.destroy(); this._gstart?.destroy(); this._gcur?.destroy();
      const U = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
      this._gcount = this.device.createBuffer({ size: nc * 4, usage: U });
      this._gstart = this.device.createBuffer({ size: (nc + 1) * 4, usage: U });
      this._gcur   = this.device.createBuffer({ size: nc * 4, usage: U });
      this._buildEntries();
    }
  }

  applyTank(): void {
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

  resize(fx: number, fy: number): void {
    this.W *= fx; this.H *= fy;
    this.applyTank();
    this._pendingResize = [fx, fy];
  }

  spawn(frac = 1): void {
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
    this._bodyDirty = true;
  }

  holeCenter(): number {
    const t = this.tank;
    return t.L + (t.R - t.L) * this.hole.x;
  }

  dropBody(type: number, x?: number, y?: number, r?: number): Body2D {
    if (this.bodies.length >= MAX_BODIES) this.bodies.shift();
    const t = this.tank;
    const b = {
      type,
      r: r || 26,
      x: x !== undefined ? x : t.L + (t.R - t.L) * (0.3 + 0.4 * Math.random()),
      y: y !== undefined ? y : Math.max(40, t.top - 30),
      vx: 0, vy: 0, ang: 0, angV: 0,
      ratio: type === 1 ? 0.45 : 0.65,
      tx: null, ty: null
    };
    this.bodies.push(b);
    this._bodyDirty = true;
    return b;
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

  _ctlSnapshot(){
    const ctl = this._ctlArr || (this._ctlArr = new Float32Array(MAX_BODIES * 4));
    ctl.fill(0);
    for (let i = 0; i < this.bodies.length && i < MAX_BODIES; i++){
      const b = this.bodies[i];
      const grab = b.tx !== null && b.tx !== undefined;
      ctl[i*4]   = grab ? b.tx ?? 0 : 0;
      ctl[i*4+1] = grab ? b.ty ?? 0 : 0;
      ctl[i*4+2] = grab ? 1 : 0;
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

  step(dt: number): void {
    const q = this.device.queue;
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

    if (this._bodyDirty) this._writeBodies();
    else q.writeBuffer(this.bodyCtlBuf, 0, this._ctlSnapshot());
    q.writeBuffer(this.obstBuf, 0, this.obst);

    const m = this.mouse, t = this.tank;
    const prm = this._prm || (this._prm = new Float32Array(SIMPARAMS_SIZE / 4));
    prm.fill(0);
    // ordre strict du struct SimParams (wgslComp) — aucune allocation
    prm[0] = dt; prm[1] = this.N; prm[2] = emitK; prm[3] = performance.now() % 1000; prm[4] = this._viewMode;
    prm[5] = this.lamScale; prm[6] = this.curlScale;
    prm[7] = this.gw; prm[8] = this.gh;
    prm[9] = m.active ? 1 : 0; prm[10] = m.x; prm[11] = m.y; prm[12] = m.vx; prm[13] = m.vy; prm[14] = this.mR;
    prm[15] = TUNE.grav; prm[16] = TUNE.vortEps; prm[17] = TUNE.cohK;
    prm[18] = this.W; prm[19] = this.H;
    prm[20] = this.W * tp.x; prm[21] = this.H * 0.08;
    prm[22] = t.L; prm[23] = t.R; prm[24] = t.top; prm[25] = t.floor;
    prm[26] = this.holeCenter();
    prm[27] = this.hole.w > 0 ? this.hole.w / 2 : 0;
    prm[28] = this.hole.w > 0 ? 1 : 0;
    prm[29] = this.obstN; prm[30] = this.bodies.length;
    q.writeBuffer(this.paramsBuf, 0, prm);
    q.writeBuffer(this.statsBuf, 0, this._zeroStats);
    q.writeBuffer(this.bAccBuf, 0, this._zeroBAcc);
    if (this._zeroG) q.writeBuffer(this._gcount, 0, this._zeroG);

    const enc = this.device.createCommandEncoder();
    const nSim = Math.max(this.N, 1);
    this._pass(enc, 'gridCount', this.kGridCount, nSim);
    this._pass(enc, 'gridScan', this.kGridScan, 1);
    this._pass(enc, 'gridScatter', this.kGridScatter, nSim);
    this._pass(enc, 'predict', this.kPredict, nSim);
    for (let it = 0; it < this.iters; it++){
      this._pass(enc, 'lambda', this.kLambda, nSim);
      this._pass(enc, 'deltaCalc', this.kDeltaCalc, nSim);
      this._pass(enc, 'deltaApply', this.kDeltaApply, nSim);
    }
    this._pass(enc, 'finalize', this.kFinalize, nSim);
    this._pass(enc, 'velSave', this.kVelSave, nSim);
    this._pass(enc, 'curl', this.kCurl, nSim);
    this._pass(enc, 'vccCalc', this.kVCCCalc, nSim);
    this._pass(enc, 'vccApply', this.kVCCApply, nSim);
    this._pass(enc, 'bodyAccum', this.kBodyAccum, nSim);
    this._pass(enc, 'bodiesInt', this.kBodiesInt, 1);
    this._pass(enc, 'bodyPush', this.kBodyPush, nSim);
    this._pass(enc, 'aliveScan', this.kAliveScan, 1);
    this._pass(enc, 'compactA', this.kCompactA, nSim);
    this._pass(enc, 'compactB', this.kCompactB, nSim);
    this._pass(enc, 'renderPack', this.kRenderPack, nSim);
    enc.copyBufferToBuffer(this.statsBuf, 0, this.indirectBuf, 4, 4);
    q.submit([enc.finish()]);

    this._poll();

    if (this._pendingResize){
      const [fx, fy] = this._pendingResize;
      this._pendingResize = null;
      this._doGpuResize(fx, fy);
    }
  }

  async getAvgSpeed(){
    try {
      await this.device.queue.onSubmittedWorkDone();
      const bytes = Math.min(this.N || 0, CAP) * 16;
      if (bytes === 0) return 0;
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.pvBuf, 0, this._stageA, 0, bytes);
      this.device.queue.submit([enc.finish()]);
      await this._stageA.mapAsync(GPUMapMode.READ, 0, bytes);
      const d = new Float32Array(this._stageA.getMappedRange());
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

  async readBodies(){
    try {
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.bodyBuf, 0, this._stageC, 0, 128);
      this.device.queue.submit([enc.finish()]);
      await this._stageC.mapAsync(GPUMapMode.READ);
      const f = new Float32Array(this._stageC.getMappedRange().slice(0));
      this._stageC.unmap();
      const out = [];
      for (let i = 0; i < MAX_BODIES * 2; i++){
        out.push([+(f[i*8]).toFixed(1), +(f[i*8+1]).toFixed(1), +f[i*8+3]]);
      }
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
      this.device.queue.submit([enc.finish()]);
      await this._stageB.mapAsync(GPUMapMode.READ);
      // spawn() entre-temps : lecture périmée, on n'écrase pas l'état
      if (gen !== this._gen){ this._stageB.unmap(); return; }
      const view = this._stageB.getMappedRange();
      const u = new Uint32Array(view, 0, 16);
      const bitsToF = (b: number) => { const a = new Uint32Array(1); a[0] = b; return new Float32Array(a.buffer)[0]; };
      this.N = Math.min(u[0] || this.N, CAP);
      const mLam = bitsToF(u[2]), mCurl = bitsToF(u[3]);
      if (mLam > 0) this.lamScale = Math.min(Math.max(this.lamScale * 0.98, mLam), 1e9);
      if (mCurl > 0) this.curlScale = Math.min(Math.max(this.curlScale * 0.98, mCurl), 1e9);
      // solveur adaptatif : réduit les itérations quand la densité converge
      const dErr = bitsToF(u[4]) || 0;
      this.densityErr = dErr;
      if (dErr < 0.06){
        if (++this._errStreak > 40 && this.iters > 1){ this.iters--; this._errStreak = 0; }
      } else {
        this._errStreak = 0;
        if (dErr > 0.5 && this.iters < 3) this.iters = 3;
      }
      const bf = new Float32Array(view, 64, 32);
      for (let i = 0; i < this.bodies.length && i < MAX_BODIES; i++){
        const b = this.bodies[i], o = i * 8;
        if (b.tx === null){
          b.x = bf[o]; b.y = bf[o+1];
          b.vx = bf[o+4]; b.vy = bf[o+5]; b.ang = bf[o+6]; b.angV = bf[o+7];
        }
      }
      this._stageB.unmap();
    };
    run().catch(e => { if (!this.lastErr) this.lastErr = 'poll: ' + (e && e.message || e); })
         .finally(() => { this._pollBusy = false; });
  }

  async _doGpuResize(fx: number, fy: number){
    try {
      await this.device.queue.onSubmittedWorkDone();
      const down = this.device.createBuffer({ size: CAP * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const up   = this.device.createBuffer({ size: CAP * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.pvBuf, 0, down, 0, CAP * 16);
      this.device.queue.submit([enc.finish()]);
      await down.mapAsync(GPUMapMode.READ);
      const d = new Float32Array(down.getMappedRange().slice(0));
      down.unmap();
      down.destroy();
      const n = Math.min(this.N, CAP);
      for (let i = 0; i < n; i++){
        d[i*4] *= fx; d[i*4+1] *= fy;
        d[i*4+2] *= fx; d[i*4+3] *= fy;
      }
      this.device.queue.writeBuffer(up, 0, d);
      const enc2 = this.device.createCommandEncoder();
      enc2.copyBufferToBuffer(up, 0, this.pvBuf, 0, CAP * 16);
      this.device.queue.submit([enc2.finish()]);
      up.destroy();
    } catch (e){
      this.lastErr = String(e);
    }
  }
}
