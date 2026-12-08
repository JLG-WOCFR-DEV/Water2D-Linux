import { describe, expect, it } from 'vitest';
import { sceneById } from '../src/next/content/scenes';
import { loadExperiences } from '../src/next/play/model';
import { minimumTierFor } from '../src/next/play/quality';
import { materialCode } from '../src/next/liquid/apic/materials';

const scene = sceneById('canard-jet')!;

describe('the duck under the jet', () => {
  it('is a T6 experience with the jet but no hand on the duck, kept on the 65 k grid like the duck', () => {
    const experience = loadExperiences().find((item) => item.id === 'canard-jet');
    expect(experience?.tranche).toBe('T6');
    expect(experience?.tools).toContain('forces');
    expect(experience?.tools).not.toContain('grab'); // the corner challenge is won with the jet, not by carrying it
    expect(minimumTierFor('canard-jet')).toBe('default');
  });

  it('pours APIC water from one wall nozzle and takes it back through one floor drain', () => {
    expect(scene.emitters).toHaveLength(1);
    expect(scene.drains).toHaveLength(1);
    const [nozzle] = scene.emitters,
      [drain] = scene.drains;
    // An unknown APIC material id (the duck scene's "water") faults the solver at creation.
    expect(materialCode(nozzle.fluidMaterialId)).toBeGreaterThan(0);
    expect(scene.initialFluidRegions![0].fluidMaterialId).toBe(nozzle.fluidMaterialId);
    // The drain keeps clear of the walls and lies under the water.
    const tank = scene.tank.bounds,
      water = scene.initialFluidRegions![0].bounds;
    for (const a of [0, 2]) {
      expect(drain.bounds.min[a] - tank.min[a]).toBeGreaterThan(0.03);
      expect(tank.max[a] - drain.bounds.max[a]).toBeGreaterThan(0.03);
    }
    expect(drain.bounds.max[1]).toBeLessThan(water.max[1]);
  });

  it('keeps cells under 9 mm, so a 0.05 L/s jet is a stream, not a dotted line', () => {
    const water = scene.initialFluidRegions![0].bounds;
    const volume =
      (water.max[0] - water.min[0]) * (water.max[1] - water.min[1]) * (water.max[2] - water.min[2]);
    expect(Math.cbrt((volume * 8) / 65_536)).toBeLessThan(0.009);
  });

  it('aims the 1.5 m/s jet so that its parabola meets the duck', () => {
    const [nozzle] = scene.emitters,
      v = nozzle.velocityMPerSecond,
      start = nozzle.bounds.min.map((m, a) => (m + nozzle.bounds.max[a]) / 2),
      duck = scene.bodies[0].transform.position;
    expect(Math.hypot(...v)).toBeCloseTo(1.5, 6);
    const t = (duck[0] - start[0]) / v[0],
      y = start[1] + v[1] * t - (9.81 * t * t) / 2;
    // At the duck's abscissa the jet is within its 4 cm radius of where the duck floats (about 2 cm below its drop).
    expect(Math.abs(y - (duck[1] - 0.02))).toBeLessThan(0.04);
  });
});
