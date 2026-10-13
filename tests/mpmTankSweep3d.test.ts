import { describe, expect, it } from 'vitest';
import { stopAtFirstTankWall3d, traceTankWallSegment3d } from './oracles/mpmTankSweep3d';
import { MpmReference } from './oracles/mpmReference';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;

describe('open tank swept-face CCD oracle', () => {
  it('detects a side crossing hidden by an above-rim starting endpoint', () => {
    const start = [1.56, 1.505, 1.2] as const;
    const end = [1.50, 1.49, 1.2] as const;
    const hits = traceTankWallSegment3d(start, end, walls);
    expect(hits).toHaveLength(1);
    expect(hits[0].axis).toBe(0);
    expect(hits[0].side).toBe('max');
    expect(hits[0].fraction).toBeCloseTo(0.5, 12);
    expect(hits[0].point[1]).toBeCloseTo(1.4975, 12);
    const stopped = stopAtFirstTankWall3d({ start, end, walls,
      dt: 0.01, mass: 0.064 });
    expect(stopped.position[0]).toBeGreaterThan(walls.max[0]);
    expect(stopped.velocity[0]).toBe(0);
    expect(stopped.velocity[1]).toBeCloseTo(-1.5, 12);
    expect(stopped.impulseOnFluid[0]).toBeCloseTo(0.384, 12);
    expect(stopped.impulseOnWall[0]).toBeCloseTo(-0.384, 12);
    expect(stopped.impulseOnFluid[0] + stopped.impulseOnWall[0]).toBe(0);
    const reverse = traceTankWallSegment3d(end, start, walls);
    expect(reverse).toHaveLength(1);
    expect(reverse[0].point[1]).toBeCloseTo(hits[0].point[1], 12);
  });

  it('allows crossing above the open rim and beyond a finite side face', () => {
    const above = stopAtFirstTankWall3d({ start: [1.56, 1.55, 1.2],
      end: [1.50, 1.52, 1.2], dt: 0.01, mass: 0.064, walls });
    expect(above.hit).toBeNull();
    expect(above.position[0]).toBe(1.50);
    expect(traceTankWallSegment3d([1.56, 1.4, 1.7],
      [1.50, 1.4, 1.7], walls)).toHaveLength(0);
  });

  it('finds a bottom crossing and rejects ambiguous on-face starts', () => {
    const bottom = traceTankWallSegment3d([1, 0.85, 1], [1, 0.75, 1], walls);
    expect(bottom).toHaveLength(1);
    expect(bottom[0].axis).toBe(1);
    expect(bottom[0].side).toBe('min');
    expect(() => traceTankWallSegment3d([1.53, 1.4, 1.2],
      [1.5, 1.4, 1.2], walls)).toThrow(/unresolved solid face/);
  });

  it('catches the crossing in an opt-in reference step without altering the legacy default', () => {
    const config = { dimension: 3 as const, cells: [30, 30, 30],
      origin: [0, 0, 0], dx: 0.1, gravity: [0, 0, 0],
      bulkModulus: 0, jBounds: [0.2, 2] as const, walls,
      tankNodalContact: false, tankPressureBoundary: false };
    const particle = [{ position: [1.56, 1.505, 1.2],
      velocity: [-6, -1.5, 0], mass: 0.064, restVolume: 0.000064 }];
    const legacy = new MpmReference(config, particle);
    const corrected = new MpmReference({ ...config,
      tankParticleSweep3d: true }, particle);
    const oldAudit = legacy.step(0.01);
    const newAudit = corrected.step(0.01);
    expect(legacy.snapshot().particles[0].position[0]).toBeLessThan(walls.max[0]);
    expect(corrected.snapshot().particles[0].position[0]).toBeGreaterThan(walls.max[0]);
    expect(oldAudit.particleContactsByBoundary.tank).toBe(0);
    expect(newAudit.particleContactsByBoundary.tank).toBe(1);
    expect(newAudit.wallImpulse[0]).toBeCloseTo(0.384, 10);
    expect(Math.abs(newAudit.momentumResidual[0])).toBeLessThan(1e-10);
  });
});
