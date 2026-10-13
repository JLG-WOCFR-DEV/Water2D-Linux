import { describe, expect, it } from 'vitest';
import { MpmReference } from './oracles/mpmReference';
import { g2pThreeRegionPic3d, p2gThreeRegion3d } from './oracles/mpmThreeRegionTransfer3d';

const dimensions = [31, 31, 31] as const;
const origin = [0, 0, 0] as const;
const dx = 0.1;
const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const input = (particles: readonly {
  readonly position: readonly [number, number, number];
  readonly velocity: readonly [number, number, number];
  readonly mass: number; readonly affine?: readonly number[] }[]) => ({
  dimensions, origin, dx, walls, particles,
});

describe('three-region open-tank P2G/PIC oracle', () => {
  it('keeps interior and above-rim particles apart before aggregation at a wall', () => {
    const particles = [
      { position: [1.50, 1.49, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.56, 1.505, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    const transfer = p2gThreeRegion3d(input(particles));
    expect(transfer.regions).toEqual([0, 2]);
    expect(transfer.mixedSharedNodes).toBe(0);
    expect(Math.hypot(...g2pThreeRegionPic3d(transfer, 0))).toBeLessThan(1e-12);
    expect(g2pThreeRegionPic3d(transfer, 1)[0]).toBeCloseTo(1, 12);
    expect(Math.max(...transfer.momentumResidual.map(Math.abs))).toBeLessThan(1e-12);
  });

  it('is the one-channel transfer on a fully clear artificial rim interface', () => {
    const particles = [-0.03, 0.03].flatMap(x => [-0.03, 0.03].flatMap(y =>
      [-0.03, 0.03].map(z => ({ position: [1.8 + x, 1.5 + y, 1.2 + z] as
        [number, number, number],
      velocity: [0, y < 0 ? 0.2 : -0.2, 0] as [number, number, number],
      mass: 0.064 }))));
    const transfer = p2gThreeRegion3d(input(particles));
    expect(transfer.activeSplitNodes).toBe(0);
    expect(transfer.mixedSharedNodes).toBeGreaterThan(0);
    const single = new MpmReference({ dimension: 3, cells: [30, 30, 30],
      origin, dx, gravity: [0, 0, 0], bulkModulus: 0,
      jBounds: [0.2, 2] }, particles.map(particle => ({ ...particle,
      restVolume: particle.mass / 1000 }))).nodeKinematicSnapshot();
    for (let node = 0; node < single.mass.length; node++) {
      expect(transfer.mass[3 * node]).toBeCloseTo(single.mass[node], 12);
      for (let axis = 0; axis < 3; axis++) {
        expect(transfer.velocity[9 * node + axis]).toBeCloseTo(
          single.velocity[3 * node + axis], 12);
      }
    }
  });

  it('keeps mass, linear momentum and PIC adjointness with unequal masses', () => {
    const particles = [1.55, 1.61].flatMap((x, ix) => [1.47, 1.53].map((y, iy) => ({
      position: [x, y, 1.2] as [number, number, number],
      velocity: [0.05 + 0.02 * ix, iy ? -0.18 : 0.12, 0.03] as
        [number, number, number],
      mass: 0.032 + 0.016 * ix + 0.008 * iy,
    })));
    const transfer = p2gThreeRegion3d(input(particles));
    expect(Math.abs(transfer.massResidual)).toBeLessThan(1e-12);
    expect(Math.max(...transfer.momentumResidual.map(Math.abs))).toBeLessThan(1e-12);
    expect(transfer.maximumPartitionError).toBeLessThan(1e-12);
    expect(transfer.maximumFirstMomentErrorMetres).toBeLessThan(1e-12);
    const before = [0, 0, 0], after = [0, 0, 0];
    particles.forEach((particle, index) => {
      const pic = g2pThreeRegionPic3d(transfer, index);
      for (let axis = 0; axis < 3; axis++) {
        before[axis] += particle.mass * particle.velocity[axis];
        after[axis] += particle.mass * pic[axis];
      }
    });
    expect(Math.max(...after.map((value, axis) =>
      Math.abs(value - before[axis])))).toBeLessThan(1e-12);
  });

  it('reproduces a shared affine shear through APIC P2G and PIC gather', () => {
    const shear = 0.3;
    const affine = [0, shear, 0, 0, 0, 0, 0, 0, 0];
    const particles = [-0.03, 0.03].flatMap(x => [-0.03, 0.03].flatMap(y =>
      [-0.03, 0.03].map(z => ({
        position: [1.8 + x, 1.5 + y, 1.2 + z] as [number, number, number],
        velocity: [shear * y, 0, 0] as [number, number, number],
        mass: 0.064, affine,
      }))));
    const transfer = p2gThreeRegion3d(input(particles));
    let maximumNodeError = 0, maximumPicError = 0;
    for (let node = 0; node < 31 ** 3; node++) {
      if (transfer.mass[3 * node] === 0) continue;
      const y = Math.floor(node / 31) % 31;
      maximumNodeError = Math.max(maximumNodeError,
        Math.abs(transfer.velocity[9 * node] - shear * (y * dx - 1.5)));
    }
    particles.forEach((particle, index) => {
      const gathered = g2pThreeRegionPic3d(transfer, index);
      maximumPicError = Math.max(maximumPicError,
        Math.abs(gathered[0] - particle.velocity[0]));
    });
    expect(maximumNodeError).toBeLessThan(1e-12);
    expect(maximumPicError).toBeLessThan(1e-12);
    expect(Math.max(...transfer.momentumResidual.map(Math.abs))).toBeLessThan(1e-12);
  });

  it('rejects particles centered on a solid face', () => {
    expect(() => p2gThreeRegion3d(input([{ position: [1.53, 1.4, 1.2],
      velocity: [0, 0, 0], mass: 0.064 }]))).toThrow(/solid face/);
  });

  it('refuses an exterior slot that bridges the side and bottom at a corner', () => {
    const particles = [
      { position: [1.56, 0.84, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.49, 0.78, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    expect(() => p2gThreeRegion3d(input(particles))).toThrow(/mixes particles across a solid face/);
  });

  it('refuses numeric ranges that lose mass or overflow the accumulator', () => {
    const particle = { position: [1.2, 1.2, 1.2],
      velocity: [0, 0, 0] as const, mass: 0.064 } as const;
    expect(() => p2gThreeRegion3d(input([{ ...particle,
      mass: Number.MIN_VALUE }]))).toThrow(/Invalid three-region particle/);
    expect(() => p2gThreeRegion3d(input(Array.from({ length: 16 }, () => ({
      ...particle, mass: 1e308 }))))).toThrow(/Invalid three-region particle/);
  });
});
