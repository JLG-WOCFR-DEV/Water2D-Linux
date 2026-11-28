// Parité matérielle du compteur de grille 3D : kGridCountSubgroup (ballot +
// shuffle, quatre tours) contre kGridCount (un atomicAdd par particule).
//
// Les deux noyaux sont importés depuis src/shaders/3d/kernels.ts via Vite, donc
// le WGSL comparé est exactement celui du produit (HEAD, SimParams, cellId).
// Trois comparaisons bit exactes par cas : atomique == oracle JS, subgroup ==
// oracle JS, subgroup == atomique. Les positions synthétiques sont placées à
// 10–90 % de l'intérieur d'une cellule : l'oracle ne dépend alors d'aucun
// arrondi f32 de la division par HRAD.
//
// Une seconde partie pilote de vrais Sim3D (subgroupScan actif / inactif) et
// compare la grille produite par le produit à un comptage atomique de
// référence exécuté sur les mêmes buffers de positions.
//
// Usage : node scripts/subgroup-grid-parity.mjs [--out <dossier>] [--skip-sim] [--probe-only]
// Codes de sortie : 0 identique, 1 écart de comptage, 2 non testable
// (pas de `subgroups` ou adaptateur logiciel), 3 erreur du harnais.
import { chromium } from 'playwright';
import { createServer as createViteServer } from 'vite';
import { createServer as createNetServer } from 'node:net';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const argValue = (name, fallback) => {
  const at = argv.indexOf(name);
  return at >= 0 && argv[at + 1] ? argv[at + 1] : fallback;
};
const OUT_DIR = resolve(ROOT, argValue('--out', 'docs/reviews/2026-11-28-subgroup-grid-parity'));
const SKIP_SIM = argv.includes('--skip-sim');
const PAGE_PATH = '/__subgroup_grid_parity.html';

const sha256 = data => createHash('sha256').update(data).digest('hex');
const freePort = () => new Promise((ok, ko) => {
  const s = createNetServer();
  s.once('error', ko);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});

// ---------------------------------------------------------------------------
// Code exécuté dans la page (WebGPU réel). Sérialisé par Playwright : aucune
// capture de variables Node.
// ---------------------------------------------------------------------------
async function pageProbe() {
  if (!navigator.gpu) return { ok: false, reason: 'navigator.gpu absent' };
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return { ok: false, reason: 'aucun adaptateur' };
  const info = adapter.info ?? {};
  return {
    ok: true,
    hasSubgroups: adapter.features.has('subgroups'),
    isFallbackAdapter: info.isFallbackAdapter ?? adapter.isFallbackAdapter ?? null,
    info: {
      vendor: info.vendor ?? null, architecture: info.architecture ?? null,
      device: info.device ?? null, description: info.description ?? null,
      subgroupMinSize: info.subgroupMinSize ?? null, subgroupMaxSize: info.subgroupMaxSize ?? null,
    },
    features: [...adapter.features].sort(),
    userAgent: navigator.userAgent,
  };
}

