import { describe, expect, it } from 'vitest';
import { MpmReference } from './oracles/mpmReference';
import { aliasMpmHybridNodes3d, gatherMpmHybridPic3d } from './oracles/mpmHybridNodeAlias3d';

const dimensions = [31, 31, 31] as const;
const origin = [0, 0, 0] as const;
const dx = 0.1;
const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const node = (x: number, y: number, z: number) => (z * 31 + y) * 31 + x;
const make = (particles: readonly { position: readonly number[];
  velocity: readonly number[]; mass: number }[]) => {
  const source = particles.map(particle => ({ position: [...particle.position],
    velocity: [...particle.velocity], mass: particle.mass,
    restVolume: particle.mass / 1000 }));
  const grid = new MpmReference({ dimension: 3, cells: [30, 30, 30], origin,
    dx, gravity: [0, 0, 0], bulkModulus: 0, jBounds: [0.2, 2],
    walls, openRimNode: true }, source).nodeKinematicSnapshot();
  return { ...grid, particles: source };
};

describe('hybrid node aliases near an open tank rim', () => {
  it('shares free nodes, keeps solid-near slots, and conserves nodal mass/momentum', () => {
    const source = make([
      { position: [1.61, 1.47, 1.2], velocity: [0, 0.2, 0], mass: 0.064 },
      { position: [1.61, 1.53, 1.2], velocity: [0, -0.2, 0], mass: 0.064 },
    ]);
    const hybrid = aliasMpmHybridNodes3d({ dimensions, origin, dx,
      mass: source.mass, velocity: source.velocity, walls,
      particles: source.particles });
    const near = node(16, 15, 12), free = node(17, 15, 12);
    expect(hybrid.shared[near]).toBe(0);
    expect(hybrid.shared[free]).toBe(1);
    expect(hybrid.activeSplitNodes).toBeGreaterThan(0);
    expect(hybrid.mixedSharedNodes).toBeGreaterThan(0);
    for (const slot of [near, free]) {
      expect(hybrid.mass[2 * slot] + hybrid.mass[2 * slot + 1]).toBeCloseTo(
        source.mass[2 * slot] + source.mass[2 * slot + 1], 12);
      const before = source.mass[2 * slot] * source.velocity[6 * slot + 1]
        + source.mass[2 * slot + 1] * source.velocity[6 * slot + 4];
      const after = hybrid.mass[2 * slot] * hybrid.velocity[6 * slot + 1]
        + hybrid.mass[2 * slot + 1] * hybrid.velocity[6 * slot + 4];
      expect(after).toBeCloseTo(before, 12);
    }
    expect(hybrid.mass[2 * free + 1]).toBe(0);
  });

  it('gathers through both shared and split nodes on one rim-adjacent stencil', () => {
    const source = make([
      { position: [1.61, 1.47, 1.2], velocity: [0, 0.2, 0], mass: 0.064 },
      { position: [1.61, 1.53, 1.2], velocity: [0, -0.2, 0], mass: 0.064 },
    ]);
    const hybrid = aliasMpmHybridNodes3d({ dimensions, origin, dx,
      mass: source.mass, velocity: source.velocity, walls,
      particles: source.particles });
    const first = gatherMpmHybridPic3d({ dimensions, origin, dx,
      position: source.particles[0].position, channel: 1,
      shared: hybrid.shared, velocity: hybrid.velocity });
    const second = gatherMpmHybridPic3d({ dimensions, origin, dx,
      position: source.particles[1].position, channel: 0,
      shared: hybrid.shared, velocity: hybrid.velocity });
    expect(first[1]).toBeGreaterThan(0);
    expect(first[1]).toBeLessThan(0.2);
    expect(second[1]).toBeLessThan(0);
    expect(second[1]).toBeGreaterThan(-0.2);
  });

  it('rejects channel 0 already mixing interior and above-rim water across a wall', () => {
    const source = make([
      { position: [1.50, 1.49, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.56, 1.505, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ]);
    expect(() => aliasMpmHybridNodes3d({ dimensions, origin, dx,
      mass: source.mass, velocity: source.velocity, walls,
      particles: source.particles }))
      .toThrow(/channel 0 straddles a physical tank face/);
  });

  it('rejects nodal mass without the matching source particles', () => {
    const source = make([
      { position: [1.61, 1.47, 1.2], velocity: [0, 0.2, 0], mass: 0.064 },
    ]);
    const altered = Float64Array.from(source.mass);
    altered[2 * node(16, 15, 12) + 1] += 0.001;
    expect(() => aliasMpmHybridNodes3d({ dimensions, origin, dx,
      mass: altered, velocity: source.velocity, walls,
      particles: source.particles }))
      .toThrow(/matching particle provenance/);
  });
});
