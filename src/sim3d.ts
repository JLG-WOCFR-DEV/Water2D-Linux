import {
  SIMPARAMS3_SIZE, CAP3_MAX,
  kGridCount, kGridScan, kGridScatter,
  kPredict, kLambda, kDeltaCalc, kDeltaApply,
  kFinalize, kVelSave, kCurl, kVCCCalc, kVCCApply,
  kAliveScan, kCompactA, kCompactVelA, kCompactB, kCompactVelB,
  kRenderPack, kFillIndirect, kBodyAccum, kBodyInt, kBodyPush, kBodyPack, MAX_BODIES_3
} from './wgsl3d';

const HRAD = 28;
const CAP = CAP3_MAX;
export const TUNE3 = { vortEps: 8, cohK: 20, grav: 1400 };

const WG = 64;

type F32 = Float32Array<ArrayBuffer>;
type U32 = Uint32Array<ArrayBuffer>;

export interface GPPipe { layout: GPUBindGroupLayout; pipe: GPUComputePipeline; }

export interface Body3D {
  type: number; r: number; x: number; y: number; z: number;
  vx: number; vy: number; vz: number; ratio: number;
  tx: number | null; ty: number | null; tz: number | null;
}

// Bac 3D : boîte centrée en x/z, sol y=0
export class Sim3D {
  device: GPUDevice;
  gpu = true;
  dim = 3;
  CAP = CAP;
  N = 0;
  aliveN = 0;
  maxN = 20000;
  tap: { on: boolean; rate: number; acc: number; x: number };
  bodies: Body3D[] = [];
  _bodyDirty = true;
  _rockDirty = true;
  mouse: { on: boolean; ro: [number, number, number]; rd: [number, number, number]; mv: [number, number, number]; rad: number };
  lastErr: string | null = null;

  boxMin: [number, number, number];
  boxMax: [number, number, number];

  pvBuf!: GPUBuffer; velBuf!: GPUBuffer; qqBuf!: GPUBuffer; qvBuf!: GPUBuffer;
  tmpBuf!: GPUBuffer; tmp2Buf!: GPUBuffer; velOldBuf!: GPUBuffer; accBuf!: GPUBuffer;
  outBuf!: GPUBuffer; curlVBuf!: GPUBuffer; lamBuf!: GPUBuffer; aliveBuf!: GPUBuffer;
  aliveDstBuf!: GPUBuffer; sidxBuf!: GPUBuffer; statsBuf!: GPUBuffer; paramsBuf!: GPUBuffer;
  mouseBuf!: GPUBuffer; bStateBuf!: GPUBuffer; bCtlBuf!: GPUBuffer; bOutBuf!: GPUBuffer;
  bAccBuf!: GPUBuffer; obstBuf!: GPUBuffer; indirectBuf!: GPUBuffer;

  rocks: F32; rockN = 0;
  floorOn = 1.0;
  iters = 3;
  _errStreak = 0;
  densityErr?: number;
  spawnMax = 0;

  gw = 1; gh = 1; gz = 1; _nc = 0;
  _gcount!: GPUBuffer; _gstart!: GPUBuffer; _gcur!: GPUBuffer;
  _zeroG?: U32;
  _pollBusy = false;
  _gen = 0;
  _zeroStats?: U32; _zeroBAcc?: U32;

  _spawnData: F32; _spawnAlive: U32; _zeroVel: F32;
  _bdArr: F32; _ctlArr: F32; _mouseArr: F32;

  _stageA!: GPUBuffer; _stageB!: GPUBuffer;
  _bgCache!: Map<string, GPUBindGroup>;
  _entries!: Record<string, GPUBuffer[]>;
  _prm?: F32;
  _hc?: [number, number, number];
  _maxPass?: number;
  _passCount = 0;

