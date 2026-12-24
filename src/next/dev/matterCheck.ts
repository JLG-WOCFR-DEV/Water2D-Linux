import { ApicSim3d } from '../liquid/apic/ApicSim3d';
import { MATTER_LANES } from '../liquid/apic/matter';
import type { ApicTier } from '../liquid/apic/layout';
import type { DyeRequest } from '../liquid/api';
import type { SceneDoc4 } from '../scene-v2/types';
import inkJson from '../content/scenes/encre.json';
import rayleighJson from '../content/scenes/doigts-rayleigh.json';
import { matterTotals, rayleighMetrics } from './matterMetrics';
import { diffusionCheck } from './diffusionCheck';

const ink = inkJson as unknown as SceneDoc4,
  rayleigh = rayleighJson as unknown as SceneDoc4;
async function advance(device: GPUDevice, sim: ApicSim3d, ticks: number) {
  for (let i = 0; i < ticks; i += 10) {
    const encoder = device.createCommandEncoder();
    sim.encodeQuanta(encoder, Math.min(10, ticks - i));
    device.queue.submit([encoder.finish()]);
    if (i % 60 === 0) await device.queue.onSubmittedWorkDone();
  }
  await device.queue.onSubmittedWorkDone();
}
const drift = (initial: number[], totals: number[]) =>
  totals.map((s, i) => (initial[i] > 0 ? s / initial[i] - 1 : s));
const identical = (a: ArrayBuffer, b: ArrayBuffer) => {
  const x = new Uint8Array(a),
    y = new Uint8Array(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
};
async function create(device: GPUDevice, scene: SceneDoc4, tier: ApicTier) {
  const made = await ApicSim3d.create(device, scene, tier);
  if (!made.ok) throw new Error(made.detail);
  return made.value;
}

/** Scientific slice for captured benchmark evidence; this is deliberately separate from the product renderer. */
function slice(sim: ApicSim3d, grid: Float32Array, label: string, channel: number) {
  const canvas = document.createElement('canvas'),
    [nx, ny, nz] = sim.layout.dims,
    z = Math.floor(nz / 2);
  canvas.width = nx * 8;
  canvas.height = ny * 8;
  canvas.title = label;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      const c = grid[((z * ny + y) * nx + x) * 4 + channel];
      context.fillStyle = `rgb(${Math.round(245 * (1 - c))},${Math.round(245 * (1 - 0.5 * c))},245)`;
      context.fillRect(x * 8, (ny - y - 1) * 8, 8, 8);
    }
  const figure = document.createElement('figure'),
    caption = document.createElement('figcaption');
  caption.textContent = label;
  figure.append(canvas, caption);
  document.body.append(figure);
}

export async function dyeCheck(device: GPUDevice, tier: ApicTier) {
  const diffusion = await diffusionCheck(device, tier);
  const sim = await create(device, ink, tier);
  try {
    const before = await sim.snapshot(),
      original = new Float32Array(before.particles);
    const requests: DyeRequest[] = [
      { positionMetres: [0, 0.13, 0], radiusMetres: 0.06, pigment: 'magenta', amount: 0.75 },
      { positionMetres: [0, 0.13, 0], radiusMetres: 0.06, pigment: 'magenta', amount: 0.75 },
      { positionMetres: [-0.07, 0.13, 0], radiusMetres: 0.04, pigment: 'cyan', amount: 0.8 },
    ];
    const expected = [...original];
    for (const request of requests) {
      const queued = sim.paintDye(request);
      if (!queued.ok) throw new Error(queued.detail);
      const centre = request.positionMetres.map((v, a) =>
        Math.fround((v - sim.layout.originMetres[a]) / sim.layout.dxMetres),
      );
      const radius = Math.fround(request.radiusMetres / sim.layout.dxMetres),
        lane = MATTER_LANES[['cyan', 'magenta', 'yellow'].indexOf(request.pigment)];
      for (let p = 0; p < expected.length; p += 20)
        if (Math.hypot(...centre.map((v, a) => original[p + a] - v)) <= radius)
          expected[p + lane] = Math.min(1, expected[p + lane] + request.amount);
    }
    const queued = await sim.snapshot();
    const zero = device.createCommandEncoder();
    sim.encodeQuanta(zero, 0);
    device.queue.submit([zero.finish()]);
    const retainedAtZero = sim.completedTicks === 0 && (await sim.snapshot()).matter.pending.length === 3;
    await advance(device, sim, 1);
    const first = await sim.snapshot(),
      initial = matterTotals(first.particles);
    sim.restore(queued);
    await advance(device, sim, 1);
    const replay = await sim.snapshot();
    const restoredExactly =
      identical(first.particles, replay.particles) && identical(first.pressure, replay.pressure);
    const expectedTotals = matterTotals(new Float32Array(expected).buffer).totals;
    const paintRelativeError = drift(expectedTotals, initial.totals);
    const samples = [];
    const seconds = Number(new URLSearchParams(location.search).get('seconds') ?? 60);
    for (let half = 1; half <= seconds * 2; half++) {
      const phase = half * 0.61;
      sim.impulse([0.15 * Math.sin(phase), 0.09, 0.09 * Math.cos(phase)], 0.085, [
        0.45 * Math.cos(phase),
        0.12 * Math.sin(phase * 1.7),
        -0.45 * Math.sin(phase),
      ]);
      await advance(device, sim, Math.round(0.5 / sim.quantumSeconds));
      const state = await sim.snapshot(),
        scalar = matterTotals(state.particles);
      samples.push({
        seconds: sim.completedTicks * sim.quantumSeconds,
        ...scalar,
        relativeDrift: drift(initial.totals, scalar.totals),
      });
    }
    const grid = await sim.readMatterCells();
    slice(sim, grid.concentrations, `Encre, ${seconds} s avec agitation (cyan)`, 0);
    const maxRelativeDrift = Math.max(...samples.flatMap((s) => s.relativeDrift.map(Math.abs)));
    const referenceMassKg = (ink.fluidMaterials[0].densityKgPerM3 * sim.layout.dxMetres ** 3) / 8;
    return {
      count: sim.count,
      dxMetres: sim.layout.dxMetres,
      seconds,
      referenceMassKg,
      initial,
      paintRelativeError,
      retainedAtZero,
      restoredExactly,
      diffusion,
      maxRelativeDrift,
      samples,
      passed:
        diffusion.passed &&
        restoredExactly &&
        retainedAtZero &&
        Math.max(...paintRelativeError.map(Math.abs)) < 0.001 &&
        maxRelativeDrift <= 0.001 &&
        samples.every((s) => s.minimum >= 0 && s.maximum <= 1 && !s.nonFinite),
    };
  } finally {
    sim.dispose();
  }
}

