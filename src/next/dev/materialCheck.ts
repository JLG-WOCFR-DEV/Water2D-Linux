import { ApicSim3d } from '../liquid/apic/ApicSim3d';
import { ticksFor } from './timeCheck';
import type { ApicTier } from '../liquid/apic/layout';
import { MATERIALS, particleLitres } from '../liquid/apic/materials';
import { honeyScene, vinaigretteScene, eurekaScene, densityTowerScene } from '../content/scenes/matterScenes';
import type { SceneDoc4 } from '../scene-v2/types';
import { productBaseScene } from '../liquid/productTank';
import { medianOilInterface } from './materialMetrics';

async function make(device: GPUDevice, scene: SceneDoc4, tier: ApicTier) {
  const result = await ApicSim3d.create(device, scene, tier);
  if (!result.ok) throw new Error(result.detail);
  return result.value;
}
async function advance(device: GPUDevice, sim: ApicSim3d, ticks: number, batch = 10) {
  for (let i = 0; i < ticks; i += batch) {
    const encoder = device.createCommandEncoder();
    sim.encodeQuanta(encoder, Math.min(batch, ticks - i));
    device.queue.submit([encoder.finish()]);
    if (i % 60 === 0) await device.queue.onSubmittedWorkDone();
  }
  await device.queue.onSubmittedWorkDone();
}
function same(a: ArrayBuffer, b: ArrayBuffer) {
  const aa = new Uint8Array(a),
    bb = new Uint8Array(b);
  return aa.length === bb.length && aa.every((v, i) => v === bb[i]);
}
function sameState(
  a: Awaited<ReturnType<ApicSim3d['snapshot']>>,
  b: Awaited<ReturnType<ApicSim3d['snapshot']>>,
) {
  return (
    same(a.particles, b.particles) &&
    same(a.pressure, b.pressure) &&
    same(a.bodies, b.bodies) &&
    same(a.materials.codes, b.materials.codes) &&
    same(a.materials.overflow, b.materials.overflow) &&
    JSON.stringify(a) === JSON.stringify(b)
  ); // ArrayBuffers above, all CPU epochs/flags/commands here
}
function totals(
  sim: ApicSim3d,
  state: Awaited<ReturnType<ApicSim3d['snapshot']>>,
  medianInterfaceM?: number,
) {
  const codes = new Uint32Array(state.materials.codes),
    data = new Float32Array(state.particles),
    counts = [0, 0, 0, 0];
  let oilAbove = 0,
    oil = 0,
    nonFinite = 0,
    speed2 = 0,
    salt = 0,
    saltAbove = 0,
    oilBelow = 0;
  // Median interface height = the planar separator that leaves the aqueous carried volume below it.
  const aqueous = Array.from(codes.slice(0, sim.count)).filter((c) => c === 1 || c === 2).length;
  const area =
    (sim.layout.tank.max[0] - sim.layout.tank.min[0]) * (sim.layout.tank.max[2] - sim.layout.tank.min[2]);
  const volumeInterfaceM = sim.layout.tank.min[1] + (aqueous * sim.layout.dxMetres ** 3) / 8 / area;
  const interfaceM = medianInterfaceM ?? volumeInterfaceM;
  for (let i = 0; i < sim.count; i++) {
    const c = codes[i];
    if (!c) continue;
    counts[c - 1]++;
    if (c <= 2) salt += data[i * 20 + 19];
    const height = sim.layout.originMetres[1] + data[i * 20 + 1] * sim.layout.dxMetres;
    if (c <= 2 && height > 0.03 + sim.layout.dxMetres) saltAbove += data[i * 20 + 19];
    for (let a = 0; a < 20; a++) if (!Number.isFinite(data[i * 20 + a])) nonFinite++;
    speed2 += data[i * 20 + 4] ** 2 + data[i * 20 + 5] ** 2 + data[i * 20 + 6] ** 2;
    if (c === 4) {
      oil++;
      if (height > interfaceM) oilAbove++;
      if (height < 0.12 - sim.layout.dxMetres) oilBelow++;
    }
  }
  const overflow = sim.overflowedLitres();
  for (const buffer of [state.pressure, state.bodies])
    for (const v of new Float32Array(buffer)) if (!Number.isFinite(v)) nonFinite++;
  const equivalentCounts = [aqueous - salt, salt, counts[2], counts[3]];
  const gpuActiveParticles = new Uint32Array(state.materials.overflow)[4];
  return {
    counts,
    equivalentCounts,
    massKg: equivalentCounts.map(
      (n, i) => ((n * particleLitres(sim.layout.dxMetres)) / 1000) * MATERIALS[i].density,
    ),
    gpuActiveParticles,
    counterMatches: gpuActiveParticles === counts.reduce((a, b) => a + b, 0),
    nonFinite,
    interfaceM,
    volumeInterfaceM,
    oilAboveFraction: oil ? oilAbove / oil : null,
    saltAboveLayerFraction: salt ? saltAbove / salt : 0,
    oilBelowLayerFraction: oil ? oilBelow / oil : 0,
    overflowedLitres: overflow,
    rmsSpeed:
      Math.sqrt(
        speed2 /
          Math.max(
            1,
            counts.reduce((a, b) => a + b, 0),
          ),
      ) * sim.layout.dxMetres,
  };
}
async function oilInterface(sim: ApicSim3d) {
  const cells = await sim.readMaterialCells();
  return medianOilInterface(cells.fractions, cells.densityViscosityMass, sim.layout);
}
function slice(sim: ApicSim3d, state: Awaited<ReturnType<ApicSim3d['snapshot']>>, title: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 400;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f4f3ef';
  ctx.fillRect(0, 0, 600, 400);
  const p = new Float32Array(state.particles),
    codes = new Uint32Array(state.materials.codes),
    b = sim.layout.tank;
  for (let i = 0; i < sim.count; i++) {
    if (!codes[i]) continue;
    const pos = [0, 1, 2].map((a) => sim.layout.originMetres[a] + p[i * 20 + a] * sim.layout.dxMetres);
    if (Math.abs(pos[2]) > sim.layout.dxMetres) continue;
    ctx.fillStyle = ['#519bc0', '#225588', '#ad741d', '#dfbc37'][codes[i] - 1];
    ctx.fillRect(
      ((pos[0] - b.min[0]) / (b.max[0] - b.min[0])) * 600,
      400 - ((pos[1] - b.min[1]) / (b.max[1] - b.min[1])) * 400,
      3,
      3,
    );
  }
  const figure = document.createElement('figure'),
    caption = document.createElement('figcaption');
  caption.textContent = title;
  figure.append(canvas, caption);
  document.body.append(figure);
}
export async function eurekaCheck(device: GPUDevice, tier: ApicTier) {
  const sim = await make(device, eurekaScene, tier);
  try {
    await advance(device, sim, ticksFor(sim, 5));
    await sim.readOverflow();
    const baseline = totals(sim, await sim.snapshot());
    const rim = sim.layout.tank.max[1],
      startY = rim + 0.035,
      endY = rim / 2;
    const added = sim.addBody({
      centerMetres: [0, startY, 0],
      radiusMetres: 0.03,
      densityKgPerM3: 2700,
      colourLinear: [0.4, 0.4, 0.4],
    });
    if (!added.ok) throw new Error(added.detail);
    await sim.updateBody(added.value, { grabMetres: [0, startY, 0] });
    const plungeSeconds = Number(new URLSearchParams(location.search).get('plunge') ?? 10),
      plungeTicks = ticksFor(sim, plungeSeconds);
    for (let tick = 0; tick < plungeTicks; tick++) {
      sim.moveGrab(added.value, [0, startY + ((endY - startY) * (tick + 1)) / plungeTicks, 0]);
      await advance(device, sim, 1);
    }
    const samples = [];
    for (let second = 1; second <= 20; second++) {
      await advance(device, sim, ticksFor(sim, 1));
      await sim.readOverflow();
      samples.push({ second, ...totals(sim, await sim.snapshot()) });
    }
    const expectedLitres = (4 / 3) * Math.PI * 0.03 ** 3 * 1000,
      final = samples.at(-1)!;
    const spilled = Object.values(final.overflowedLitres).reduce((a, b) => a + b, 0);
    const errorRelative = spilled / expectedLitres - 1;
    slice(sim, await sim.snapshot(), 'Eurêka : cuve après immersion, t = 20 s');
    return {
      expectedLitres,
      spilled,
      errorRelative,
      plungeSeconds,
      baseline,
      samples,
      passed: Math.abs(errorRelative) <= 0.1 && samples.every((s) => !s.nonFinite && s.counterMatches),
    };
  } finally {
    sim.dispose();
  }
}
export async function vinaigretteCheck(device: GPUDevice, tier: ApicTier) {
  const sim = await make(device, vinaigretteScene, tier),
    params = new URLSearchParams(location.search),
    stop = Number(params.get('seconds') ?? 300);
  try {
    const start = await sim.snapshot(),
      initialInterface = await oilInterface(sim),
      initial = totals(sim, start, initialInterface.medianM);
    const k = Math.PI / 0.6,
      frequencyHz = Math.sqrt(9.81 * k * Math.tanh(k * 0.16)) / (2 * Math.PI);
    sim.setShake({ axis: 'x', amplitudeMetres: 0.004, frequencyHz });
    const samples: (ReturnType<typeof totals> & {
      second: number;
      interfaceCoverage: number;
      volumePlaneOilFraction: number | null;
    })[] = [];
    let firstSeparationSeconds: number | null = null;
    for (let second = 1; second <= stop; second++) {
      await advance(device, sim, ticksFor(sim, 1));
      if (second === 10) sim.setShake(null);
      if (second <= 60 || second % 30 === 0 || second === stop) {
        const state = await sim.snapshot(),
          boundary = await oilInterface(sim);
        const sample = {
          second,
          ...totals(sim, state, boundary.medianM),
          interfaceCoverage: boundary.coverage,
          volumePlaneOilFraction: totals(sim, state).oilAboveFraction,
        };
        samples.push(sample);
        if (
          second > 10 &&
          boundary.coverage >= 0.9 &&
          sample.oilAboveFraction! >= 0.9 &&
          firstSeparationSeconds === null
        )
          firstSeparationSeconds = second - 10;
        if (second === 10 || second === 30) slice(sim, state, `Vinaigrette, t = ${second} s`);
      }
    }
    const maxMassDrift = Math.max(
      ...samples.flatMap((s) =>
        s.massKg.map((m, i) => (initial.massKg[i] ? Math.abs(m / initial.massKg[i] - 1) : m)),
      ),
    );
    sim.restore(start);
    await advance(device, sim, ticksFor(sim, 1), 1);
    const a = await sim.snapshot();
    sim.restore(start);
    await advance(device, sim, ticksFor(sim, 1), 10);
    const b = await sim.snapshot();
    const replay = sameState(a, b);
    const firstSustainedSeparationSeconds = samples.find(
      (s, i) =>
        s.second > 10 &&
        samples.slice(i).every((t) => t.oilAboveFraction! >= 0.9 && t.interfaceCoverage >= 0.9),
    )?.second;
    return {
      initial,
      frequencyHz,
      samples,
      maxMassDrift,
      firstSeparationSeconds,
      firstSustainedSeparationSeconds:
        firstSustainedSeparationSeconds === undefined ? null : firstSustainedSeparationSeconds - 10,
      replay,
      passed:
        firstSeparationSeconds !== null &&
        firstSeparationSeconds <= 20 &&
        maxMassDrift <= 0.005 &&
        replay &&
        samples.every((s) => !s.nonFinite && s.counterMatches),
    };
  } finally {
    sim.dispose();
  }
}
function modalVelocity(sim: ApicSim3d, state: Awaited<ReturnType<ApicSim3d['snapshot']>>) {
  const p = new Float32Array(state.particles),
    k = Math.PI / 0.6;
  let numerator = 0,
    denominator = 0;
  for (let i = 0; i < sim.count; i++) {
    const x = sim.layout.originMetres[0] + p[i * 20] * sim.layout.dxMetres + 0.3,
      y = sim.layout.originMetres[1] + p[i * 20 + 1] * sim.layout.dxMetres;
    const mode = (-Math.cos(k * x) * Math.sinh(k * y)) / Math.cosh(k * 0.18);
    numerator += p[i * 20 + 5] * sim.layout.dxMetres * mode;
    denominator += mode * mode;
  }
  return numerator / denominator;
}
function decay(samples: { seconds: number; mode: number }[]) {
  const peaks = samples.filter(
    (s, i) =>
      i &&
      i + 1 < samples.length &&
      Math.abs(s.mode) >= Math.abs(samples[i - 1].mode) &&
      Math.abs(s.mode) > Math.abs(samples[i + 1].mode),
  );
  const valid = peaks.filter((s) => s.seconds >= 0.4 && s.seconds <= 6 && Math.abs(s.mode) > 1e-7);
  const x = valid.reduce((a, s) => a + s.seconds, 0) / valid.length,
    y = valid.reduce((a, s) => a + Math.log(Math.abs(s.mode)), 0) / valid.length;
  const rate =
    -valid.reduce((a, s) => a + (s.seconds - x) * (Math.log(Math.abs(s.mode)) - y), 0) /
    valid.reduce((a, s) => a + (s.seconds - x) ** 2, 0);
  return { rate, peaks };
}
export async function honeyCheck(device: GPUDevice, tier: ApicTier) {
  const cases = [];
  const stop = Number(new URLSearchParams(location.search).get('seconds') ?? 300);
  for (const id of ['eau', 'miel']) {
    const scene: SceneDoc4 = {
      ...honeyScene,
      emitters: [],
      initialFluidRegions: [
        {
          ...honeyScene.initialFluidRegions![0],
          fluidMaterialId: id,
          bounds: { min: [-0.3, 0, -0.2], max: [0.3, 0.18, 0.2] },
        },
      ],
    };
    const sim = await make(device, scene, tier);
    try {
      const initial = await sim.snapshot(),
        p = new Float32Array(initial.particles),
        k = Math.PI / 0.6;
      for (let i = 0; i < sim.count; i++) {
        const x = sim.layout.originMetres[0] + p[i * 20] * sim.layout.dxMetres + 0.3,
          y = sim.layout.originMetres[1] + p[i * 20 + 1] * sim.layout.dxMetres;
        p[i * 20 + 4] =
          (0.01 * Math.sin(k * x) * Math.cosh(k * y)) / Math.cosh(k * 0.18) / sim.layout.dxMetres;
        p[i * 20 + 5] =
          (-0.01 * Math.cos(k * x) * Math.sinh(k * y)) / Math.cosh(k * 0.18) / sim.layout.dxMetres;
      }
      sim.restore(initial);
      const samples = [];
      for (let sample = 0; sample <= 200; sample++) {
        if (sample) await advance(device, sim, ticksFor(sim, 0.05));
        const state = await sim.snapshot();
        samples.push({ seconds: sample / 20, mode: modalVelocity(sim, state) });
      }
      const endurance = [{ second: 10, ...totals(sim, await sim.snapshot()) }];
      if (id === 'miel')
        for (let second = 10; second < stop;) {
          const next = Math.min(stop, second + 30);
          await advance(device, sim, ticksFor(sim, next - second));
          second = next;
          endurance.push({ second, ...totals(sim, await sim.snapshot()) });
        }
      cases.push({
        id,
        dx: sim.layout.dxMetres,
        alpha: ((MATERIALS[2].viscosity / MATERIALS[2].density) * sim.dtSubstep) / sim.layout.dxMetres ** 2,
        ...decay(samples),
        samples,
        endurance,
        final: totals(sim, await sim.snapshot()),
      });
    } finally {
      sim.dispose();
    }
  }
  const measured = cases[1].rate - cases[0].rate,
    theoretical = 2 * (MATERIALS[2].viscosity / MATERIALS[2].density) * (Math.PI / 0.6) ** 2;
  const errorRelative = measured / theoretical - 1;
  const jet = await make(device, honeyScene, tier);
  try {
    await advance(device, jet, ticksFor(jet, 3));
    slice(jet, await jet.snapshot(), 'Jet de miel, t = 3 s');
  } finally {
    jet.dispose();
  }
  return {
    cases,
    measured,
    theoretical,
    errorRelative,
    passed:
      Math.abs(errorRelative) <= 0.25 && cases.every((c) => !c.final.nonFinite && c.final.counterMatches),
  };
}
export async function pourCheck(device: GPUDevice, tier: ApicTier) {
  const sim = await make(device, { ...honeyScene, emitters: [] }, tier);
  try {
    const clean = await sim.snapshot(),
      packed = new Float32Array(clean.particles.slice(0)),
      codes = new Uint32Array(clean.materials.codes.byteLength / 4);
    for (let i = 0; i < sim.count; i++) packed.set([0, 10000, 0, -1], i * 20);
    const centre = sim.layout.lo.map((v) => v + 1.5);
    for (let i = 0; i < 4; i++) {
      packed.set([...centre, 1], i * 20);
      packed[i * 20 + 19] = i === 1 ? 1 : 0;
      codes[i] = i + 1;
    }
    sim.restore({
      ...clean,
      particles: packed.buffer,
      matter: { ...clean.matter, population: true },
      materials: { ...clean.materials, population: true, physics: true, honey: true, codes: codes.buffer },
    });
    const volume = await sim.readMaterialCells(),
      [nx, ny] = sim.layout.dims;
    const cell = (Math.floor(centre[2]) * ny + Math.floor(centre[1])) * nx + Math.floor(centre[0]);
    const totalMass = MATERIALS.reduce((a, m) => a + m.density, 0),
      // The fourth channel says that the cell holds liquid (R6, 15 December 2026).
      expectedFractions = [
        ...[MATERIALS[3].density, MATERIALS[2].density, MATERIALS[1].density].map((m) => m / totalMass),
        1,
      ];
    const materialViewError = Math.max(
      ...expectedFractions.map((c, a) => Math.abs(volume.fractions[cell * 4 + a] - c)),
    );
    const densityExpected =
      MATERIALS.reduce((a, m) => a + m.density ** 2, 0) / totalMass / MATERIALS[0].density;
    const densityError = Math.abs(volume.densityViscosityMass[cell * 4] - densityExpected);
    sim.restore(clean);
    const tap = sim.pour({ materialId: 'miel', positionMetres: [0, 0.32, 0], rateLitresPerSecond: 0.1 });
    if (!tap.ok) throw new Error(tap.detail);
    const start = await sim.snapshot();
    await advance(device, sim, ticksFor(sim, 2), 1);
    const a = await sim.snapshot();
    sim.restore(start);
    await advance(device, sim, ticksFor(sim, 2), 10);
    const b = await sim.snapshot();
    const replay = sameState(a, b);
    sim.stopPour(tap.value);
    const final = totals(sim, b),
      expected = Math.floor(0.2 / particleLitres(sim.layout.dxMetres));
    const otherTaps = [];
    for (const materialId of ['eau-salee', 'huile-tournesol', 'eau']) {
      const before = sim.count;
      const poured = sim.pour({ materialId, positionMetres: [-0.1, 0.3, 0], rateLitresPerSecond: 0.01 });
      if (!poured.ok) throw new Error(poured.detail);
      const saved = await sim.snapshot();
      await advance(device, sim, ticksFor(sim, 1), 1);
      const one = await sim.snapshot();
      sim.restore(saved);
      await advance(device, sim, ticksFor(sim, 1), 10);
      const ten = await sim.snapshot();
      const identical = sameState(one, ten);
      sim.stopPour(poured.value);
      otherTaps.push({
        materialId,
        emitted: sim.count - before,
        expected: Math.floor(0.01 / particleLitres(sim.layout.dxMetres)),
        identical,
        nonFinite: totals(sim, ten).nonFinite,
      });
    }
    const tower = await make(device, densityTowerScene, tier),
      stop = Number(new URLSearchParams(location.search).get('seconds') ?? 300),
      towerSamples = [];
    try {
      towerSamples.push({ second: 0, ...totals(tower, await tower.snapshot()) });
      for (let second = 0; second < stop;) {
        const next = Math.min(stop, second === 0 ? 10 : second + 30);
        await advance(device, tower, ticksFor(tower, next - second));
        second = next;
        const state = await tower.snapshot();
        towerSamples.push({ second, ...totals(tower, state) });
        if (second === 10) slice(tower, state, 'Tour de densité au repos, t = 10 s');
      }
    } finally {
      tower.dispose();
    }
    const initialMass = towerSamples[0].massKg,
      towerMaxMassDrift = Math.max(
        ...towerSamples.flatMap((s) =>
          s.massKg.map((m, i) => (initialMass[i] ? Math.abs(m / initialMass[i] - 1) : m)),
        ),
      );
    return {
      replay,
      final,
      expected,
      materialViewError,
      densityError,
      otherTaps,
      towerSamples,
      towerMaxMassDrift,
      passed:
        replay &&
        materialViewError < 0.00025 &&
        densityError < 1e-6 &&
        final.counts[2] === expected &&
        !final.nonFinite &&
        final.counterMatches &&
        towerMaxMassDrift <= 0.005 &&
        towerSamples.every((s) => !s.nonFinite && s.counterMatches) &&
        otherTaps.every((t) => t.identical && t.emitted === t.expected && !t.nonFinite),
    };
  } finally {
    sim.dispose();
  }
}

