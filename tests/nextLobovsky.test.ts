import { expect, it } from 'vitest';
import { LOBOVSKY, lobovskyScene } from '../src/next/content/scenes/flowScenes';
import {
  connectedFrontFromPhi,
  connectedWallRunupFromPhi,
  lobovskyBudget,
} from '../src/next/dev/lobovskyCheck';
import { APIC_LIMITS, DEFAULT_TIER, apicLayout } from '../src/next/liquid/apic/layout';
import { params } from '../src/next/params';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';

it('authors the Lobovsky H = 300 mm tank and column as a valid scene', () => {
  const scene = lobovskyScene(),
    result = validateSceneDoc4(scene, params);
  if (!result.ok) throw new Error(result.detail);
  expect(scene.tank.bounds).toEqual({ min: [0, 0, -0.075], max: [1.61, 0.6, 0.075] });
  expect(scene.initialFluidRegions).toHaveLength(1);
  expect(scene.initialFluidRegions![0].bounds).toEqual({ min: [0, 0, -0.075], max: [0.6, 0.3, 0.075] });
  // Fig. 3: gate to wall A = 1010 mm, reservoir B = 600 mm.
  expect(LOBOVSKY.lengthM - LOBOVSKY.reservoirM).toBeCloseTo(1.01, 12);
});

it('snaps the particle budget so that the impact wall lies on a grid plane', () => {
  for (const requested of [32_768, 65_536, 131_072, 262_144]) {
    const budget = lobovskyBudget(requested),
      layout = apicLayout(lobovskyScene(), { ...DEFAULT_TIER, targetParticles: budget });
    if (!layout.ok) throw new Error(layout.detail);
    expect(budget).toBeLessThanOrEqual(APIC_LIMITS.maxParticles);
    expect(Math.abs(budget / requested - 1)).toBeLessThan(0.1);
    expect(Math.abs(layout.value.hi[0] - Math.round(layout.value.hi[0]))).toBeLessThan(1e-3);
  }
});

it('measures connected surge front and wall runup while ignoring isolated droplets', () => {
  const layout = apicLayout(lobovskyScene(), { ...DEFAULT_TIER, targetParticles: lobovskyBudget(65_536) });
  if (!layout.ok) throw new Error(layout.detail);
  const { dims: [nx, ny, nz], dxMetres: dx, originMetres: o } = layout.value;
  const phi = new Float32Array(nx * ny * nz).fill(1);
  // Wet bed up to x = 0.92 m, plus an isolated droplet ahead at x = 1.45 m.
  // Wet impact wall up to y = 0.28 m, plus an isolated ceiling drop at y = 0.52 m.
  const wallCell = Math.round(layout.value.hi[0]) - 1;
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      const y = o[1] + (j + 0.5) * dx;
      for (let i = 0; i < nx; i++) {
        const x = o[0] + (i + 0.5) * dx;
        let v = Math.min(x - 0.92, Math.abs(x - 1.45) - 0.02);
        if (i === wallCell) v = Math.min(y - 0.28, Math.abs(y - 0.52) - 0.02);
        phi[i + nx * (j + ny * k)] = v / dx;
      }
    }
  }
  expect(connectedFrontFromPhi(phi, layout.value)).toBeCloseTo(0.92, 2);
  expect(connectedWallRunupFromPhi(phi, layout.value)).toBeCloseTo(0.28, 2);
});