async function pageKernelParity() {
  const { kGridCount, kGridCountSubgroup } = await import('/src/shaders/3d/kernels.ts');
  const { SIMPARAMS3_SIZE, HRAD3 } = await import('/src/shaders/3d/head.ts');
  const hex = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .map(b => b.toString(16).padStart(2, '0')).join('');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  const device = await adapter.requestDevice({ requiredFeatures: ['subgroups'] });
  const gpuErrors = [];
  let lost = null;
  device.addEventListener('uncapturederror', e => gpuErrors.push(String(e.error?.message ?? e.error).slice(0, 400)));
  void device.lost.then(i => { lost = `${i.reason}: ${i.message}`; });

  const compile = async (label, code) => {
    device.pushErrorScope('validation');
    const module = device.createShaderModule({ label, code });
    const messages = (await module.getCompilationInfo()).messages
      .filter(m => m.type === 'error').map(m => `${m.lineNum}:${m.linePos} ${m.message}`);
    const pipeline = await device.createComputePipelineAsync({ label, layout: 'auto', compute: { module, entryPoint: 'main' } });
    const err = await device.popErrorScope();
    if (err || messages.length) throw new Error(`${label}: ${err?.message ?? ''} ${messages.join(' | ')}`);
    return pipeline;
  };
  const atomicPipe = await compile('parity.gridCountAtomic', kGridCount);
  const subgroupPipe = await compile('parity.gridCountSubgroup', kGridCountSubgroup);

  // --- sonde : taille réelle des subgroups et identifiants de voie ---
  const probePipe = await compile('parity.subgroupProbe', `enable subgroups;
@group(0) @binding(0) var<storage, read_write> out : array<vec2u>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u,
        @builtin(subgroup_size) size : u32,
        @builtin(subgroup_invocation_id) lane : u32) {
  if (gid.x < arrayLength(&out)) { out[gid.x] = vec2u(size, lane); }
}`);
  const readBuffer = async (buffer, bytes) => {
    const stage = device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = device.createCommandEncoder();
    enc.copyBufferToBuffer(buffer, 0, stage, 0, bytes);
    device.queue.submit([enc.finish()]);
    await stage.mapAsync(GPUMapMode.READ);
    const copy = new Uint32Array(stage.getMappedRange().slice(0));
    stage.unmap(); stage.destroy();
    return copy;
  };
  const STORAGE = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
  let probe;
  {
    const invocations = 64 * 8;
    const out = device.createBuffer({ size: invocations * 8, usage: STORAGE });
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(probePipe);
    pass.setBindGroup(0, device.createBindGroup({ layout: probePipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: out } }] }));
    pass.dispatchWorkgroups(8);
    pass.end();
    device.queue.submit([enc.finish()]);
    const data = await readBuffer(out, invocations * 8);
    out.destroy();
    const sizes = new Set(); let maxLane = 0; let laneEqualsLocalModSize = true;
    for (let i = 0; i < invocations; i++) {
      const size = data[2 * i], lane = data[2 * i + 1];
      sizes.add(size); maxLane = Math.max(maxLane, lane);
      if (size === 0 || lane !== (i % 64) % size) laneEqualsLocalModSize = false;
    }
    probe = { workgroupSize: 64, observedSubgroupSizes: [...sizes].sort((a, b) => a - b), maxLaneId: maxLane, laneEqualsLocalIndexModSize: laneEqualsLocalModSize, firstWorkgroup: Array.from(data.slice(0, 128)) };
  }

  // --- générateur déterministe ---
  const rng = seed => { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const GRIDS = {
    // Bac par défaut 440 × 300 × 440, HRAD 28.
    box1: { gw: 16, gh: 11, gz: 16, min: [-220, 0, -220] },
    // Domaine élargi de l'ordre de celui des 100k particules.
    big: { gw: 40, gh: 27, gz: 40, min: [-560, 0, -560] },
    // Grille non cubique à petites dimensions impaires.
    odd: { gw: 7, gh: 3, gz: 5, min: [-13.5, 2.25, 100.125] },
  };
  const cellOf = (g, c) => c[0] + (c[1] + c[2] * g.gh) * g.gw;
  const randCell = (g, r) => [Math.floor(r() * g.gw), Math.floor(r() * g.gh), Math.floor(r() * g.gz)];
  const cellList = (g, r, k) => { const seen = new Map(); while (seen.size < Math.min(k, g.gw * g.gh * g.gz)) { const c = randCell(g, r); seen.set(cellOf(g, c), c); } return [...seen.values()]; };
  const PATTERNS = {
    random: (g, r) => () => randCell(g, r),
    oneCell: (g, r) => { const c = randCell(g, r); return () => c; },
    lastCell: g => { const c = [g.gw - 1, g.gh - 1, g.gz - 1]; return () => c; },
    cycle: (g, r, k) => { const list = cellList(g, r, k); return i => list[i % list.length]; },
    randomAmong: (g, r, k) => { const list = cellList(g, r, k); return () => list[Math.floor(r() * list.length)]; },
    runs: (g, r, k) => { const list = cellList(g, r, 257); return i => list[Math.floor(i / k) % list.length]; },
    outOfBox: (g, r) => () => [Math.floor(r() * (g.gw + 6)) - 3, Math.floor(r() * (g.gh + 6)) - 3, Math.floor(r() * (g.gz + 6)) - 3],
  };
  const ALIVE = {
    all: () => () => 1,
    random70: r => () => (r() < 0.7 ? 1 : 0),
    random5: r => () => (r() < 0.05 ? 1 : 0),
    none: () => () => 0,
    alternate: () => i => i & 1,
    onlyLast: (r, n) => i => (i === n - 1 ? 1 : 0),
    lane0Dead: () => i => (i % 32 === 0 ? 0 : 1),
    head40Dead: () => i => (i % 64 < 40 ? 0 : 1),
    // Valeurs non nulles autres que 1 : le noyau teste alive != 0.
    nonUnit: r => () => (r() < 0.5 ? 0 : 2 + Math.floor(r() * 1000)),
  };

  const buildCase = spec => {
    const g = GRIDS[spec.grid];
    const nc = g.gw * g.gh * g.gz;
    const n = spec.n;
    // Les buffers dépassent N : les entrées au-delà de P.N sont vivantes et
    // valides, elles ne doivent être comptées par aucun des deux noyaux.
    const len = spec.exactBuffers ? Math.max(n, 1) : Math.ceil(n / 64) * 64 + 64;
    const r = rng(spec.seed);
    const pick = PATTERNS[spec.pattern](g, r, spec.k);
    const aliveOf = ALIVE[spec.alive](r, n);
    const cells = new Array(len);
    for (let i = 0; i < len; i++) cells[i] = pick(i);
    if (spec.sorted) {
      const head = cells.slice(0, n).sort((a, b) => cellOf(g, a.map((v, d) => Math.min(Math.max(v, 0), [g.gw, g.gh, g.gz][d] - 1))) - cellOf(g, b.map((v, d) => Math.min(Math.max(v, 0), [g.gw, g.gh, g.gz][d] - 1))));
      for (let i = 0; i < n; i++) cells[i] = head[i];
    }
    const pos = new Float32Array(len * 4);
    const alive = new Uint32Array(len);
    const expected = new Uint32Array(nc);
    let aliveCount = 0;
    for (let i = 0; i < len; i++) {
      const c = cells[i];
      for (let d = 0; d < 3; d++) pos[4 * i + d] = g.min[d] + (c[d] + 0.1 + 0.8 * r()) * HRAD3;
      pos[4 * i + 3] = r();
      alive[i] = i < n ? aliveOf(i) : 1;
      if (i < n && alive[i] !== 0) {
        const cc = [Math.min(Math.max(c[0], 0), g.gw - 1), Math.min(Math.max(c[1], 0), g.gh - 1), Math.min(Math.max(c[2], 0), g.gz - 1)];
        expected[cellOf(g, cc)]++;
        aliveCount++;
      }
    }
    const params = new ArrayBuffer(SIMPARAMS3_SIZE);
    const view = new DataView(params);
    view.setFloat32(0, 1 / 120, true);
    view.setUint32(4, n, true);
    view.setUint32(28, g.gw, true); view.setUint32(32, g.gh, true); view.setUint32(36, g.gz, true);
    view.setFloat32(52, g.min[0], true); view.setFloat32(56, g.min[0] + g.gw * HRAD3, true);
    view.setFloat32(60, g.min[1], true); view.setFloat32(64, g.min[1] + g.gh * HRAD3, true);
    view.setFloat32(68, g.min[2], true); view.setFloat32(72, g.min[2] + g.gz * HRAD3, true);
    return { n, nc, len, pos, alive, expected, aliveCount, params };
  };

  const runKernel = async (pipe, c, gcountCells) => {
    const mk = (data, usage = STORAGE) => { const b = device.createBuffer({ size: Math.max(16, Math.ceil(data.byteLength / 4) * 4), usage }); device.queue.writeBuffer(b, 0, data); return b; };
    const P = mk(c.params, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const pos = mk(c.pos), alive = mk(c.alive);
    const gcount = device.createBuffer({ size: gcountCells * 4, usage: STORAGE });
    device.pushErrorScope('validation');
    const enc = device.createCommandEncoder();
    enc.clearBuffer(gcount);
    const pass = enc.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [P, pos, alive, gcount].map((buffer, binding) => ({ binding, resource: { buffer } })) }));
    // Même règle que Sim3D._pass : ceil(n / 64) workgroups.
    if (c.n > 0) pass.dispatchWorkgroups(Math.ceil(c.n / 64));
    pass.end();
    device.queue.submit([enc.finish()]);
    const err = await device.popErrorScope();
    if (err) throw new Error('validation: ' + err.message);
    const out = await readBuffer(gcount, gcountCells * 4);
    for (const b of [P, pos, alive, gcount]) b.destroy();
    return out;
  };
  const diff = (a, b, limit = 8) => { const out = []; let count = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { count++; if (out.length < limit) out.push({ cell: i, left: a[i], right: b[i] }); } return { count, first: out }; };
  const sum = a => { let s = 0; for (const v of a) s += v; return s; };

  const specs = [];
  let seed = 1000;
  const add = spec => specs.push({ grid: 'box1', pattern: 'random', alive: 'all', ...spec, seed: seed++ });
  const SIZES = [1, 31, 32, 33, 63, 64, 65, 127, 599, 600, 601, 12000, 12001, 99991, 100000];
  for (const n of SIZES) add({ n });
  for (const n of [600, 12001, 100000]) add({ n, grid: 'big' });
  for (const n of [600, 12000, 12001, 99991, 100000]) { add({ n, pattern: 'oneCell' }); add({ n, pattern: 'lastCell' }); }
  for (const k of [2, 3, 4, 5, 6, 8, 16, 31, 32, 33, 64, 65]) for (const n of [599, 12001, 100000]) add({ n, pattern: 'cycle', k });
  for (const k of [2, 5, 6, 9]) for (const n of [600, 12000, 99991]) add({ n, pattern: 'randomAmong', k });
  for (const k of [3, 7, 20, 100]) for (const n of [601, 12001, 100000]) add({ n, pattern: 'runs', k });
  for (const n of [600, 12001, 100000]) { add({ n, sorted: true }); add({ n, sorted: true, grid: 'big' }); add({ n, pattern: 'outOfBox' }); add({ n, grid: 'odd' }); add({ n, grid: 'odd', pattern: 'cycle', k: 7 }); }
  for (const alive of Object.keys(ALIVE).filter(a => a !== 'all')) for (const n of [599, 12001, 100000]) { add({ n, alive }); add({ n, alive, pattern: 'randomAmong', k: 6 }); add({ n, alive, pattern: 'oneCell' }); }
  for (const n of [1, 33, 599, 12001, 99991]) { add({ n, exactBuffers: true }); add({ n, exactBuffers: true, pattern: 'cycle', k: 5, alive: 'random70' }); }
  add({ n: 0 });

  const REPEATS = 3;
  const cases = [];
  let failures = 0;
  for (const spec of specs) {
    const c = buildCase(spec);
    const record = { ...spec, particles: c.n, aliveExpected: c.aliveCount, cells: c.nc, bufferLength: c.len, nonEmptyCells: c.expected.reduce((s, v) => s + (v ? 1 : 0), 0), maxCellCount: c.expected.reduce((m, v) => Math.max(m, v), 0) };
    try {
      const atomic = await runKernel(atomicPipe, c, c.nc);
      const atomicVsOracle = diff(atomic, c.expected);
      record.atomicSum = sum(atomic);
      record.atomicEqualsOracle = atomicVsOracle.count === 0;
      if (atomicVsOracle.count) record.atomicVsOracle = atomicVsOracle;
      record.subgroupRuns = [];
      for (let rep = 0; rep < REPEATS; rep++) {
        const sub = await runKernel(subgroupPipe, c, c.nc);
        const vsAtomic = diff(sub, atomic), vsOracle = diff(sub, c.expected);
        const run = { sum: sum(sub), equalsAtomic: vsAtomic.count === 0, equalsOracle: vsOracle.count === 0 };
        if (vsAtomic.count) run.vsAtomic = vsAtomic;
        if (vsOracle.count) run.vsOracle = vsOracle;
        record.subgroupRuns.push(run);
      }
      record.ok = record.atomicEqualsOracle && record.atomicSum === c.aliveCount
        && record.subgroupRuns.every(r => r.equalsAtomic && r.equalsOracle && r.sum === c.aliveCount);
    } catch (error) {
      record.ok = false; record.error = String(error?.message ?? error).slice(0, 600);
    }
    if (!record.ok) failures++;
    cases.push(record);
  }

  // Information, non bloquante : comportement quand gcount est plus court que
  // le nombre de cellules. Hors contrat produit (Sim3D alloue nc cellules) :
  // le noyau atomique subit le clamp d'indice de WebGPU, le noyau subgroup
  // écarte l'écriture. Mesuré pour documenter la garde arrayLength.
  let shortGcount;
  try {
    const c = buildCase({ grid: 'box1', pattern: 'random', alive: 'all', n: 12001, seed: 77 });
    const cells = Math.floor(c.nc / 2);
    const atomic = await runKernel(atomicPipe, c, cells);
    const sub = await runKernel(subgroupPipe, c, cells);
    let inRange = 0; for (let i = 0; i < cells; i++) inRange += c.expected[i];
    shortGcount = { gating: false, cellsAllocated: cells, cellsRequired: c.nc, expectedInRange: inRange, particles: c.aliveCount, atomicSum: sum(atomic), subgroupSum: sum(sub), identical: diff(atomic, sub).count === 0, atomicLastCell: atomic[cells - 1], subgroupLastCell: sub[cells - 1], oracleLastCell: c.expected[cells - 1] };
  } catch (error) { shortGcount = { gating: false, error: String(error?.message ?? error).slice(0, 400) }; }

  await device.queue.onSubmittedWorkDone();
  const result = {
    wgslSha256: { kGridCount: await hex(kGridCount), kGridCountSubgroup: await hex(kGridCountSubgroup) },
    probe, repeatsPerCase: REPEATS, caseCount: cases.length, failures, cases, shortGcount, gpuErrors, deviceLost: lost,
  };
  device.destroy();
  return result;
}