/** Sum of all compute dispatch timestamps, including matter and viscosity; same method as the water reference. */
export async function materialCostCheck(device: GPUDevice, tier: ApicTier) {
  if (!device.features.has('timestamp-query'))
    return { passed: false, reason: 'timestamp-query unavailable' };
  const results = [];
  const pureHoney: SceneDoc4 = {
    ...honeyScene,
    emitters: [],
    initialFluidRegions: [
      {
        ...honeyScene.initialFluidRegions![0],
        fluidMaterialId: 'miel',
        bounds: { min: [-0.3, 0, -0.2], max: [0.3, 0.18, 0.2] },
      },
    ],
  };
  for (const [id, scene] of [
    ['water', productBaseScene()],
    ['oil', vinaigretteScene],
    ['honey', pureHoney],
    ['tap', honeyScene],
  ] as const) {
    const sim = await make(device, scene, tier);
    try {
      sim.impulse([0.1, 0.1, 0], 0.1, [0.8, 0.5, 0]);
      await advance(device, sim, 120);
      const enabled = sim.enableProfiling();
      if (!enabled.ok) throw new Error(enabled.detail);
      const times = [],
        modules: Record<string, number> = {};
      for (let i = 0; i < 20; i++) {
        const encoder = device.createCommandEncoder();
        sim.encodeQuanta(encoder, 1);
        device.queue.submit([encoder.finish()]);
        const rows = await sim.readProfile();
        times.push(rows.reduce((a, r) => a + r.ms, 0));
        for (const row of rows)
          if (row.label.startsWith('material.') || row.label.startsWith('matter.'))
            modules[row.label] = (modules[row.label] ?? 0) + row.ms / 20;
      }
      results.push({
        id,
        particles: sim.count,
        dims: sim.layout.dims,
        meanGpuMs: times.reduce((a, b) => a + b, 0) / times.length,
        modules,
        times,
      });
    } finally {
      sim.dispose();
    }
  }
  return { results, passed: results.every((r) => r.times.every((v) => Number.isFinite(v) && v > 0)) };
}