  kGridCount!: GPPipe; kGridScan!: GPPipe; kGridScatter!: GPPipe;
  kPredict!: GPPipe; kLambda!: GPPipe; kDeltaCalc!: GPPipe; kDeltaApply!: GPPipe;
  kFinalize!: GPPipe; kVelSave!: GPPipe; kCurl!: GPPipe; kVCCCalc!: GPPipe; kVCCApply!: GPPipe;
  kAliveScan!: GPPipe; kCompactA!: GPPipe; kCompactVelA!: GPPipe; kCompactB!: GPPipe; kCompactVelB!: GPPipe;
  kRenderPack!: GPPipe; kFillIndirect!: GPPipe;
  kBodyAccum!: GPPipe; kBodyInt!: GPPipe; kBodyPush!: GPPipe; kBodyPack!: GPPipe;

  static async create(device: GPUDevice){
    const sim = new Sim3D(device);
    await sim._init();
    return sim;
  }

  constructor(device: GPUDevice){
    this.device = device;
    this.gpu = true;
    this.dim = 3;
    this.CAP = CAP;
    this.N = 0;
    this.aliveN = 0;
    this.maxN = 20000;
    this.tap = { on: false, rate: 600, acc: 0, x: 0.3 };
    this.bodies = [];
    this._bodyDirty = true;
    this._rockDirty = true;
    this.mouse = { on:false, ro:[0,0,0], rd:[0,1,0], mv:[0,0,0], rad:90 };
    this.lastErr = null;

    // bac : 440 x 300 x 440
    this.boxMin = [-220, 0, -220];
    this.boxMax = [220, 300, 220];

    device.lost?.then(info => { this.lastErr = 'lost: ' + (info.reason || ''); });
    device.addEventListener?.('uncapturederror', e => {
      this.lastErr = (e.error && e.error.message) || String(e.error || e);
    });

    const U = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    const B = (size: number) => device.createBuffer({ size, usage: U });
    this.pvBuf       = B(CAP * 16);
    this.velBuf      = B(CAP * 16);
    this.qqBuf       = B(CAP * 16);
    this.qvBuf       = B(CAP * 16);
    this.tmpBuf      = B(CAP * 16);
    this.tmp2Buf     = B(CAP * 16);
    this.velOldBuf   = B(CAP * 16);
    this.accBuf      = B(CAP * 16);
    this.outBuf      = B(CAP * 16);
    this.curlVBuf    = B(CAP * 16);
    this.lamBuf      = B(CAP * 4);
    this.aliveBuf    = B(CAP * 4);
    this.aliveDstBuf = B(CAP * 4);
    this.sidxBuf     = B(CAP * 4);
    this.statsBuf    = B(64);
    this.paramsBuf   = device.createBuffer({ size: SIMPARAMS3_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.mouseBuf    = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.bStateBuf   = B(MAX_BODIES_3 * 2 * 16);
    this.bCtlBuf     = B(MAX_BODIES_3 * 4 * 4);
    this.bOutBuf     = B(MAX_BODIES_3 * 16);
    this.bAccBuf     = B(MAX_BODIES_3 * 4 * 4);
    this.obstBuf     = B(16 * 16);
    this.rocks = new Float32Array(64);
    this.rockN = 0;
    this.floorOn = 1.0;
    this.iters = 3;
    this._errStreak = 0;
    this.densityErr = 0;
    this.indirectBuf = device.createBuffer({ size: 16, usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });

    device.queue.writeBuffer(this.indirectBuf, 0, new Uint32Array([6, 0, 0, 0]));
    device.queue.writeBuffer(this.statsBuf, 0, new Uint32Array(16));

    this.gw = 1; this.gh = 1; this.gz = 1;
    this._nc = 0;
    this._pollBusy = false;
    // compteur de génération : ignore les polls périmés après spawn()
    this._gen = 0;

    // tampons réutilisés (aucune allocation par frame ni par spawn)
    this._spawnData = new Float32Array(CAP * 4);
    this._spawnAlive = new Uint32Array(CAP);
    this._zeroVel = new Float32Array(CAP * 4);
    this._bdArr = new Float32Array(MAX_BODIES_3 * 8);
    this._ctlArr = new Float32Array(MAX_BODIES_3 * 4);
    this._mouseArr = new Float32Array(12);
  }

  async _init(){
    const device = this.device;
    await this._mkPipelines();
    this.regrid();
    this._stageA = device.createBuffer({ size: CAP * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    this._stageB = device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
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
          layout: d.createPipelineLayout({ bindGroupLayouts: [layout] }),
          compute: { module: mod, entryPoint: 'main' }
        })
      };
    };
    this.kGridCount   = await mkPipe(kGridCount,   ['u','r','r','w']);
    this.kGridScan    = await mkPipe(kGridScan,    ['u','r','w','w','w']);
    this.kGridScatter = await mkPipe(kGridScatter, ['u','r','r','w','w']);
    this.kPredict     = await mkPipe(kPredict,     ['u','r','r','w','w','r','u','r']);
    this.kLambda      = await mkPipe(kLambda,      ['u','r','r','r','r','w','w']);
    this.kDeltaCalc   = await mkPipe(kDeltaCalc,   ['u','r','r','r','r','r','w','r']);
    this.kDeltaApply  = await mkPipe(kDeltaApply,   ['u','w','r','r']);
    this.kFinalize    = await mkPipe(kFinalize,    ['u','w','w','r','r','w','r']);
    this.kVelSave     = await mkPipe(kVelSave,     ['u','r','w']);
    this.kCurl        = await mkPipe(kCurl,        ['u','r','r','r','r','r','w','w']);
    this.kVCCCalc     = await mkPipe(kVCCCalc,     ['u','r','r','r','r','r','r','r','w']);
    this.kVCCApply    = await mkPipe(kVCCApply,    ['u','w','r','r']);
    this.kAliveScan   = await mkPipe(kAliveScan,   ['u','r','w','w']);
    this.kCompactA    = await mkPipe(kCompactA,    ['u','r','r','r','w']);
    this.kCompactVelA = await mkPipe(kCompactVelA, ['u','r','r','r','w']);
    this.kCompactB    = await mkPipe(kCompactB,    ['u','w','r','w','w']);
    this.kCompactVelB = await mkPipe(kCompactVelB, ['u','w','r','w','w']);
    this.kRenderPack  = await mkPipe(kRenderPack,  ['u','r','r','w']);
    this.kFillIndirect= await mkPipe(kFillIndirect,['u','w','w']);
    this.kBodyAccum   = await mkPipe(kBodyAccum,   ['u','r','r','r','r','w']);
    this.kBodyInt     = await mkPipe(kBodyInt,     ['u','r','w','r']);
    this.kBodyPush    = await mkPipe(kBodyPush,    ['u','w','w','r','r']);
    this.kBodyPack    = await mkPipe(kBodyPack,    ['u','r','w']);

    this._bgCache = new Map();
    this._buildEntries();
  }

