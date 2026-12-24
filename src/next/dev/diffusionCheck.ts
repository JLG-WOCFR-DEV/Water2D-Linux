import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import { apicLayout, type ApicTier } from '../liquid/apic/layout';
import { diffuseReference1d } from '../liquid/apic/matter';
import type { SceneDoc4 } from '../scene-v2/types';
import { matterTotals } from './matterMetrics';
import ink from '../content/scenes/encre.json';

/** Non-negligible diffusion on motionless columns, compared to the independent CPU finite-volume reference. */
export async function diffusionCheck(device: GPUDevice, tier: ApicTier) {
  const scene = { ...ink, dyeZones: [], gravityMPerSecond2: [0, 0, 0] } as unknown as SceneDoc4;
  const layout = apicLayout(scene, tier);
  if (!layout.ok) throw new Error(layout.detail);
  const alpha = 0.1,
    diffusivity = (alpha * layout.value.dxMetres ** 2) / (tier.quantumSeconds ?? QUANTUM_SECONDS);
  const made = await ApicSim3d.create(
    device,
    {
      ...scene,
      fluidMaterials: scene.fluidMaterials.map((m) => ({ ...m, dyeDiffusivityM2PerSecond: diffusivity })),
    },
    { ...tier, densityCorrection: false },
  );
  if (!made.ok) throw new Error(made.detail);
  const sim = made.value;
  try {
    const initial = await sim.snapshot(),
      data = new Float32Array(initial.particles.slice(0)),
      [nx, ny, nz] = sim.layout.dims;
    // Adversarial integer carry: all particles in one cell, all CMYS = 1. No physical step is taken in this state.
    const packed = new Float32Array(data);
    for (let p = 0; p < packed.length; p += 20) {
      packed.set([sim.layout.lo[0] + 0.5, sim.layout.lo[1] + 0.5, sim.layout.lo[2] + 0.5], p);
      for (const lane of [7, 11, 15, 19]) packed[p + lane] = 1;
    }
    sim.restore({ ...initial, particles: packed.buffer, matter: { active: true, pending: [] } });
    const carry = await sim.readMatterCells(true),
      occupied = carry.mass.findIndex((m) => m > 0);
    // Each unit contributes 2^24. Test the integer carry exactly, independently of GPU division rounding.
    const carryExact =
      carry.mass[occupied] === sim.count &&
      [0, 1, 2, 3].every((lane) => {
        const offset = occupied * 9 + lane * 2;
        return (
          carry.sums![offset] === (sim.count % 256) * 2 ** 24 &&
          carry.sums![offset + 1] === Math.floor(sim.count / 256)
        );
      });
    const saturated = carry.concentrations
      .slice(occupied * 4, occupied * 4 + 4)
      .every((c) => Math.abs(c - 1) <= 2e-7);
    const threshold = Math.floor((sim.layout.lo[0] + sim.layout.hi[0]) / 2);
    for (let p = 0; p < data.length; p += 20) {
      data[p + 7] = Math.floor(data[p]) < threshold ? 1 : 0;
      data[p + 11] = 0;
      data[p + 15] = 0;
      data[p + 19] = 0;
    }
    sim.restore({ ...initial, particles: data.buffer, matter: { active: true, pending: [] } });
    const grid = await sim.readMatterCells(),
      reference = new Float64Array(nx * ny * nz);
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++) {
        const indices = Array.from({ length: nx }, (_, x) => (z * ny + y) * nx + x);
        const next = diffuseReference1d(
          indices.map((i) => grid.concentrations[i * 4]),
          indices.map((i) => grid.mass[i]),
          alpha,
        );
        indices.forEach((i, x) => {
          reference[i] = next[x];
        });
      }
    const encoder = device.createCommandEncoder();
    sim.encodeQuanta(encoder, 1);
    device.queue.submit([encoder.finish()]);
    const next = await sim.snapshot(),
      after = new Float32Array(next.particles);
    let maxAbsoluteError = 0;
    for (let p = 0; p < data.length; p += 20) {
      const i = (Math.floor(data[p + 2]) * ny + Math.floor(data[p + 1])) * nx + Math.floor(data[p]);
      maxAbsoluteError = Math.max(maxAbsoluteError, Math.abs(after[p + 7] - reference[i]));
    }
    const scalar = matterTotals(next.particles),
      before = matterTotals(data.buffer),
      relativeDrift = scalar.totals[0] / before.totals[0] - 1;
    return {
      alpha,
      diffusivityM2PerSecond: diffusivity,
      carryExact,
      saturated,
      maxAbsoluteError,
      relativeDrift,
      minimum: scalar.minimum,
      maximum: scalar.maximum,
      passed:
        carryExact &&
        saturated &&
        maxAbsoluteError < 2e-7 &&
        Math.abs(relativeDrift) < 1e-7 &&
        scalar.minimum >= 0 &&
        scalar.maximum <= 1,
    };
  } finally {
    sim.dispose();
  }
}