async function pageSimParity(config) {
  const { Sim3D } = await import('/src/sim3d.ts');
  const { kGridCount } = await import('/src/shaders/3d/kernels.ts');
  const { gpuDeviceDescriptor } = await import('/src/renderSafety.ts');
  const COPY = `
@group(0) @binding(0) var<storage, read>       src : array<u32>;
@group(0) @binding(1) var<storage, read_write> dst : array<u32>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  if (gid.x < arrayLength(&src) && gid.x < arrayLength(&dst)) { dst[gid.x] = src[gid.x]; }
}`;
  const equal = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
  const diff = (a, b, limit = 8) => { const out = []; let count = 0; for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) { count++; if (out.length < limit) out.push({ index: i, left: a[i] ?? null, right: b[i] ?? null }); } return { count, first: out }; };

  const runSim = async (count, subgroupScan) => {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter, { subgroups: true }));
    const gpuErrors = [];
    device.addEventListener('uncapturederror', e => gpuErrors.push(String(e.error?.message ?? e.error).slice(0, 400)));
    const STORAGE = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    const copyPipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code: COPY }), entryPoint: 'main' } });
    const refPipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code: kGridCount }), entryPoint: 'main' } });
    const read = async (buffer, words) => {
      // Les buffers de grille issus de regrid n'ont pas COPY_SRC : copie par
      // un noyau qui lit le buffer du produit en storage lecture seule.
      const mid = device.createBuffer({ size: words * 4, usage: STORAGE });
      const stage = device.createBuffer({ size: words * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(copyPipe);
      pass.setBindGroup(0, device.createBindGroup({ layout: copyPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer } }, { binding: 1, resource: { buffer: mid } }] }));
      pass.dispatchWorkgroups(Math.ceil(words / 256));
      pass.end();
      enc.copyBufferToBuffer(mid, 0, stage, 0, words * 4);
      device.queue.submit([enc.finish()]);
      await stage.mapAsync(GPUMapMode.READ);
      const out = new Uint32Array(stage.getMappedRange().slice(0));
      stage.unmap(); stage.destroy(); mid.destroy();
      return out;
    };
    // Sim3D.spawn tire son jitter de Math.random : même graine pour chaque
    // instance, sinon ON et OFF ne partent pas du même état.
    const nativeRandom = Math.random;
    let seedState = (config.seed ^ count) >>> 0;
    Math.random = () => { seedState = (seedState + 0x6d2b79f5) >>> 0; let t = seedState; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    try {
      const sim = await Sim3D.create(device, { subgroupScan, capacity: count });
      sim.maxN = Math.min(count, sim.CAP);
      if (sim.maxN > sim.spawnCapacity()) await sim.fitBoxForParticleCount(sim.maxN);
      sim.spawn(1);
      for (let s = 0; s < config.steps; s++) {
        sim.step(1 / 120, false, true);
        await device.queue.onSubmittedWorkDone();
      }
      // Reconstruit la grille du produit (gridCountFinal + scan) sur pvBuf.
      const density = await sim.measurePostProjectionDensity();
      await device.queue.onSubmittedWorkDone();
      const n = Math.min(sim.aliveN || sim.N || 0, sim.CAP);
      const nc = sim._nc;
      const gcountWords = sim._gcount.size / 4;
      const gcount = await read(sim._gcount, gcountWords);
      const gstart = await read(sim._gstart, sim._gstart.size / 4);
      const pv = await read(sim.pvBuf, n * 4);
      const alive = await read(sim.aliveBuf, n);
      // Référence atomique sur les mêmes buffers params / positions / alive.
      const ref = device.createBuffer({ size: gcountWords * 4, usage: STORAGE });
      device.pushErrorScope('validation');
      const enc = device.createCommandEncoder();
      enc.clearBuffer(ref);
      const pass = enc.beginComputePass();
      pass.setPipeline(refPipe);
      pass.setBindGroup(0, device.createBindGroup({ layout: refPipe.getBindGroupLayout(0), entries: [sim.paramsBuf, sim.pvBuf, sim.aliveBuf, ref].map((buffer, binding) => ({ binding, resource: { buffer } })) }));
      if (n > 0) pass.dispatchWorkgroups(Math.ceil(n / 64));
      pass.end();
      device.queue.submit([enc.finish()]);
      const refErr = await device.popErrorScope();
      const reference = await read(ref, gcountWords);
      let aliveCount = 0; for (let i = 0; i < n; i++) if (alive[i] !== 0) aliveCount++;
      let total = 0, prefixOk = true, nonEmpty = 0, maxCell = 0;
      for (let c = 0; c < nc; c++) {
        if (gstart[c] !== total) prefixOk = false;
        total += gcount[c]; if (gcount[c]) nonEmpty++; maxCell = Math.max(maxCell, gcount[c]);
      }
      if (gstart[nc] !== total) prefixOk = false;
      const vsRef = diff(gcount, reference);
      return {
        data: { gcount, gstart, pv },
        report: {
          subgroupScanRequested: subgroupScan, subgroupScanActive: sim.subgroupScanActive,
          countPipeline: sim.kGridCountSubgroup ? 'kGridCountSubgroup' : 'kGridCount',
          capacity: sim.CAP, N: sim.N, dispatchN: n, aliveCount, grid: [sim.gw, sim.gh, sim.gz], cells: nc, gcountWords,
          gcountCoversGrid: gcountWords >= nc, boxScale: sim.boxScale, steps: config.steps,
          countSum: total, nonEmptyCells: nonEmpty, maxCellCount: maxCell,
          countEqualsAtomicReference: vsRef.count === 0, ...(vsRef.count ? { vsAtomicReference: vsRef } : {}),
          sumEqualsAlive: total === aliveCount, startsArePrefixOfCounts: prefixOk,
          densityParticleSamples: density.particleSamples, densityMaximumRelativeError: density.maximumRelativeError,
          lastErr: sim.lastErr, referenceValidationError: refErr?.message ?? null, gpuErrors,
        },
      };
    } finally {
      Math.random = nativeRandom;
      device.destroy();
    }
  };

  const runs = [];
  for (const count of config.counts) {
    const entry = { particles: count };
    try {
      const on = await runSim(count, true);
      const offA = await runSim(count, false);
      const offB = await runSim(count, false);
      entry.on = on.report; entry.off = offA.report; entry.offRepeat = offB.report;
      // Sans compteur subgroup, deux exécutions identiques donnent-elles le
      // même état ? Sinon ON contre OFF n'est pas une comparaison décidable.
      const baselineDeterministic = equal(offA.data.pv, offB.data.pv) && equal(offA.data.gcount, offB.data.gcount) && equal(offA.data.gstart, offB.data.gstart);
      const pvDiff = diff(on.data.pv, offA.data.pv), countDiff = diff(on.data.gcount, offA.data.gcount), startDiff = diff(on.data.gstart, offA.data.gstart);
      entry.baselineDeterministic = baselineDeterministic;
      entry.onVsOff = { positionsIdentical: pvDiff.count === 0, countsIdentical: countDiff.count === 0, startsIdentical: startDiff.count === 0, positionWordsDiffering: pvDiff.count, countCellsDiffering: countDiff.count, ...(countDiff.count ? { countDiff } : {}) };
      const selfOk = r => r.countEqualsAtomicReference && r.sumEqualsAlive && r.startsArePrefixOfCounts && r.gcountCoversGrid && !r.lastErr && !r.referenceValidationError && r.gpuErrors.length === 0 && r.aliveCount === r.dispatchN;
      entry.ok = on.report.subgroupScanActive === true && on.report.countPipeline === 'kGridCountSubgroup'
        && offA.report.subgroupScanActive === false && offA.report.countPipeline === 'kGridCount'
        && selfOk(on.report) && selfOk(offA.report) && selfOk(offB.report)
        && (!baselineDeterministic || (pvDiff.count === 0 && countDiff.count === 0 && startDiff.count === 0));
    } catch (error) {
      entry.ok = false; entry.error = String(error?.stack ?? error).slice(0, 900);
    }
    runs.push(entry);
  }
  return { steps: config.steps, seed: config.seed, runs, failures: runs.filter(r => !r.ok).length };
}