export async function rayleighCheck(device: GPUDevice, tier: ApicTier) {
  const cases = [],
    params = new URLSearchParams(location.search);
  const enduranceSeconds = Number(params.get('endurance') ?? 300);
  for (const stable of [false, true]) {
    const regions = rayleigh.initialFluidRegions!;
    const saltRegion = { ...regions[1] };
    delete saltRegion.interfacePerturbation;
    const scene: SceneDoc4 = stable
      ? {
          ...rayleigh,
          initialFluidRegions: [
            { ...saltRegion, bounds: { min: [-0.3, 0, -0.2], max: [0.3, 0.03, 0.2] } },
            { ...regions[0], bounds: { min: [-0.3, 0.03, -0.2], max: [0.3, 0.18, 0.2] } },
          ],
        }
      : rayleigh;
    const sim = await create(device, scene, tier);
    try {
      const initialState = await sim.snapshot(),
        initial = matterTotals(initialState.particles),
        referenceMassKg = (scene.fluidMaterials[0].densityKgPerM3 * sim.layout.dxMetres ** 3) / 8;
      const samples = [],
        stop = stable ? 10 : Math.max(5, enduranceSeconds);
      let atFive = null;
      let restoredExactly = true;
      for (let second = 0; second <= stop; second++) {
        if (second) await advance(device, sim, Math.round(1 / sim.quantumSeconds));
        if (second > 10 && second % 30 && second !== stop) continue;
        const state = await sim.snapshot(),
          scalar = matterTotals(state.particles),
          grid = await sim.readMatterCells();
        const metrics = rayleighMetrics(
          grid.concentrations,
          grid.mass,
          sim.layout,
          stable ? 0.03 : 0.15,
          stable,
        );
        const sample = {
          seconds: second,
          ...scalar,
          relativeDrift: drift(initial.totals, scalar.totals),
          ...metrics,
        };
        samples.push(sample);
        if (second === 5) {
          atFive = sample;
          if (!stable) {
            slice(sim, grid.concentrations, 'Rayleigh instable à 5 s : fraction de sel', 3);
            sim.restore(initialState);
            await advance(device, sim, Math.round(5 / sim.quantumSeconds));
            const replay = await sim.snapshot();
            restoredExactly =
              identical(state.particles, replay.particles) && identical(state.pressure, replay.pressure);
            sim.restore(state);
          }
        }
        if (stable && second === 10)
          slice(sim, grid.concentrations, 'Couche stable à 10 s : fraction de sel', 3);
        (window as unknown as { __apicProgress: unknown }).__apicProgress = {
          scenario: 'rayleigh',
          stable,
          seconds: second,
        };
      }
      const maxSaltRelativeDrift = Math.max(...samples.map((s) => Math.abs(s.relativeDrift[3])));
      const stableMaxInterfaceErrorCells = stable
        ? Math.max(...samples.map((s) => s.interfaceMaxErrorCells ?? Infinity))
        : null;
      const particleVolumeM3 = sim.layout.dxMetres ** 3 / 8;
      const initialMaterialMassKg = {
        eau: (sim.count - initial.totals[3]) * particleVolumeM3 * scene.fluidMaterials[0].densityKgPerM3,
        'eau-salee': initial.totals[3] * particleVolumeM3 * scene.fluidMaterials[1].densityKgPerM3,
      };
      cases.push({
        stable,
        count: sim.count,
        dxMetres: sim.layout.dxMetres,
        referenceMassKg,
        initialMaterialMassKg,
        initial,
        samples,
        maxSaltRelativeDrift,
        stableMaxInterfaceErrorCells,
        restoredExactly,
        passed:
          restoredExactly &&
          maxSaltRelativeDrift <= 0.005 &&
          samples.every((s) => s.minimum >= 0 && s.maximum <= 1 && !s.nonFinite) &&
          (stable
            ? stableMaxInterfaceErrorCells! <= 1
            : atFive!.fingers >= 2 && atFive!.frontMetres! < 0.15 - 2 * sim.layout.dxMetres),
      });
    } finally {
      sim.dispose();
    }
  }
  return { enduranceSeconds, cases, passed: cases.every((c) => c.passed) };
}
