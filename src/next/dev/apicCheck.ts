import { ApicSim3d, BODY_SURFACE_SAMPLES, PARTICLE_STRIDE_BYTES, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import { DEFAULT_TIER, type ApicTier } from '../liquid/apic/layout';
import { productBaseScene } from '../liquid/productTank';
import { remotePhiSurface, submergedSphereVolume, voxelVolumeDiagnostic } from '../liquid/apic/bodyGeometry';

/** V2-10 liquid suite on the product tank: `?counts=65536,131072&rest=10`. Results in window.__apicCheck. */
const log = (line: string) => { const element = document.getElementById('log'); if (element) element.textContent += line + '\n'; };
function measurementTier(count: number): ApicTier {
  const model = new URLSearchParams(location.search).get('forceModel') ?? DEFAULT_TIER.bodyForceModel ?? 'faces';
  if (model !== 'faces' && model !== 'surface') throw new Error('Invalid forceModel');
  return { ...DEFAULT_TIER, targetParticles: count, bodyForceModel: model };
}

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
  const created = await ApicSim3d.create(device, productBaseScene(), measurementTier(count));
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
  return submergedSphereVolume(r, h) / (4 / 3 * Math.PI * r ** 3);
}
/** Equal-weight remote columns avoid the meniscus and body wake bias of one global percentile. */
function remoteSurface(sim: ApicSim3d, particles: ArrayBuffer, radius: number): number {
  const data = new Float32Array(particles), { dxMetres: dx, originMetres: origin } = sim.layout;
  const columns = new Map<string, number[]>();
  for (let i = 0; i < sim.count; i++) {
    const offset = i * PARTICLE_STRIDE_BYTES / 4, x = Math.floor(data[offset]), z = Math.floor(data[offset + 2]);
    if (Math.hypot(origin[0] + (x + 0.5) * dx, origin[2] + (z + 0.5) * dx) <= 3 * radius) continue;
    const key = `${x},${z}`, column = columns.get(key) ?? [];
    column.push(origin[1] + data[offset + 1] * dx); columns.set(key, column);
  }
  if (!columns.size) throw new Error('No remote columns for the surface measurement');
  let sum = 0;
  for (const column of columns.values()) { column.sort((a, b) => a - b); sum += column[Math.floor(0.995 * column.length)] + 0.25 * dx; }
  return sum / columns.size;
}
/** Independent pressure-head intercept, to distinguish a traction error from a surface-measurement offset. */
function pressureHeadProfile(sim: ApicSim3d, buffer: ArrayBuffer, surface: number, radius: number, gravity: number) {
  const pressure = new Float32Array(buffer), { dims, originMetres: origin, dxMetres: dx } = sim.layout;
  const regions = { near: { sum: 0, min: Infinity, max: -Infinity, count: 0 }, remote: { sum: 0, min: Infinity, max: -Infinity, count: 0 } };
  for (let i = 0; i < pressure.length; i++) {
    if (!(pressure[i] > 0)) continue; // air, body and wall cells have zero solver pressure
    const x = origin[0] + (i % dims[0] + 0.5) * dx;
    const y = origin[1] + (Math.floor(i / dims[0]) % dims[1] + 0.5) * dx;
    const z = origin[2] + (Math.floor(i / (dims[0] * dims[1])) + 0.5) * dx;
    if (y > surface - 2 * dx) continue;
    const region = Math.hypot(x, z) > 3 * radius ? regions.remote : regions.near;
    const head = y + pressure[i] * dx * dx / gravity;
    region.sum += head; region.min = Math.min(region.min, head); region.max = Math.max(region.max, head); region.count++;
  }
  return Object.fromEntries(Object.entries(regions).map(([name, values]) => [name, { meanM: values.sum / values.count, minM: values.min, maxM: values.max, cells: values.count }]));
}
async function buoyancy(device: GPUDevice, density: number, count: number, r = 0.03) {
  const phi = Number(new URLSearchParams(location.search).get('phi') ?? 0.55);
  const scene = productBaseScene(), rho = scene.fluidMaterials[0].densityKgPerM3;
  const created = await ApicSim3d.create(device, scene, { ...measurementTier(count), phiRadiusCells: phi });
  if (!created.ok) throw new Error(created.detail);
  const sim = created.value;
  try {
    const neutral = density === rho;
    const startY = Math.abs(density - rho) < 60 ? 0.09 : 0.26; // Preserve submerged starts for the old 998 diagnostic too.
    const added = sim.addBody({ centerMetres: [0, startY, 0], radiusMetres: r, densityKgPerM3: density, colourLinear: [0.6, 0.4, 0.2] });
    if (!added.ok) throw new Error(added.detail);
    await advance(device, sim, Math.round(6 / QUANTUM_SECONDS));
    const [body] = await sim.readBodies();
    const snapshot = await sim.snapshot(), water = stats(sim, snapshot.particles);
    const phiSurface = remotePhiSurface(await sim.readCellPhi(), sim.layout, r), sampleTick = sim.completedTicks;
    const settle = []; // speed check: is it still moving?
    await advance(device, sim, 60);
    const [later] = await sim.readBodies();
    settle.push(Math.hypot(...later.velocityMPerSecond));
    // continuum surface: the top particle sits about a quarter cell below it with 2×2×2 stratified samples
    const legacySurface = water.level + 0.25 * sim.layout.dxMetres;
    const centileSurface = remoteSurface(sim, snapshot.particles, r), surface = phiSurface.meanM;
    const bottomDepth = surface - (body.centerMetres[1] - r);
    const fraction = capFraction(bottomDepth, r), expected = Math.min(1, density / rho);
    const centileFraction = capFraction(centileSurface - (body.centerMetres[1] - r), r);
    return { density, liquidDensityKgPerM3: rho, neutral, radiusM: r, tick: sampleTick, simSeconds: sampleTick * QUANTUM_SECONDS,
      startYM: startY, driftFromStartM: body.centerMetres[1] - startY, neutralDriftM: neutral ? Math.abs(body.centerMetres[1] - startY) : null,
      centreYM: body.centerMetres[1], levelM: surface, legacyLevelM: legacySurface, legacyParticleLevelM: water.level,
      immersedFraction: fraction, legacyImmersedFraction: capFraction(legacySurface - (body.centerMetres[1] - r), r), expectedFraction: expected,
      relativeError: density < rho ? Math.abs(fraction - expected) / expected : null, onFloor: body.centerMetres[1] - r < 0.002,
      phiSurface, centileLevelM: centileSurface, centileImmersedFraction: centileFraction,
      centileRelativeError: density < rho ? Math.abs(centileFraction - expected) / expected : null,
      speedMs: settle[0], nonFinite: water.nonFinite };
  } finally { sim.dispose(); }
}
async function forceProbe(device: GPUDevice, count: number, radius: number) {
  const rows = [], scene = productBaseScene(), rho = scene.fluidMaterials[0].densityKgPerM3, gravity = Math.hypot(...scene.gravityMPerSecond2);
  for (const immersion of [0, 0.25, 0.5, 0.75, 1]) {
    const created = await ApicSim3d.create(device, scene, measurementTier(count));
    if (!created.ok) throw new Error(created.detail);
    const sim = created.value;
    try {
      await advance(device, sim, 240);
      const initialSurface = remotePhiSurface(await sim.readCellPhi(), sim.layout, radius).meanM;
      const center = [0, initialSurface + radius - 2 * radius * immersion, 0] as const;
      const added = sim.addBody({ centerMetres: center, radiusMetres: radius, densityKgPerM3: 600, colourLinear: [0.6, 0.4, 0.2] });
      if (!added.ok) throw new Error(added.detail);
      const held = await sim.updateBody(added.value, { grabMetres: center });
      if (!held.ok) throw new Error(held.detail);
      await advance(device, sim, 240);
      const force = [0, 0, 0];
      for (let sample = 0; sample < 10; sample++) {
        await advance(device, sim, 3);
        const pressure = (await sim.readBodyPressureForces())[added.value];
        for (let a = 0; a < 3; a++) force[a] += pressure[a] / 10;
      }
      const snapshot = await sim.snapshot(), centileSurface = remoteSurface(sim, snapshot.particles, radius);
      const phiSurface = remotePhiSurface(await sim.readCellPhi(), sim.layout, radius), surface = phiSurface.meanM;
      const depth = surface - (center[1] - radius), expectedN = rho * gravity * submergedSphereVolume(radius, depth);
      const centileExpectedN = rho * gravity * submergedSphereVolume(radius, centileSurface - (center[1] - radius));
      const [body] = await sim.readBodies();
      rows.push({ radiusM: radius, immersion, actualDepthM: depth, surfaceM: surface, pressureForceN: force, expectedN,
        relativeError: expectedN > 0 ? Math.abs(force[1] / expectedN - 1) : null,
        heldDisplacementM: Math.hypot(...body.centerMetres.map((v, a) => v - center[a])), nonFinite: stats(sim, snapshot.particles).nonFinite,
        initialSurfaceM: initialSurface, phiSurface, centileSurfaceM: centileSurface, centileExpectedN,
        centileRelativeError: centileExpectedN > 0 ? Math.abs(force[1] / centileExpectedN - 1) : null,
        pressureHead: pressureHeadProfile(sim, snapshot.pressure, surface, radius, gravity) });
    } finally { sim.dispose(); }
  }
  return rows;
}
async function bodyCost(device: GPUDevice, count: number) {
  type Model = 'faces' | 'surface';
  const models = ['faces', 'surface'] as const, sims = new Map<Model, ApicSim3d>();
  const runs: { model: Model; pair: number; startedMs: number; msPerQuantum: number }[] = [];
  try {
    for (const model of models) {
      const created = await ApicSim3d.create(device, productBaseScene(), { ...measurementTier(count), bodyForceModel: model });
      if (!created.ok) throw new Error(created.detail);
      const sim = created.value; sims.set(model, sim);
      for (let i = 0; i < 8; i++) {
        const center = [-0.18 + (i % 4) * 0.12, 0.09, i < 4 ? -0.1 : 0.1] as const;
        const added = sim.addBody({ centerMetres: center, radiusMetres: 0.03, densityKgPerM3: 600, colourLinear: [0.6, 0.4, 0.2] });
        if (!added.ok) throw new Error(added.detail);
        const held = await sim.updateBody(added.value, { grabMetres: center });
        if (!held.ok) throw new Error(held.detail);
      }
    }
    // Both kernels remain resident. Interleaved warm-up and AB/BA pairs control load drift without selecting favourable runs.
    for (let warm = 0; warm < 12; warm++) for (const model of models) await advance(device, sims.get(model)!, 10);
    const [a, b] = await Promise.all(models.map(model => sims.get(model)!.snapshot()));
    const warmStateIdentical = (['particles', 'pressure', 'bodies'] as const).every(key => {
      const left = new Uint8Array(a[key]), right = new Uint8Array(b[key]);
      return left.length === right.length && left.every((value, index) => value === right[index]);
    });
    if (!warmStateIdentical) throw new Error('Held-body cost controls do not have identical warm states');
    for (let pair = 0; pair < 24; pair++) for (const model of pair % 2 === 0 ? models : ['surface', 'faces'] as const) {
      const start = performance.now(); await advance(device, sims.get(model)!, 30);
      runs.push({ model, pair, startedMs: start, msPerQuantum: (performance.now() - start) / 30 });
    }
    const median = (values: number[]) => { const v = [...values].sort((x, y) => x - y); return (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2; };
    const duration = (model: Model) => median(runs.filter(run => run.model === model).map(run => run.msPerQuantum));
    const pairedAddedMs = Array.from({ length: 24 }, (_, pair) => runs.find(run => run.pair === pair && run.model === 'surface')!.msPerQuantum - runs.find(run => run.pair === pair && run.model === 'faces')!.msPerQuantum);
    return { bodies: 8, radiusM: 0.03, samples: BODY_SURFACE_SAMPLES, warmStateIdentical,
      sampling: '24 alternating AB/BA pairs; 30 quanta per leg; 120 warm quanta per resident model',
      facesMs: duration('faces'), surfaceMs: duration('surface'), addedMs: duration('surface') - duration('faces'),
      pairedMedianAddedMs: median(pairedAddedMs), pairedAddedMs, runs };
  } finally { for (const sim of sims.values()) sim.dispose(); }
}
async function determinism(device: GPUDevice, withBodies = false) {
  const run = async () => {
    const created = await ApicSim3d.create(device, productBaseScene(), measurementTier(16384));
    if (!created.ok) throw new Error(created.detail);
    const sim = created.value;
    try {
      if (withBodies) for (const [x, density] of [[-0.08, 300], [0.08, 2700]]) {
        const added = sim.addBody({ centerMetres: [x, 0.12, 0], radiusMetres: 0.03, densityKgPerM3: density, colourLinear: [0.6, 0.4, 0.2] });
        if (!added.ok) throw new Error(added.detail);
      }
      sim.impulse([0.1, 0.1, 0], 0.1, [0.8, 0.5, 0]); await advance(device, sim, 600);
      const state = await sim.snapshot();
      const buffers = withBodies ? [state.particles, state.pressure, state.bodies] : [state.particles];
      const joined = new Uint8Array(buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0));
      let offset = 0; for (const buffer of buffers) { joined.set(new Uint8Array(buffer), offset); offset += buffer.byteLength; }
      return joined;
    }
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
  const radii = (params.get('radii') ?? '0.03').split(',').map(Number);
  if (radii.some(radius => !Number.isFinite(radius) || radius <= 0)) throw new Error('Invalid radius');
  const rho = productBaseScene().fluidMaterials[0].densityKgPerM3;
  const densities = (params.get('densities') ?? '300,600,900,neutral,2700').split(',').map(value => value === 'neutral' ? rho : Number(value));
  if (densities.some(density => !Number.isFinite(density) || density <= 0)) throw new Error('Invalid density');
  const protocol = { decisionDate: '2026-10-17', surfaceReference: 'phi-zero-linear', neutralDensityKgPerM3: rho };
  const forceModel = measurementTier(counts[0]).bodyForceModel, surfaceSamples = BODY_SURFACE_SAMPLES;
  if (params.get('scenario') === 'body-cost') {
    const cost = await bodyCost(device, counts[0]);
    return { status: errors.length ? 'fail' : 'done', protocol, cost, errors };
  }
  if (params.get('scenario') === 'force-probe') {
    const probes = [];
    for (const radius of radii) probes.push(...await forceProbe(device, counts[0], radius));
    return { status: errors.length ? 'fail' : 'done', adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
      protocol, forceModel, surfaceSamples, forceProbe: probes, geometry: voxelVolumeDiagnostic(), errors };
  }
  const results = [];
  if (params.get('scenario') !== 'buoyancy') for (const count of counts) { const result = await measure(device, count, restSeconds); results.push(result); log(JSON.stringify(result)); }
  const deterministic = params.get('scenario') === 'buoyancy' ? null : await determinism(device); log(JSON.stringify({ deterministic }));
  const deterministicWithBodies = params.get('scenario') === 'buoyancy' ? null : await determinism(device, true);
  const floating = [];
  for (const radius of radii) for (const density of densities) {
    const result = await buoyancy(device, density, Number(params.get('bodyCount') ?? 65536), radius); floating.push(result); log(JSON.stringify(result));
  }
  return { status: errors.length ? 'fail' : 'done', adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
    protocol, forceModel, surfaceSamples, results, deterministic, deterministicWithBodies, floating, geometry: voxelVolumeDiagnostic(), errors };
}
declare global { interface Window { __apicCheck?: unknown } }
main().then(result => { window.__apicCheck = result; }, error => { window.__apicCheck = { status: 'fail', error: String(error instanceof Error ? error.stack ?? error.message : error) }; });