  _buildEntries(): void {
    const e = {
      gridCount:  [this.paramsBuf, this.pvBuf, this.aliveBuf, this._gcount],
      gridScan:   [this.paramsBuf, this._gcount, this._gstart, this._gcur, this.statsBuf],
      gridScatter:[this.paramsBuf, this.pvBuf, this.aliveBuf, this._gcur, this.sidxBuf],
      predict:    [this.paramsBuf, this.pvBuf, this.velBuf, this.qqBuf, this.qvBuf, this.aliveBuf],
      lambda:     [this.paramsBuf, this.qqBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.statsBuf],
      deltaCalc:  [this.paramsBuf, this.qqBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.lamBuf, this.tmpBuf, this.obstBuf],
      deltaApply: [this.paramsBuf, this.qqBuf, this.aliveBuf, this.tmpBuf],
      finalize:   [this.paramsBuf, this.pvBuf, this.velBuf, this.qqBuf, this.qvBuf, this.aliveBuf, this.obstBuf],
      velSave:    [this.paramsBuf, this.velBuf, this.velOldBuf],
      curl:       [this.paramsBuf, this.pvBuf, this.velBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.curlVBuf, this.statsBuf],
      vccCalc:    [this.paramsBuf, this.pvBuf, this.velBuf, this.aliveBuf, this._gstart, this.sidxBuf, this.velOldBuf, this.curlVBuf, this.accBuf],
      vccApply:   [this.paramsBuf, this.velBuf, this.aliveBuf, this.accBuf],
      aliveScan:  [this.paramsBuf, this.aliveBuf, this.aliveDstBuf, this.statsBuf],
      compactA:   [this.paramsBuf, this.pvBuf, this.aliveBuf, this.aliveDstBuf, this.tmpBuf],
      compactVelA:[this.paramsBuf, this.velBuf, this.aliveBuf, this.aliveDstBuf, this.tmp2Buf],
      compactB:   [this.paramsBuf, this.pvBuf, this.tmpBuf, this.aliveBuf, this.statsBuf],
      compactVelB:[this.paramsBuf, this.velBuf, this.tmp2Buf, this.aliveBuf, this.statsBuf],
      renderPack: [this.paramsBuf, this.pvBuf, this.aliveBuf, this.outBuf],
      fillIndirect:[this.paramsBuf, this.statsBuf, this.indirectBuf],
      bodyAccum:  [this.paramsBuf, this.pvBuf, this.velBuf, this.aliveBuf, this.bStateBuf, this.bAccBuf],
      bodyInt:    [this.paramsBuf, this.bAccBuf, this.bStateBuf, this.bCtlBuf],
      bodyPush:   [this.paramsBuf, this.pvBuf, this.velBuf, this.aliveBuf, this.bStateBuf],
      bodyPack:   [this.paramsBuf, this.bStateBuf, this.bOutBuf]
    };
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

  _pass(enc: GPUCommandEncoder, name: string, k: GPPipe, n = CAP): void {
    const p = enc.beginComputePass();
    p.setPipeline(k.pipe);
    p.setBindGroup(0, this._bg(name, k));
    p.dispatchWorkgroups(Math.ceil(n / WG));
    p.end();
  }

  regrid(): void {
    const [mnx, , mnz] = this.boxMin, [mxx, , mxz] = this.boxMax;
    const gw = Math.ceil((mxx - mnx) / HRAD) + 1;
    const gh = Math.ceil((this.boxMax[1] - this.boxMin[1]) / HRAD) + 1;
    const gz = Math.ceil((mxz - mnz) / HRAD) + 1;
    const nc = gw * gh * gz;
    // vérifier AVANT de toucher gw/gh/gz : sinon les kernels indexent hors bornes
    if (nc > 16383){ this.lastErr = 'grille 3D trop grande (' + nc + ' cellules)'; return; }
    this.gw = gw; this.gh = gh; this.gz = gz;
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

  spawn(frac = 1): void {
    const f = Math.min(Math.max(frac, 0.02), 1);
    const target = Math.min(Math.round(this.maxN * f), CAP);
    const s = 16, M = 10;
    const nx = Math.floor(((this.boxMax[0] - this.boxMin[0]) - 2 * M) / s);
    const nz = Math.floor(((this.boxMax[2] - this.boxMin[2]) - 2 * M) / s);
    const perLayer = nx * nz;
    const maxLayers = Math.max(1, Math.floor(((this.boxMax[1] - this.boxMin[1]) - 2 * M) / s));
    this.spawnMax = perLayer * maxLayers;
    const layers = Math.max(1, Math.min(Math.ceil(target / perLayer), maxLayers));
    const data = this._spawnData, alive = this._spawnAlive;
    data.fill(0); alive.fill(0);
    let i = 0;
    outer:
    for (let ly = 0; ly < layers; ly++){
      for (let z = 0; z < nz; z++){
        for (let x = 0; x < nx; x++){
          if (i >= target) break outer;
          data[i*4]   = this.boxMin[0] + M + s/2 + x * s + (Math.random() - 0.5) * 2;
          data[i*4+1] = M + s/2 + ly * s + (Math.random() - 0.5) * 2;
          data[i*4+2] = this.boxMin[2] + M + s/2 + z * s + (Math.random() - 0.5) * 2;
          i++;
        }
      }
    }
    this.N = i;
    this.aliveN = i;
    this.tap.acc = 0;
    this._gen++;
    alive.fill(1, 0, i);
    const q = this.device.queue;
    q.writeBuffer(this.pvBuf, 0, data);
    q.writeBuffer(this.velBuf, 0, this._zeroVel);
    q.writeBuffer(this.aliveBuf, 0, alive);
  }

  dropBody(type: number): Body3D {
    if (this.bodies.length >= MAX_BODIES_3) this.bodies.shift();
    const r = type === 1 ? 30 : 22;
    const b = {
      type,
      r,
      x: (Math.random() - 0.5) * 200,
      y: this.boxMax[1] - 40,
      z: (Math.random() - 0.5) * 200,
      vx: 0, vy: 0, vz: 0,
      ratio: type === 1 ? 0.45 : 0.65,
      tx: null, ty: null, tz: null
    };
    this.bodies.push(b);
    this._bodyDirty = true;
    return b;
  }

  addRock(x: number, z: number, r: number): void {
    if (this.rockN >= 16) return;
    this.rocks[this.rockN * 4]     = x;
    this.rocks[this.rockN * 4 + 1] = r * 0.55;
    this.rocks[this.rockN * 4 + 2] = z;
    this.rocks[this.rockN * 4 + 3] = r;
    this.rockN++;
    this._rockDirty = true;
  }

  clearRocks(): void {
    this.rockN = 0;
    this._rockDirty = true;
  }

  randomRocks(n = 6): void {
    this.clearRocks();
    for (let i = 0; i < n; i++){
      const a = Math.random() * Math.PI * 2;
      const d = 60 + Math.random() * 130;
      this.addRock(Math.cos(a) * d, Math.sin(a) * d, 18 + Math.random() * 26);
    }
  }

  _writeBodies(){
    const q = this.device.queue;
    const bd = this._bdArr;
    bd.fill(0);
    for (let i = 0; i < this.bodies.length && i < MAX_BODIES_3; i++){
      const b = this.bodies[i], o = i * 8;
      bd[o]   = b.x; bd[o+1] = b.y; bd[o+2] = b.z; bd[o+3] = b.r;
      bd[o+4] = b.vx; bd[o+5] = b.vy; bd[o+6] = b.vz; bd[o+7] = b.ratio;
    }
    q.writeBuffer(this.bStateBuf, 0, bd);
    q.writeBuffer(this.bCtlBuf, 0, this._ctlSnapshot());
    this._bodyDirty = false;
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

  holeCenter3(out?: number[] | Float32Array): [number, number, number] {
    const o = out ?? [];
    o[0] = this.boxMin[0] + (this.boxMax[0] - this.boxMin[0]) * this.tap.x;
    o[1] = this.boxMax[1] + 60;
    o[2] = 0;
    return o as [number, number, number];
  }

  step(dt: number): void {
    this._maxPass = this._maxPass ?? 99;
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
    else q.writeBuffer(this.bCtlBuf, 0, this._ctlSnapshot());
    if (this._rockDirty){
      q.writeBuffer(this.obstBuf, 0, this.rocks);
      this._rockDirty = false;
    }

    const m = this.mouse;
    const ma = this._mouseArr;
    ma[0] = m.on ? 1 : 0;
    ma.set(m.ro, 1); ma.set(m.rd, 4); ma.set(m.mv, 7);
    ma[10] = m.rad; ma[11] = 0;
    q.writeBuffer(this.mouseBuf, 0, ma);

    const prm = this._prm || (this._prm = new Float32Array(SIMPARAMS3_SIZE / 4));
    prm.fill(0);
    // ordre strict du struct SimParams (wgsl3d) — aucune allocation
    prm[0] = dt; prm[1] = this.N; prm[2] = emitK; prm[3] = performance.now() % 1000; prm[4] = 0;
    prm[5] = 1e-6; prm[6] = 1e-6;
    prm[7] = this.gw; prm[8] = this.gh; prm[9] = this.gz;
    prm[10] = TUNE3.grav; prm[11] = TUNE3.vortEps; prm[12] = TUNE3.cohK;
    prm[13] = this.boxMin[0]; prm[14] = this.boxMax[0];
    prm[15] = this.boxMin[1]; prm[16] = this.boxMax[1];
    prm[17] = this.boxMin[2]; prm[18] = this.boxMax[2];
    const hc = this.holeCenter3(this._hc || (this._hc = [0, 0, 0]));
    prm[19] = hc[0]; prm[20] = hc[1]; prm[21] = hc[2];
    prm[22] = this.bodies.length; prm[23] = this.rockN; prm[24] = this.floorOn;
    prm[25] = this.iters;
    q.writeBuffer(this.paramsBuf, 0, prm);
    this._zeroStats ||= new Uint32Array(16);
    this._zeroBAcc ||= new Uint32Array(MAX_BODIES_3 * 4);
    q.writeBuffer(this.statsBuf, 0, this._zeroStats);
    q.writeBuffer(this.bAccBuf, 0, this._zeroBAcc);
    if (this._zeroG) q.writeBuffer(this._gcount, 0, this._zeroG);

    const enc = this.device.createCommandEncoder();
    const nSim = Math.max(this.N, 1);
    let pi = 0;
    const pass = (name: string, k: GPPipe, n: number) => { if (++pi <= (this._maxPass ?? 99)) this._pass(enc, name, k, n); };
    pass('gridCount', this.kGridCount, nSim);
    pass('gridScan', this.kGridScan, 1);
    pass('gridScatter', this.kGridScatter, nSim);
    pass('predict', this.kPredict, nSim);
    for (let it = 0; it < this.iters; it++){
      pass('lambda', this.kLambda, nSim);
      pass('deltaCalc', this.kDeltaCalc, nSim);
      pass('deltaApply', this.kDeltaApply, nSim);
    }
    pass('finalize', this.kFinalize, nSim);
    pass('velSave', this.kVelSave, nSim);
    pass('curl', this.kCurl, nSim);
    pass('vccCalc', this.kVCCCalc, nSim);
    pass('vccApply', this.kVCCApply, nSim);
    if (this.bodies.length > 0){
      pass('bodyAccum', this.kBodyAccum, nSim);
      pass('bodyInt', this.kBodyInt, 1);
      pass('bodyPush', this.kBodyPush, nSim);
      pass('bodyPack', this.kBodyPack, MAX_BODIES_3);
    }
    pass('aliveScan', this.kAliveScan, 1);
    pass('compactA', this.kCompactA, nSim);
    pass('compactVelA', this.kCompactVelA, nSim);
    pass('compactB', this.kCompactB, nSim);
    pass('compactVelB', this.kCompactVelB, nSim);
    pass('renderPack', this.kRenderPack, nSim);
    pass('fillIndirect', this.kFillIndirect, 1);
    this._passCount = pi;
    q.submit([enc.finish()]);

    this._poll();
  }

  _poll(){
    if (this._pollBusy) return;
    this._pollBusy = true;
    const gen = this._gen;
    const run = async () => {
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.statsBuf, 0, this._stageB, 0, 64);
      if (this.bodies.length > 0) enc.copyBufferToBuffer(this.bStateBuf, 0, this._stageB, 64, 128);
      this.device.queue.submit([enc.finish()]);
      await this._stageB.mapAsync(GPUMapMode.READ);
      // spawn() entre-temps : lecture périmée, on n'écrase pas l'état
      if (gen !== this._gen){ this._stageB.unmap(); return; }
      const u = new Uint32Array(this._stageB.getMappedRange());
      this.aliveN = Math.min(u[0] || this.aliveN, CAP);
      const bitsToF = (b: number) => { const a = new Uint32Array(1); a[0] = b; return new Float32Array(a.buffer)[0]; };
      const dErr = bitsToF(u[4]) || 0;
      this.densityErr = dErr;
      if (dErr < 0.06){
        if (++this._errStreak > 40 && this.iters > 1){ this.iters--; this._errStreak = 0; }
      } else {
        this._errStreak = 0;
        if (dErr > 0.5 && this.iters < 3) this.iters = 3;
      }
      if (this.bodies.length > 0){
        const bf = new Float32Array(this._stageB.getMappedRange(), 64);
        for (let i = 0; i < this.bodies.length && i < MAX_BODIES_3; i++){
          const b = this.bodies[i], o = i * 8;
          if (b.tx === null){
            b.x = bf[o]; b.y = bf[o+1]; b.z = bf[o+2];
            b.vx = bf[o+4]; b.vy = bf[o+5]; b.vz = bf[o+6];
          }
        }
      }
      this._stageB.unmap();
    };
    run().catch(e => { if (!this.lastErr) this.lastErr = 'poll: ' + (e && e.message || e); })
         .finally(() => { this._pollBusy = false; });
  }
}
