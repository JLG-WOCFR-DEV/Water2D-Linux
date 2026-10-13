import { describe, expect, it } from 'vitest';
import { MpmReference } from './oracles/mpmReference';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5], openTop: true } as const;
const config = { dimension: 3 as const, cells: [30, 30, 30],
  origin: [0, 0, 0], dx: 0.1, gravity: [0, 0, 0],
  bulkModulus: 0, jBounds: [0.2, 2] as const,
  openRimNode: true, walls };

describe('open-rim channel overlap diagnostic', () => {
  it('detects two opposite streams sharing an exterior rim node', () => {
    const solver = new MpmReference(config, [
      { position: [1.6, 1.52, 1.2], velocity: [0, 1, 0],
        mass: 0.2, restVolume: 0.0002 },
      { position: [1.6, 1.48, 1.2], velocity: [0, -1, 0],
        mass: 0.2, restVolume: 0.0002 },
    ]);
    const overlap = solver.step(0.001).rimChannelOverlap;
    expect(overlap?.activeNodes).toBeGreaterThan(0);
    expect(overlap?.sharedMassKg).toBeGreaterThan(0);
    expect(overlap?.maxNormalVelocityJumpMPerSecond).toBeCloseTo(2, 10);
    expect(overlap?.potentialNormalExchangeKgMPerSecond).toBeGreaterThan(0);
  });

  it('reports no exchange if only the upper stream is present', () => {
    const solver = new MpmReference(config, [
      { position: [1.6, 1.52, 1.2], velocity: [0, 1, 0],
        mass: 0.2, restVolume: 0.0002 },
    ]);
    expect(solver.step(0.001).rimChannelOverlap).toEqual({
      activeNodes: 0, sharedMassKg: 0,
      potentialNormalExchangeKgMPerSecond: 0,
      maxNormalVelocityJumpMPerSecond: 0,
    });
  });
});
