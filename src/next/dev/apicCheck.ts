import { ApicSim3d, PARTICLE_STRIDE_BYTES, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import { DEFAULT_TIER } from '../liquid/apic/layout';
import { productBaseScene } from '../liquid/productTank';

/** V2-10 liquid suite on the product tank: `?counts=65536,131072&rest=10`. Results in window.__apicCheck. */
const log = (line: string) => { const element = document.getElementById('log'); if (element) element.textContent += line + '\n'; };

async function advance(device: GPUDevice, sim: ApicSim3d, quanta: number) {
  for (let done = 0; done < quanta;) {
    const batch = Math.min(10, quanta - done), encoder = device.createCommandEncoder();
    sim.encodeQuanta(encoder, batch); device.queue.submit([encoder.finish()]); done += batch;
    if (done % 60 === 0 || done === quanta) await device.queue.onSubmittedWorkDone();
  }
}
function stats(sim: ApicSim3d, particles: ArrayBuffer) {
  const f = new Float32Array(particles), n = sim.count, dx = sim.layout.dxMetres, ys: number[] = [];
  let momentum = [0, 0, 0], maxSpeed = 0, nonFinite = 0;
  const speeds = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * PARTICLE_STRIDE_BYTES / 4;
    const v = [f[o + 4] * dx, f[o + 5] * dx, f[o + 6] * dx];
    momentum = momentum.map((m, a) => m + v[a]);
    speeds[i] = Math.hypot(...v); maxSpeed = Math.max(maxSpeed, speeds[i]);
    ys.push(sim.layout.originMetres[1] + f[o + 1] * dx);
    if (![f[o], f[o + 1], f[o + 2], ...v].every(Number.isFinite)) nonFinite++;
  }
  ys.sort((a, b) => a - b); const sorted = Float32Array.from(speeds).sort();
  return { level: ys[Math.floor(ys.length * 0.995)], meanMomentum: momentum.map(m => m / n), p99Speed: sorted[Math.floor(n * 0.99)], maxSpeed, nonFinite };
}
async function measure(device: GPUDevice, count: number, restSeconds: number) {
  const created = await ApicSim3d.create(device, productBaseScene(), { ...DEFAULT_TIER, targetParticles: count });
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value, out: Record<string, unknown> = { requested: count, particles: sim.count, dxMm: sim.layout.dxMetres * 1000, dims: sim.layout.dims };
  try {
    await advance(device, sim, 30);
    const start = performance.now(); await advance(device, sim, 120); out.msPerQuantum = (performance.now() - start) / 120;
    // rest: level after settling at 2 s, drift to the end, residual speed
    await advance(device, sim, Math.round(2 / QUANTUM_SECONDS) - 150);
    const settled = stats(sim, (await sim.snapshot()).particles);
    await advance(device, sim, Math.round((restSeconds - 2) / QUANTUM_SECONDS));
    const rest = stats(sim, (await sim.snapshot()).particles);
    out.rest = { levelM: rest.level, driftRelative: Math.abs(rest.level - settled.level) / 0.18, p99SpeedMs: rest.p99Speed, maxSpeedMs: rest.maxSpeed, nonFinite: rest.nonFinite };
    // impulse response: a 1 m/s kick in +x must create motion, then decay without blow-up
    sim.impulse([0, 0.12, 0], 0.08, [1, 0, 0]);
    await advance(device, sim, 1);
    const kicked = stats(sim, (await sim.snapshot()).particles);
    await advance(device, sim, 240);
    const after = stats(sim, (await sim.snapshot()).particles);
    out.impulse = { maxSpeedAfterKickMs: kicked.maxSpeed, p99SpeedAfter2sMs: after.p99Speed, nonFinite: after.nonFinite };
    // weightlessness: momentum stays bounded by wall contacts only (no gravity input)
    sim.setGravity([0, 0, 0]);
    await advance(device, sim, 120);
    const weightless = stats(sim, (await sim.snapshot()).particles);
    out.weightless = { meanMomentumMs: weightless.meanMomentum, nonFinite: weightless.nonFinite };
  } finally { sim.dispose(); }
  return out;
}
/** Submerged volume fraction of a sphere of radius r whose bottom is h below the surface (0 <= h <= 2r). */
function capFraction(h: number, r: number): number {
  const d = Math.min(Math.max(h, 0), 2 * r);
  return (Math.PI * d * d * (3 * r - d) / 3) / (4 / 3 * Math.PI * r ** 3);
}
async function buoyancy(device: GPUDevice, density: number, count: number) {
  const phi = Number(new URLSearchParams(location.search).get('phi') ?? 0.55);
  const created = await ApicSim3d.create(device, productBaseScene(), { ...DEFAULT_TIER, targetParticles: count, phiRadiusCells: phi });
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value, r = 0.03;
  try {
    const neutral = Math.abs(density - 998.2) < 60;
    const startY = neutral ? 0.09 : 0.26;
    const added = sim.addBody({ centerMetres: [0, startY, 0], radiusMetres: r, densityKgPerM3: density, colourLinear: [0.6, 0.4, 0.2] });
    if (!added.ok) throw new Error(added.detail);
    await advance(device, sim, Math.round(6 / QUANTUM_SECONDS));
    const [body] = await sim.readBodies();
    const water = stats(sim, (await sim.snapshot()).particles);
    const settle = []; // speed check: is it still moving?
    await advance(device, sim, 60);
    const [later] = await sim.readBodies();
    settle.push(Math.hypot(...later.velocityMPerSecond));
    // continuum surface: the top particle sits about a quarter cell below it with 2×2×2 stratified samples
    const surface = water.level + 0.25 * sim.layout.dxMetres;
    const bottomDepth = surface - (body.centerMetres[1] - r);
    const fraction = capFraction(bottomDepth, r), expected = Math.min(1, density / 998.2);
    return { density, startYM: startY, driftFromStartM: body.centerMetres[1] - startY, centreYM: body.centerMetres[1], levelM: water.level, immersedFraction: fraction, expectedFraction: expected,
      relativeError: density < 998.2 ? Math.abs(fraction - expected) / expected : null, onFloor: body.centerMetres[1] - r < 0.002,
      speedMs: settle[0], nonFinite: water.nonFinite };
  } finally { sim.dispose(); }
}
async function determinism(device: GPUDevice) {
  const run = async () => {
    const created = await ApicSim3d.create(device, productBaseScene(), { ...DEFAULT_TIER, targetParticles: 16384 });
    if (!created.ok) throw new Error(created.detail);
    const sim = created.value;
    try { sim.impulse([0.1, 0.1, 0], 0.1, [0.8, 0.5, 0]); await advance(device, sim, 600); return new Uint8Array((await sim.snapshot()).particles); }
    finally { sim.dispose(); }
  };
  const [a, b] = [await run(), await run()];
  let differing = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) differing++;
  return { bytes: a.length, differingBytes: differing, identical: differing === 0 };
}
async function main() {
  const params = new URLSearchParams(location.search);
  const counts = (params.get('counts') ?? '65536,131072').split(',').map(Number), restSeconds = Number(params.get('rest') ?? 10);
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('WebGPU adapter unavailable');
  const device = await adapter.requestDevice();
  const errors: string[] = []; device.addEventListener('uncapturederror', event => errors.push((event as GPUUncapturedErrorEvent).error.message));
  const results = [];
  for (const count of counts) { const result = await measure(device, count, restSeconds); results.push(result); log(JSON.stringify(result)); }
  const deterministic = await determinism(device); log(JSON.stringify({ deterministic }));
  const floating = [];
  for (const density of (params.get('densities') ?? '300,600,900,2700').split(',').map(Number)) {
    const result = await buoyancy(device, density, Number(params.get('bodyCount') ?? 65536)); floating.push(result); log(JSON.stringify(result));
  }
  return { status: errors.length ? 'fail' : 'done', adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture }, results, deterministic, floating, errors };
}
declare global { interface Window { __apicCheck?: unknown } }
main().then(result => { window.__apicCheck = result; }, error => { window.__apicCheck = { status: 'fail', error: String(error instanceof Error ? error.stack ?? error.message : error) }; });
