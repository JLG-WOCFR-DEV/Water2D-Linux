import { describe, expect, it } from 'vitest';
import { MpmReference } from './oracles/mpmReference';
import { tankSolidSupportDistanceLinf3d,
  type TankWallBox3d } from './oracles/mpmSharedFreeSpace3d';
import { openTankSupportTopology3d } from './oracles/mpmOpenTankSupportTopology3d';
import { traceTankWallSegment3d } from './oracles/mpmTankSweep3d';
import { g2pVisibleNodePic3d, p2gVisibleNode3d } from './oracles/mpmVisibleNodeTransfer3d';

const dimensions = [31, 31, 31] as const;
const origin = [0, 0, 0] as const;
const dx = 0.1;
const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const input = (particles: readonly {
  readonly position: readonly [number, number, number];
  readonly velocity: readonly [number, number, number];
  readonly mass: number; readonly affine?: readonly number[] }[],
  box: TankWallBox3d = walls) => ({ dimensions, origin, dx, walls: box,
  particles });

describe('visible-component open-tank P2G/PIC oracle', () => {
  it('joins the clear vertical rim link that three fixed regions cut', () => {
    const particles = [
      { position: [1.5, 1.49, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.5, 1.51, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    const nearWall = p2gVisibleNode3d(input(particles));
    const clearWall = p2gVisibleNode3d(input(particles, {
      ...walls, max: [2, 1.5, 1.5], openTop: true }));
    expect(nearWall.mixedVisibleNodes).toBeGreaterThan(0);
    expect(nearWall.splitNodes).toBe(0);
    expect(g2pVisibleNodePic3d(nearWall, 0)[0]).toBeCloseTo(
      g2pVisibleNodePic3d(clearWall, 0)[0], 12);
    expect(g2pVisibleNodePic3d(nearWall, 0)[0]).toBeGreaterThan(0.4);
  });

  it('blocks the side wall when the support cannot reach the rim', () => {
    const particles = [
      { position: [1.5, 1.2, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.56, 1.215, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    const transfer = p2gVisibleNode3d(input(particles));
    expect(transfer.splitNodes).toBeGreaterThan(0);
    expect(g2pVisibleNodePic3d(transfer, 0)[0]).toBeCloseTo(0, 12);
    expect(g2pVisibleNodePic3d(transfer, 1)[0]).toBeCloseTo(1, 12);
  });

  it('recognizes the exterior route around the side and bottom corner', () => {
    const particles = [
      { position: [1.56, 0.84, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.49, 0.78, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    const transfer = p2gVisibleNode3d(input(particles));
    expect(transfer.indirectlyConnectedNodes).toBeGreaterThan(0);
    expect(g2pVisibleNodePic3d(transfer, 0)[0]).toBeGreaterThan(0.1);
  });

  it('equals the single-channel transfer on a fully visible eight-particle cloud', () => {
    const particles = [-0.03, 0.03].flatMap(x => [-0.03, 0.03].flatMap(y =>
      [-0.03, 0.03].map(z => ({ position: [1.8 + x, 1.5 + y, 1.2 + z] as
        [number, number, number],
      velocity: [0, y < 0 ? 0.2 : -0.2, 0] as [number, number, number],
      mass: 0.064 }))));
    const transfer = p2gVisibleNode3d(input(particles));
    expect(transfer.splitNodes).toBe(0);
    const single = new MpmReference({ dimension: 3, cells: [30, 30, 30],
      origin, dx, gravity: [0, 0, 0], bulkModulus: 0,
      jBounds: [0.2, 2] }, particles.map(particle => ({ ...particle,
      restVolume: particle.mass / 1000 }))).nodeKinematicSnapshot();
    for (let node = 0; node < single.mass.length; node++) {
      const start = transfer.nodeOffsets[node], end = transfer.nodeOffsets[node + 1];
      expect(end - start).toBe(single.mass[node] > 0 ? 1 : 0);
      if (start === end) continue;
      expect(transfer.mass[start]).toBeCloseTo(single.mass[node], 12);
      for (let axis = 0; axis < 3; axis++)
        expect(transfer.velocity[3 * start + axis]).toBeCloseTo(
          single.velocity[3 * node + axis], 12);
    }
  });

  it('conserves mass, momentum and PIC adjointness at unequal masses', () => {
    const particles = [
      { position: [1.5, 1.49, 1.2], velocity: [0.1, -0.1, 0], mass: 0.032 },
      { position: [1.5, 1.51, 1.2], velocity: [-0.2, 0.2, 0], mass: 0.064 },
      { position: [1.56, 1.505, 1.2], velocity: [0.3, 0.1, 0], mass: 0.048 },
    ] as const;
    const transfer = p2gVisibleNode3d(input(particles));
    expect(Math.abs(transfer.massResidual)).toBeLessThan(1e-12);
    expect(Math.max(...transfer.momentumResidual.map(Math.abs))).toBeLessThan(1e-12);
    expect(transfer.maximumPartitionError).toBeLessThan(1e-12);
    expect(transfer.maximumFirstMomentErrorMetres).toBeLessThan(1e-12);
    const before = [0, 0, 0], after = [0, 0, 0];
    particles.forEach((particle, index) => {
      const gathered = g2pVisibleNodePic3d(transfer, index);
      for (let axis = 0; axis < 3; axis++) {
        before[axis] += particle.mass * particle.velocity[axis];
        after[axis] += particle.mass * gathered[axis];
      }
    });
    expect(Math.max(...before.map((value, axis) =>
      Math.abs(value - after[axis])))).toBeLessThan(1e-12);
  });

  it('counts an indirect fluid path around the exterior corner', () => {
    const particles = [
      { position: [1.56, 0.84, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.56, 0.78, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.49, 0.78, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    const transfer = p2gVisibleNode3d(input(particles));
    expect(transfer.indirectlyConnectedNodes).toBeGreaterThan(0);
    expect(g2pVisibleNodePic3d(transfer, 0)[0]).toBeGreaterThan(0);
    expect(Math.abs(transfer.massResidual)).toBeLessThan(1e-12);
    expect(Math.max(...transfer.momentumResidual.map(Math.abs))).toBeLessThan(1e-12);
  });

  it('keeps the same topology when a vanishing-mass tracer is added', () => {
    const endpoints = [
      { position: [1.56, 0.84, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.49, 0.78, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    const withoutBridge = p2gVisibleNode3d(input(endpoints));
    const withBridge = p2gVisibleNode3d(input([endpoints[0], {
      position: [1.56, 0.78, 1.2], velocity: [0, 0, 0],
      mass: 1e-12 }, endpoints[1]]));
    expect(withoutBridge.indirectlyConnectedNodes).toBeGreaterThan(0);
    expect(withBridge.indirectlyConnectedNodes).toBeGreaterThan(0);
    expect(Math.abs(g2pVisibleNodePic3d(withBridge, 0)[0]
      - g2pVisibleNodePic3d(withoutBridge, 0)[0])).toBeLessThan(1e-9);
  });

  it('keeps open-rim fragments distinct until a face operator couples them', () => {
    const particles = [
      { position: [1.5, 1.49, 1.2], velocity: [0, 0, 0], mass: 0.032 },
      { position: [1.5, 1.51, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    const transfer = p2gVisibleNode3d({ ...input(particles),
      partition: 'fragment' });
    expect(transfer.partition).toBe('fragment');
    expect(g2pVisibleNodePic3d(transfer, 0)[0]).toBeCloseTo(0, 12);
    expect(g2pVisibleNodePic3d(transfer, 1)[0]).toBeCloseTo(1, 12);
    expect(transfer.splitNodes).toBeGreaterThan(0);
    const node = (12 * dimensions[1] + 15) * dimensions[0] + 15;
    const cells = Array.from(transfer.slotCell.slice(
      transfer.nodeOffsets[node], transfer.nodeOffsets[node + 1]));
    const topology = openTankSupportTopology3d([1.5, 1.5, 1.2], dx, walls);
    expect(cells.length).toBe(2);
    expect(topology.faces.some(face => face.open
      && cells.includes(face.firstCell) && cells.includes(face.secondCell)))
      .toBe(true);
    expect(Math.abs(transfer.massResidual)).toBeLessThan(1e-12);
    expect(Math.max(...transfer.momentumResidual.map(Math.abs))).toBeLessThan(1e-12);
  });

  it('uses one channel in fragment mode when all occupied supports clear solids', () => {
    const particles = [
      { position: [1.8, 1.49, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.8, 1.51, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    const component = p2gVisibleNode3d(input(particles));
    const fragment = p2gVisibleNode3d({ ...input(particles),
      partition: 'fragment' });
    expect(fragment.splitNodes).toBe(0);
    expect(Array.from(fragment.slotCell).every(cell => cell === -1)).toBe(true);
    expect(g2pVisibleNodePic3d(fragment, 0)[0]).toBeCloseTo(
      g2pVisibleNodePic3d(component, 0)[0], 12);
    expect(g2pVisibleNodePic3d(fragment, 0)[0]).toBeGreaterThan(0.4);
  });

  it('varies continuously as a particle crosses the free rim', () => {
    const cross = (height: number) => {
      const particles = [
        { position: [1.55, height, 1.2], velocity: [0, 0, 0], mass: 0.064 },
        { position: [1.55, 1.51, 1.2], velocity: [1, 0, 0], mass: 0.064 },
      ] as const;
      const transfer = p2gVisibleNode3d({ ...input(particles),
        partition: 'feathered' });
      const pic = particles.map((_, index) =>
        g2pVisibleNodePic3d(transfer, index)[0]);
      expect(Math.abs(transfer.massResidual)).toBeLessThan(1e-12);
      expect(Math.max(...transfer.momentumResidual.map(Math.abs)))
        .toBeLessThan(1e-12);
      expect(Math.abs(particles.reduce((sum, particle, index) =>
        sum + particle.mass * (pic[index] - particle.velocity[0]), 0)))
        .toBeLessThan(1e-12);
      return pic[0];
    };
    const below = cross(1.5 - 1e-6);
    const above = cross(1.5 + 1e-6);
    expect(below).toBeGreaterThan(0.1);
    expect(above).toBeGreaterThan(0.1);
    expect(Math.abs(above - below)).toBeLessThan(1e-3);
  });

  it('varies continuously across the lateral planes above the open rim', () => {
    for (const axis of [0, 2] as const) {
      const crossing = walls.max[axis];
      const pic = (offset: number) => {
        const first: [number, number, number] = [1.2, 1.55, 1.2];
        const second: [number, number, number] = [1.2, 1.55, 1.2];
        first[axis] = crossing + offset;
        second[axis] = crossing + 0.01;
        const particles = [
          { position: first, velocity: [0, 0, 0] as const, mass: 0.064 },
          { position: second, velocity: [1, 0, 0] as const, mass: 0.064 },
        ];
        const transfer = p2gVisibleNode3d({ ...input(particles),
          partition: 'feathered' });
        return g2pVisibleNodePic3d(transfer, 0)[0];
      };
      const below = pic(-1e-6), above = pic(1e-6);
      expect(below).toBeGreaterThan(0.1);
      expect(above).toBeGreaterThan(0.1);
      expect(Math.abs(above - below)).toBeLessThan(1e-3);
    }
  });

  it('keeps a solid side wall closed below the rim in feathered mode', () => {
    const particles = [
      { position: [1.5, 1.2, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.56, 1.215, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    const transfer = p2gVisibleNode3d({ ...input(particles),
      partition: 'feathered' });
    expect(g2pVisibleNodePic3d(transfer, 0)[0]).toBeCloseTo(0, 12);
    expect(g2pVisibleNodePic3d(transfer, 1)[0]).toBeCloseTo(1, 12);
  });

  it('keeps the one-channel reference away from the tank in feathered mode', () => {
    const particles = [
      { position: [1.8, 1.49, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.8, 1.51, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    const component = p2gVisibleNode3d(input(particles));
    const feathered = p2gVisibleNode3d({ ...input(particles),
      partition: 'feathered' });
    expect(feathered.splitNodes).toBe(0);
    expect(g2pVisibleNodePic3d(feathered, 0)[0]).toBeCloseTo(
      g2pVisibleNodePic3d(component, 0)[0], 12);
  });

  it('preserves full stencils, APIC first moments and momentum at unequal masses', () => {
    const particles = [
      { position: [1.5, 1.49, 1.2], velocity: [0.1, -0.2, 0],
        mass: 0.032, affine: [0.5, 0.2, 0, -0.1, 0.3, 0, 0, 0, 0] },
      { position: [1.56, 1.505, 1.2], velocity: [-0.2, 0.1, 0],
        mass: 0.064, affine: [0, -0.4, 0, 0.1, 0, 0, 0, 0, 0] },
      { position: [1.56, 0.84, 1.2], velocity: [0.3, 0, 0],
        mass: 0.048 },
    ] as const;
    const transfer = p2gVisibleNode3d({ ...input(particles),
      partition: 'feathered' });
    expect(Math.abs(transfer.massResidual)).toBeLessThan(1e-12);
    expect(Math.max(...transfer.momentumResidual.map(Math.abs)))
      .toBeLessThan(1e-12);
    expect(transfer.maximumPartitionError).toBeLessThan(1e-12);
    expect(transfer.maximumFirstMomentErrorMetres).toBeLessThan(1e-12);
    for (const stencil of transfer.stencils)
      expect(stencil.reduce((sum, entry) => sum + entry.weight, 0))
        .toBeCloseTo(1, 12);
  });

  it('keeps a convex-cover channel within direct free-space visibility', () => {
    const particles = [
      { position: [1.52, 1.49, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.54, 1.49, 1.2], velocity: [1, 0, 0], mass: 0.064 },
      { position: [1.52, 1.51, 1.2], velocity: [0.2, 0, 0], mass: 0.032 },
      { position: [1.54, 1.51, 1.2], velocity: [0.4, 0, 0], mass: 0.048 },
    ] as const;
    const transfer = p2gVisibleNode3d({ ...input(particles),
      partition: 'convex-cover' });
    for (const contributors of transfer.slotContributors)
      for (let left = 0; left < contributors.length; left++)
        for (let right = left + 1; right < contributors.length; right++)
          expect(traceTankWallSegment3d(
            particles[contributors[left]].position,
            particles[contributors[right]].position, walls)).toHaveLength(0);
    expect(Math.abs(transfer.massResidual)).toBeLessThan(1e-12);
    expect(Math.max(...transfer.momentumResidual.map(Math.abs)))
      .toBeLessThan(1e-12);
  });

  it('does not transmit PIC directly across the solid wall below the rim', () => {
    const particles = [
      { position: [1.52, 1.49, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.54, 1.49, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    const transfer = p2gVisibleNode3d({ ...input(particles),
      partition: 'convex-cover' });
    expect(g2pVisibleNodePic3d(transfer, 0)[0]).toBeCloseTo(0, 12);
    expect(g2pVisibleNodePic3d(transfer, 1)[0]).toBeCloseTo(1, 12);
  });

  it('is continuous across both free near-lip planes and on a thin tank', () => {
    const pic = (axis: 0 | 1, offset: number) => {
      const first = [1.53, 1.51, 1.2] as [number, number, number];
      const second = [1.54, 1.51, 1.2] as [number, number, number];
      first[axis] = (axis === 0 ? walls.max[0] : walls.max[1]) + offset;
      if (axis === 1) {
        first[0] = 1.55;
        second[0] = 1.55;
      }
      const particles = [
        { position: first, velocity: [0, 0, 0] as const, mass: 0.064 },
        { position: second, velocity: [1, 0, 0] as const, mass: 0.064 },
      ];
      const transfer = p2gVisibleNode3d({ ...input(particles),
        partition: 'convex-cover' });
      return g2pVisibleNodePic3d(transfer, 0)[0];
    };
    for (const axis of [0, 1] as const) {
      const lower = pic(axis, -1e-6), upper = pic(axis, 1e-6);
      expect(lower).toBeGreaterThan(0.1);
      expect(upper).toBeGreaterThan(0.1);
      expect(Math.abs(upper - lower)).toBeLessThan(1e-3);
    }
    const thinTank = { ...walls, max: [0.53, 1.5, 1.5] as const };
    const transfer = p2gVisibleNode3d({
      ...input([{ position: [0.515, 1.55, 1.2],
        velocity: [0, 0, 0], mass: 0.064 }], thinTank),
      partition: 'convex-cover' });
    expect(Math.abs(transfer.massResidual)).toBeLessThan(1e-12);
  });

  it('recovers one shared channel on a support entirely free of solid faces', () => {
    const particles = [
      { position: [1.8, 1.49, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.8, 1.51, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    const transfer = p2gVisibleNode3d({ ...input(particles),
      partition: 'convex-cover' });
    expect(transfer.splitNodes).toBe(0);
    expect(Array.from(transfer.slotRegion).every(region => region === -1))
      .toBe(true);
    expect(g2pVisibleNodePic3d(transfer, 0)[0]).toBeCloseTo(
      g2pVisibleNodePic3d(p2gVisibleNode3d(input(particles)), 0)[0], 12);
  });

  it('keeps every shared convex-cover slot clear across a mixed 3D cloud', () => {
    const positions = [0.45, 0.52, 1.52, 1.58].flatMap(x =>
      [0.75, 0.84, 1.49, 1.51].flatMap(y =>
        [0.45, 1.2, 1.55].map(z => [x, y, z] as
          [number, number, number])))
      .filter(position => tankSolidSupportDistanceLinf3d(position, walls)
        > 1e-12);
    const particles = positions.map((position, index) => ({ position,
      velocity: [index / 100, -index / 200, 0] as
        [number, number, number], mass: 0.016 + index / 10000 }));
    const transfer = p2gVisibleNode3d({ ...input(particles),
      partition: 'convex-cover' });
    for (const contributors of transfer.slotContributors)
      for (let left = 0; left < contributors.length; left++)
        for (let right = left + 1; right < contributors.length; right++)
          expect(traceTankWallSegment3d(
            particles[contributors[left]].position,
            particles[contributors[right]].position, walls)).toHaveLength(0);
    expect(Math.abs(transfer.massResidual)).toBeLessThan(1e-12);
    expect(Math.max(...transfer.momentumResidual.map(Math.abs)))
      .toBeLessThan(1e-12);
    for (const stencil of transfer.stencils)
      expect(stencil.reduce((sum, entry) => sum + entry.weight, 0))
        .toBeCloseTo(1, 12);
  });

  it('enters the common channel continuously as wall clearance increases', () => {
    const particles = [
      { position: [1.8, 1.49, 1.2], velocity: [0, 0, 0], mass: 0.064 },
      { position: [1.8, 1.51, 1.2], velocity: [1, 0, 0], mass: 0.064 },
    ] as const;
    const pic = (side: number) => {
      const box = { ...walls,
        max: [1.55 + side * 1e-6, 1.5, 1.5] as const };
      return g2pVisibleNodePic3d(p2gVisibleNode3d({
        ...input(particles, box), partition: 'convex-cover' }), 0)[0];
    };
    expect(Math.abs(pic(-1) - pic(1))).toBeLessThan(1e-3);
  });

  it('is an adjoint mass transfer with nonincreasing PIC energy', () => {
    const particles = [
      { position: [1.5, 1.49, 1.2], velocity: [0.2, -0.1, 0], mass: 0.032 },
      { position: [1.56, 1.505, 1.2], velocity: [-0.15, 0.3, 0.1], mass: 0.064 },
      { position: [1.56, 0.84, 1.2], velocity: [0.1, 0.05, -0.2], mass: 0.048 },
    ] as const;
    const transfer = p2gVisibleNode3d({ ...input(particles),
      partition: 'convex-cover' });
    const arbitrary = Array.from(transfer.velocity, (_, index) =>
      Math.sin(index * 0.37));
    const particlePairing = particles.reduce((sum, particle, index) => {
      const gathered = [0, 0, 0];
      for (const entry of transfer.stencils[index])
        for (let axis = 0; axis < 3; axis++)
          gathered[axis] += entry.weight * arbitrary[3 * entry.slot + axis];
      return sum + particle.mass * particle.velocity.reduce<number>((dot, value,
        axis) => dot + value * gathered[axis], 0);
    }, 0);
    const nodalPairing = transfer.mass.reduce((sum, mass, slot) =>
      sum + mass * [0, 1, 2].reduce((dot, axis) => dot
        + transfer.velocity[3 * slot + axis]
          * arbitrary[3 * slot + axis], 0), 0);
    expect(Math.abs(particlePairing - nodalPairing)).toBeLessThan(1e-12);
    const cross = (position: readonly number[], velocity: ArrayLike<number>) => [
      position[1] * velocity[2] - position[2] * velocity[1],
      position[2] * velocity[0] - position[0] * velocity[2],
      position[0] * velocity[1] - position[1] * velocity[0],
    ];
    const particleAngular = [0, 0, 0], gridAngular = [0, 0, 0];
    particles.forEach(particle => cross(particle.position,
      particle.velocity).forEach((value, axis) =>
      particleAngular[axis] += particle.mass * value));
    transfer.mass.forEach((mass, slot) => {
      const node = transfer.slotNode[slot];
      const position = [node % dimensions[0],
        Math.floor(node / dimensions[0]) % dimensions[1],
        Math.floor(node / dimensions[0] / dimensions[1])].map(value =>
        value * dx);
      cross(position, transfer.velocity.slice(3 * slot, 3 * slot + 3))
        .forEach((value, axis) => gridAngular[axis] += mass * value);
    });
    expect(Math.max(...particleAngular.map((value, axis) =>
      Math.abs(value - gridAngular[axis])))).toBeLessThan(1e-12);
    const particleEnergy = particles.reduce((sum, particle) => sum
      + 0.5 * particle.mass * particle.velocity.reduce<number>((norm, value) =>
        norm + value * value, 0), 0);
    const gridEnergy = transfer.mass.reduce((sum, mass, slot) => sum
      + 0.5 * mass * [0, 1, 2].reduce((norm, axis) => norm
        + transfer.velocity[3 * slot + axis] ** 2, 0), 0);
    const picEnergy = particles.reduce((sum, particle, index) => sum
      + 0.5 * particle.mass * g2pVisibleNodePic3d(transfer, index)
        .reduce((norm, value) => norm + value * value, 0), 0);
    expect(gridEnergy).toBeLessThanOrEqual(particleEnergy + 1e-12);
    expect(picEnergy).toBeLessThanOrEqual(gridEnergy + 1e-12);
  });

  it('keeps a vanishing slit from changing pre-pressure PIC in fragment mode', () => {
    const pic = (epsilon: number) => {
      const particles = [
        { position: [1.5, 1.39, 1.2], velocity: [0, 0, 0], mass: 0.064 },
        { position: [1.56, 1.39, 1.2], velocity: [1, 0, 0], mass: 0.064 },
      ] as const;
      const transfer = p2gVisibleNode3d({ ...input(particles),
        origin: [0, 0.05 + epsilon, 0], partition: 'fragment' });
      return g2pVisibleNodePic3d(transfer, 0)[0];
    };
    expect(pic(0)).toBeCloseTo(0, 12);
    expect(pic(1e-6)).toBeCloseTo(0, 12);
  });

  it('refuses coordinates whose grid spacing is lost to rounding', () => {
    const offset = 1e15;
    expect(() => p2gVisibleNode3d({ dimensions, dx,
      origin: [offset, 0, 0], walls: { min: [offset + 0.5, 0.8, 0.5],
        max: [offset + 1.53, 1.5, 1.5], openTop: true },
      particles: [{ position: [offset + 1.625, 1.2, 1.2],
        velocity: [0, 0, 0], mass: 0.064,
        affine: [1, 0, 0, 0, 0, 0, 0, 0, 0] }] }))
      .toThrow(/not resolved/);
    expect(() => p2gVisibleNode3d({ dimensions, dx,
      origin: [offset, 0, 0], walls: { min: [offset + 0.5, 0.8, 0.5],
        max: [offset + 1.8, 1.5, 1.5], openTop: true },
      particles: [{ position: [offset + 1.5, 1.2, 1.2],
        velocity: [0, 0, 0], mass: 0.064,
        affine: [1, 0, 0, 0, 0, 0, 0, 0, 0] }] }))
      .toThrow(/not resolved/);
  });

  it('ignores roundoff-only stencil weights on an open support boundary', () => {
    const particles = [{ position: [1.15, 1.2, 1.2],
      velocity: [0, 0, 0], mass: 0.064 }] as const;
    for (const partition of ['component', 'fragment'] as const) {
      const transfer = p2gVisibleNode3d({ ...input(particles), partition });
      expect(Math.abs(transfer.massResidual)).toBeLessThan(1e-12);
      expect(transfer.maximumPartitionError).toBeLessThan(1e-12);
    }
  });
});
