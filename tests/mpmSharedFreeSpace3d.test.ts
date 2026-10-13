import { describe, expect, it } from 'vitest';
import { mergeMpmFreeSpaceChannels3d } from './oracles/mpmSharedFreeSpace3d';

const dimensions = [31, 31, 31] as const;
const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const count = 31 ** 3;
const node = (x: number, y: number, z: number) => (z * 31 + y) * 31 + x;

describe('bounded common free-space P2G field', () => {
  it('adds masses and momenta across channels when the support clears every solid face', () => {
    const mass = new Float64Array(2 * count);
    const velocity = new Float64Array(6 * count);
    const slot = node(18, 15, 12);
    mass[2 * slot] = 2;
    mass[2 * slot + 1] = 1;
    velocity[6 * slot + 1] = 0.2;
    velocity[6 * slot + 4] = -0.1;
    const shared = mergeMpmFreeSpaceChannels3d({ dimensions,
      origin: [0, 0, 0], dx: 0.1, mass, velocity, walls });
    expect(shared.mass[slot]).toBe(3);
    expect(shared.velocity[3 * slot + 1]).toBeCloseTo(0.1, 12);
    expect(shared.minimumSolidClearance).toBeCloseTo(0.27, 12);
    expect(3 * shared.velocity[3 * slot + 1]).toBeCloseTo(
      2 * velocity[6 * slot + 1] + velocity[6 * slot + 4], 12);
  });

  it('refuses a wall-near shared node and an empty channel carrying velocity', () => {
    const mass = new Float64Array(2 * count);
    const velocity = new Float64Array(6 * count);
    const near = node(16, 14, 12);
    mass[2 * near] = 1;
    expect(() => mergeMpmFreeSpaceChannels3d({ dimensions,
      origin: [0, 0, 0], dx: 0.1, mass, velocity, walls }))
      .toThrow(/physical tank face/);
    mass[2 * near] = 0;
    velocity[6 * near] = 1;
    expect(() => mergeMpmFreeSpaceChannels3d({ dimensions,
      origin: [0, 0, 0], dx: 0.1, mass, velocity, walls }))
      .toThrow(/Invalid channel velocity/);
  });

  it('refuses a diagonal rim corner touched by the cubic APIC support', () => {
    const mass = new Float64Array(2 * count);
    const velocity = new Float64Array(6 * count);
    // (1.64, 1.61, 1.2) is 0.156 m from the face rectangle in Euclidean
    // distance, yet only 0.11 m away on each of its x/y support axes.
    mass[2 * node(16, 16, 12)] = 1;
    expect(() => mergeMpmFreeSpaceChannels3d({ dimensions,
      origin: [0.04, 0.01, 0], dx: 0.1, mass, velocity, walls }))
      .toThrow(/physical tank face/);
  });

  it('keeps a finite shared velocity when unnormalized momentum would overflow', () => {
    const mass = new Float64Array(2 * count);
    const velocity = new Float64Array(6 * count);
    const slot = node(18, 15, 12);
    mass[2 * slot] = 1e308;
    velocity[6 * slot] = 2;
    const shared = mergeMpmFreeSpaceChannels3d({ dimensions,
      origin: [0, 0, 0], dx: 0.1, mass, velocity, walls });
    expect(shared.velocity[3 * slot]).toBe(2);
  });
});
