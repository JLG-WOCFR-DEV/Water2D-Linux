import { expect, it } from 'vitest';
import { openTankWorldCells3d } from './oracles/mpmOpenTankWorldProjection3d';
import { remapWallAwareMaterialVolume3d } from './oracles/mpmWallAwareMaterialVolume3d';

const planarKernelFraction = (a: number) => 0.5 + 315 / 256 *
  (a - 4 * a ** 3 / 3 + 6 * a ** 5 / 5
    - 4 * a ** 7 / 7 + a ** 9 / 9);

it('measures raw quadrature against a free kernel and one clipped plane', () => {
  const topology = openTankWorldCells3d([0, 0, 0], [2, 2, 2], {
    min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5], openTop: true,
  });
  for (const [x, expected] of [[1, 1], [1.5,
    planarKernelFraction((1.53 - 1.5) / 0.2)]] as const) {
    const values = [4, 8, 16].map(samplesPerAxis =>
      remapWallAwareMaterialVolume3d({ topology,
        particles: [{ positionMetres: [x, 1.1, 1], massKg: 8,
          restVolumeCubicMetres: 0.008, deformationDeterminant: 1 }],
        supportRadiusMetres: 0.2,
        samplesPerAxis: samplesPerAxis as 4 | 8 | 16,
      }).visibleKernelIntegralByParticle[0]);
    expect(values).toHaveLength(3);
    expect(values.every(Number.isFinite)).toBe(true);
    // This qualifies only these two positions, not discontinuous masks in general.
    expect(Math.abs(values[2] - expected)).toBeLessThan(x === 1 ? 0.001 : 0.01);
  }
});
