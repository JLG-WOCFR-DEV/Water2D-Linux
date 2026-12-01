import { expect, it } from 'vitest';
import { immersedPlanetBallFraction, phiVolume, planetSurface } from '../src/next/dev/planetMetrics';
import { apicLayout, DEFAULT_TIER, toMetres } from '../src/next/liquid/apic/layout';
import { productBaseScene } from '../src/next/liquid/productTank';

it('measures a known spherical level set about its attractor with no preferred up direction', () => {
  const result = apicLayout(productBaseScene(), DEFAULT_TIER);
  if (!result.ok) throw new Error(result.detail);
  const layout = result.value,
    [nx, ny, nz] = layout.dims,
    radius = 0.13,
    center = [0.02, 0.21, -0.01] as const;
  const phi = Float32Array.from({ length: nx * ny * nz }, (_, i) => {
    const p = toMetres(layout, [
      (i % nx) + 0.5,
      (Math.floor(i / nx) % ny) + 0.5,
      Math.floor(i / (nx * ny)) + 0.5,
    ]);
    return (Math.hypot(...p.map((v, a) => v - center[a])) - radius) / layout.dxMetres;
  });
  const surface = planetSurface(phi, layout, center, []);
  expect(surface.sampledRays).toBe(512);
  expect(Math.abs(surface.meanRadiusM - radius)).toBeLessThan(0.001);
  expect(surface.radiusStdDevM).toBeLessThan(0.001);
  expect(Math.abs(phiVolume(phi, layout) / ((4 / 3) * Math.PI * radius ** 3) - 1)).toBeLessThan(0.02);
});

it('measures radial immersion continuously from dry to fully submerged', () => {
  expect(immersedPlanetBallFraction(0.16, 0.025, 0.19)).toBe(0);
  expect(immersedPlanetBallFraction(0.16, 0.025, 0.13)).toBe(1);
  expect(immersedPlanetBallFraction(0.16, 0.025, 0.16)).toBeGreaterThan(0.45);
  expect(immersedPlanetBallFraction(0.16, 0.025, 0.16)).toBeLessThan(0.5);
});