// ---------------------------------------------------------------------------
// Pilote Node
// ---------------------------------------------------------------------------
const startedAt = new Date();
const stamp = startedAt.toISOString().replace(/[:.]/g, '-');
const report = {
  schema: 'water2d.subgroup-grid-parity.v1',
  startedAt: startedAt.toISOString(),
  command: 'node scripts/subgroup-grid-parity.mjs ' + argv.join(' '),
  git: (() => { try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT }).toString().trim(); } catch { return null; } })(),
  sourceSha256Before: {},
  attempts: [],
};
const SOURCES = ['src/morton3d.ts', 'src/shaders/3d/kernels.ts', 'src/shaders/3d/head.ts', 'src/sim3d.ts', 'src/renderSafety.ts', 'scripts/subgroup-grid-parity.mjs'];
const hashSources = () => Object.fromEntries(SOURCES.map(f => [f, sha256(readFileSync(join(ROOT, f)))]));
report.sourceSha256Before = hashSources();

let vite = null, browser = null, exitCode = 3;
try {
  const port = await freePort();
  vite = await createViteServer({
    root: ROOT, logLevel: 'error', clearScreen: false,
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false, watch: null },
    plugins: [{
      name: 'subgroup-grid-parity-page',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (!req.url?.startsWith(PAGE_PATH)) return next();
          res.setHeader('content-type', 'text/html; charset=utf-8');
          res.end('<!doctype html><meta charset="utf-8"><title>subgroup grid parity</title>');
        });
      },
    }],
  });
  await vite.listen();
  const url = `http://127.0.0.1:${port}${PAGE_PATH}`;

  const systemChromium = ['/usr/bin/chromium', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome'].find(p => existsSync(p));
  const base = ['--enable-unsafe-webgpu', '--no-sandbox', '--ignore-gpu-blocklist'];
  const x11 = [...base, '--ozone-platform=x11'];
  const vulkanFeatures = ['--enable-features=Vulkan', '--use-angle=vulkan'];
  const display = !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  const launches = [];
  if (systemChromium && display) {
    // Ce poste NVIDIA/Wayland : XWayland conserve l'accélération matérielle.
    launches.push({ name: 'system-headed-x11-vulkan', executablePath: systemChromium, headless: false, args: [...x11, ...vulkanFeatures] });
    launches.push({ name: 'system-headed-x11', executablePath: systemChromium, headless: false, args: x11 });
    launches.push({ name: 'system-headed-x11-vulkan-nodefaults', executablePath: systemChromium, headless: false, args: [...x11, ...vulkanFeatures], ignoreDefaultArgs: ['--enable-unsafe-swiftshader', '--disable-features=AcceptCHFrame,AvoidUnnecessaryBeforeUnloadCheckSync,DestroyProfileOnBrowserClose,DialMediaRouteProvider,GlobalMediaControls,HttpsUpgrades,LensOverlay,MediaRouter,PaintHolding,ThirdPartyStoragePartitioning,Translate,AutoDeElevate,RenderDocument,OptimizationHints'] });
    launches.push({ name: 'system-headed-default', executablePath: systemChromium, headless: false, args: base });
  }
  if (systemChromium) {
    launches.push({ name: 'system-headless-vulkan', executablePath: systemChromium, headless: true, args: [...base, ...vulkanFeatures] });
    launches.push({ name: 'system-headless-vulkan-native', executablePath: systemChromium, headless: true, args: [...base, ...vulkanFeatures, '--use-vulkan=native', '--disable-vulkan-surface'] });
    launches.push({ name: 'system-headless', executablePath: systemChromium, headless: true, args: base });
  }
  const PROBE_ONLY = argv.includes('--probe-only');

  let page = null, chosen = null;
  const SOFTWARE = /swiftshader|llvmpipe|lavapipe|software|basic render/i;
  for (const launch of launches) {
    const attempt = { name: launch.name, executablePath: launch.executablePath ?? '(playwright)', headless: launch.headless, args: launch.args };
    report.attempts.push(attempt);
    try {
      browser = await chromium.launch({ headless: launch.headless, executablePath: launch.executablePath, args: launch.args, ...(launch.ignoreDefaultArgs ? { ignoreDefaultArgs: launch.ignoreDefaultArgs } : {}) });
      attempt.browserVersion = browser.version();
      page = await browser.newPage();
      await page.goto(url, { waitUntil: 'load', timeout: 60000 });
      const probe = await page.evaluate(pageProbe);
      attempt.probe = probe;
      const software = probe.ok && (probe.isFallbackAdapter === true || SOFTWARE.test(`${probe.info.vendor} ${probe.info.architecture} ${probe.info.device} ${probe.info.description}`));
      attempt.software = software;
      if (PROBE_ONLY || software) {
        // Diagnostic du choix d'adaptateur par Chromium (texte de chrome://gpu).
        const gpuPage = await browser.newPage();
        try {
          await gpuPage.goto('chrome://gpu', { timeout: 20000 });
          await gpuPage.waitForTimeout(1500);
          const text = await gpuPage.evaluate(() => document.body.innerText + '\n' + [...document.querySelectorAll('*')].filter(e => e.shadowRoot).map(e => e.shadowRoot.textContent).join('\n'));
          attempt.chromeGpu = text.split('\n').map(l => l.trim()).filter(l => /vulkan|webgpu|dawn|adapter|GL_RENDERER|ANGLE|Display type|Ozone|disabled|swiftshader|nvidia|problem|blocklist/i.test(l)).slice(0, 60).map(l => l.slice(0, 260));
        } catch (error) { attempt.chromeGpuError = String(error?.message ?? error).slice(0, 200); }
        await gpuPage.close().catch(() => {});
      }
      if (!PROBE_ONLY && probe.ok && probe.hasSubgroups && !software) { chosen = attempt; break; }
    } catch (error) {
      attempt.error = String(error?.message ?? error).slice(0, 500);
    }
    await browser?.close().catch(() => {});
    browser = null; page = null;
  }

  if (PROBE_ONLY) {
    report.verdict = 'probe-only';
    exitCode = report.attempts.some(a => a.probe?.ok && a.probe.hasSubgroups && a.software === false) ? 0 : 2;
  } else if (!chosen) {
    report.verdict = 'not-testable';
    report.reason = 'Aucun lancement Chromium ne fournit un adaptateur WebGPU matériel exposant la fonctionnalité `subgroups`.';
    exitCode = 2;
  } else {
    report.launch = chosen.name;
    report.browserVersion = chosen.browserVersion;
    report.adapter = chosen.probe;
    const pageLogs = [];
    page.on('console', m => { if (/error|warn/i.test(m.type())) pageLogs.push(`[${m.type()}] ${m.text().slice(0, 400)}`); });
    page.on('pageerror', e => pageLogs.push('[pageerror] ' + String(e).slice(0, 400)));
    report.kernel = await page.evaluate(pageKernelParity);
    if (!SKIP_SIM) report.sim = await page.evaluate(pageSimParity, { counts: [600, 12000, 100000], steps: 8, seed: 0x5eed3d });
    report.pageLogs = pageLogs;
    await browser.close().catch(() => {});
    browser = null;
    // Complément logiciel, distinct de la preuve matérielle : SwiftShader
    // expose une autre taille de subgroup. Un écart y reste un vrai rouge.
    if (systemChromium && !argv.includes('--no-software')) {
      const sw = { launch: 'system-headless', args: base };
      report.softwareKernel = sw;
      try {
        browser = await chromium.launch({ headless: true, executablePath: systemChromium, args: base });
        const swPage = await browser.newPage();
        await swPage.goto(url, { waitUntil: 'load', timeout: 60000 });
        sw.adapter = await swPage.evaluate(pageProbe);
        if (sw.adapter.ok && sw.adapter.hasSubgroups) sw.kernel = await swPage.evaluate(pageKernelParity);
        else sw.skipped = 'adaptateur sans subgroups';
      } catch (error) { sw.error = String(error?.message ?? error).slice(0, 600); }
    }
    const clean = k => k.failures === 0 && k.gpuErrors.length === 0 && !k.deviceLost;
    const kernelClean = clean(report.kernel) && (!report.softwareKernel?.kernel || clean(report.softwareKernel.kernel)) && !report.softwareKernel?.error;
    const simClean = SKIP_SIM || report.sim.failures === 0;
    report.verdict = kernelClean && simClean ? 'identical' : 'differs';
    exitCode = report.verdict === 'identical' ? 0 : 1;
  }
} catch (error) {
  report.verdict = 'harness-error';
  report.error = String(error?.stack ?? error).slice(0, 2000);
  exitCode = 3;
} finally {
  await browser?.close().catch(() => {});
  await vite?.close().catch(() => {});
}

report.sourceSha256After = hashSources();
report.sourcesStableDuringRun = JSON.stringify(report.sourceSha256Before) === JSON.stringify(report.sourceSha256After);
report.finishedAt = new Date().toISOString();
report.exitCode = exitCode;
mkdirSync(OUT_DIR, { recursive: true });
const outPath = join(OUT_DIR, `result-${stamp}.json`);
writeFileSync(outPath, JSON.stringify(report, null, 1) + '\n');

console.log(`verdict: ${report.verdict} (exit ${exitCode})`);
if (report.adapter) console.log('adapter:', JSON.stringify(report.adapter.info), 'launch:', report.launch, report.browserVersion);
for (const a of report.attempts) console.log(`attempt ${a.name}: ${a.error ?? JSON.stringify({ ok: a.probe?.ok, subgroups: a.probe?.hasSubgroups, software: a.software, info: a.probe?.info })}`);
if (report.softwareKernel) console.log('software complement:', JSON.stringify({ info: report.softwareKernel.adapter?.info, cases: report.softwareKernel.kernel?.caseCount, failures: report.softwareKernel.kernel?.failures, sizes: report.softwareKernel.kernel?.probe.observedSubgroupSizes, error: report.softwareKernel.error, skipped: report.softwareKernel.skipped }));
if (report.kernel) {
  console.log(`kernel cases: ${report.kernel.caseCount}, failures: ${report.kernel.failures}, probe: ${JSON.stringify({ sizes: report.kernel.probe.observedSubgroupSizes, maxLane: report.kernel.probe.maxLaneId })}, gpuErrors: ${report.kernel.gpuErrors.length}`);
  for (const c of report.kernel.cases.filter(c => !c.ok).slice(0, 12)) console.log('  RED', JSON.stringify(c).slice(0, 700));
  console.log('short gcount (informational):', JSON.stringify(report.kernel.shortGcount));
}
if (report.sim) for (const r of report.sim.runs) console.log(`sim ${r.particles}: ${r.ok ? 'ok' : 'RED'} ${JSON.stringify({ err: r.error, det: r.baselineDeterministic, onVsOff: r.onVsOff, on: r.on && { active: r.on.subgroupScanActive, n: r.on.dispatchN, cells: r.on.cells, ref: r.on.countEqualsAtomicReference, sum: r.on.sumEqualsAlive, prefix: r.on.startsArePrefixOfCounts, max: r.on.maxCellCount, lastErr: r.on.lastErr, gpuErrors: r.on.gpuErrors } }).slice(0, 900)}`);
if (report.error) console.log(report.error);
if (report.pageLogs?.length) console.log('page logs:', report.pageLogs.slice(0, 10).join('\n'));
console.log('sources stable during run:', report.sourcesStableDuringRun);
console.log('result:', outPath);
process.exit(exitCode);
