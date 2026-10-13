import { describe, expect, it } from 'vitest';
import { projectMpmJointDivergence3d } from './oracles/mpmJointDivergence3d';
import { makeRimChannelConstraints3d } from './oracles/mpmRimChannelConstraint3d';

const dimensions = [7, 7, 7] as const;
const particle = { position: [2.4, 2.4, 2.4], channel: 0 };
const fluidMask = new Uint8Array(6 ** 3);
fluidMask[(2 * 6 + 2) * 6 + 2] = 1;
const mass = new Float64Array(7 ** 3).fill(1);
const node = (x: number, y: number, z: number) => (z * 7 + y) * 7 + x;
const input = (velocity: Float64Array, particles = [particle]) => ({
  nodeDimensions: dimensions, origin: [0, 0, 0] as const,
  dx: 1, channels: 1 as const, particles,
  nodeMass: mass, nodeVelocity: velocity, fluidMask,
});

describe('bounded joint 3D divergence projection', () => {
  it('enforces cell and APIC divergence on one final velocity with mass orthogonality', () => {
    const velocity = new Float64Array(3 * mass.length);
    for (let z = 0; z < 7; z++) for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const slot = 3 * node(x, y, z);
        velocity[slot] = 0.2 * (x - 2.5);
        velocity[slot + 1] = 0.1 * (y - 2.5);
      }
    }
    const result = projectMpmJointDivergence3d(input(velocity));
    expect(result.constraintRows).toBe(2);
    expect(result.rank).toBe(2);
    expect(result.residualByKind.cell).toBeLessThan(1e-10);
    expect(result.residualByKind.apic).toBeLessThan(1e-10);
    expect(result.kineticAfter).toBeLessThan(result.kineticBefore);
    expect(Math.abs(result.energyIdentityError)).toBeLessThan(1e-10);
    expect(Math.max(...result.momentumImpulse.map(Math.abs))).toBeLessThan(1e-10);
    const again = projectMpmJointDivergence3d(input(result.velocity));
    expect(Math.max(...again.velocity.map((value, index) =>
      Math.abs(value - result.velocity[index])))).toBeLessThan(1e-10);
  });

  it('preserves an admissible shear and handles duplicate APIC rows without a ridge', () => {
    const velocity = new Float64Array(3 * mass.length);
    for (let z = 0; z < 7; z++) for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) velocity[3 * node(x, y, z)] = 0.3 * (y - 2.5);
    }
    const shear = projectMpmJointDivergence3d(input(velocity));
    expect(Math.max(...shear.velocity.map((value, index) =>
      Math.abs(value - velocity[index])))).toBeLessThan(1e-10);
    const duplicate = projectMpmJointDivergence3d(input(velocity, [particle, particle]));
    expect(duplicate.dependentRows).toBe(1);
    expect(duplicate.rank).toBe(shear.rank);
    expect(Math.max(...duplicate.velocity.map((value, index) =>
      Math.abs(value - shear.velocity[index])))).toBeLessThan(1e-10);
  });

  it('keeps a rigid rotation and the solution is invariant to APIC row order at unequal masses', () => {
    const rotation = new Float64Array(3 * mass.length);
    for (let z = 0; z < 7; z++) for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const slot = 3 * node(x, y, z);
        rotation[slot] = -0.15 * (y - 2.5);
        rotation[slot + 1] = 0.15 * (x - 2.5);
      }
    }
    const preserved = projectMpmJointDivergence3d(input(rotation));
    expect(Math.max(...preserved.velocity.map((value, index) =>
      Math.abs(value - rotation[index])))).toBeLessThan(1e-10);
    const unequalMass = Float64Array.from(mass, (_, slot) => 0.1 + 3 * (slot % 5));
    const second = { position: [3.2, 2.6, 2.4], channel: 0 };
    const expanding = Float64Array.from(rotation);
    for (let z = 0; z < 7; z++) for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const slot = 3 * node(x, y, z);
        expanding[slot] += 0.02 * (x - 2.5);
        expanding[slot + 1] += 0.02 * (y - 2.5);
      }
    }
    const before = projectMpmJointDivergence3d({ ...input(expanding, [particle, second]),
      nodeMass: unequalMass });
    const reordered = projectMpmJointDivergence3d({ ...input(expanding, [second, particle]),
      nodeMass: unequalMass });
    expect(before.rank).toBe(reordered.rank);
    expect(Math.max(...before.velocity.map((value, index) =>
      Math.abs(value - reordered.velocity[index])))).toBeLessThan(1e-10);
    expect(Math.abs(before.energyIdentityError)).toBeLessThan(1e-10);
  });

  it('ties unequal-mass rim channels with equal and opposite impulses', () => {
    const masses = new Float64Array(2 * 7 ** 3);
    const velocity = new Float64Array(3 * masses.length);
    const first = 2 * node(4, 3, 2), second = first + 1;
    masses[first] = 2; masses[second] = 1;
    velocity[3 * first + 1] = 1;
    velocity[3 * second + 1] = -1;
    const rimChannelConstraints = makeRimChannelConstraints3d({
      nodeDimensions: dimensions, origin: [0, 0, 0], dx: 1, nodeMass: masses,
      walls: { min: [1, 1, 1], max: [3, 3, 3], openTop: true },
    });
    const result = projectMpmJointDivergence3d({ nodeDimensions: dimensions,
      origin: [0, 0, 0], dx: 1, channels: 2, particles: [],
      nodeMass: masses, nodeVelocity: velocity,
      fluidMask: new Uint8Array(2 * 6 ** 3), rimChannelConstraints });
    expect(result.residualByKind.rim).toBeLessThan(1e-12);
    expect(result.velocity[3 * first + 1]).toBeCloseTo(1 / 3, 12);
    expect(result.velocity[3 * second + 1]).toBeCloseTo(1 / 3, 12);
    expect(result.momentumImpulse[1]).toBeCloseTo(0, 12);
    expect(Math.abs(result.energyIdentityError)).toBeLessThan(1e-12);
    const lockedNormalOwner = new Uint8Array(velocity.length);
    lockedNormalOwner[3 * first + 1] = 1;
    const wallAndRim = projectMpmJointDivergence3d({ nodeDimensions: dimensions,
      origin: [0, 0, 0], dx: 1, channels: 2, particles: [],
      nodeMass: masses, nodeVelocity: velocity,
      fluidMask: new Uint8Array(2 * 6 ** 3), rimChannelConstraints,
      lockedNormalOwner });
    expect(wallAndRim.velocity[3 * first + 1]).toBeCloseTo(0, 12);
    expect(wallAndRim.velocity[3 * second + 1]).toBeCloseTo(0, 12);
    expect(wallAndRim.residualByKind.tank).toBeLessThan(1e-12);
    expect(wallAndRim.residualByKind.rim).toBeLessThan(1e-12);
    expect(wallAndRim.momentumImpulse[1]).toBeCloseTo(-1, 12);
  });

  it('does not discard an independent rim row behind a tiny locked mass', () => {
    const masses = new Float64Array(2 * 7 ** 3);
    const velocity = new Float64Array(3 * masses.length);
    const first = 2 * node(4, 3, 2), second = first + 1;
    masses[first] = 1e-24; masses[second] = 1;
    velocity[3 * second + 1] = 1;
    const lockedNormalOwner = new Uint8Array(velocity.length);
    lockedNormalOwner[3 * first + 1] = 1;
    const rimChannelConstraints = makeRimChannelConstraints3d({
      nodeDimensions: dimensions, origin: [0, 0, 0], dx: 1, nodeMass: masses,
      walls: { min: [1, 1, 1], max: [3, 3, 3], openTop: true },
    });
    const extremeInput = { nodeDimensions: dimensions,
      origin: [0, 0, 0], dx: 1, channels: 2, particles: [],
      nodeMass: masses, nodeVelocity: velocity,
      fluidMask: new Uint8Array(2 * 6 ** 3), rimChannelConstraints,
      lockedNormalOwner } as const;
    const result = projectMpmJointDivergence3d(extremeInput);
    expect(result.rank).toBe(2);
    expect(result.rankTolerance).toBe(1e-14);
    expect(result.residualByKind.tank).toBeLessThan(1e-10);
    expect(result.residualByKind.rim).toBeLessThan(1e-10);
    expect(result.velocity[3 * second + 1]).toBeCloseTo(0, 10);
    expect(() => projectMpmJointDivergence3d({ ...extremeInput,
      rankTolerance: 1e-10 })).toThrow(/constraints unresolved/);
    const emptyMasses = Float64Array.from(masses);
    emptyMasses[first] = 0;
    expect(() => projectMpmJointDivergence3d({ ...extremeInput,
      nodeMass: emptyMasses,
      rimChannelConstraints: [{ first: 3 * first + 1, second: 3 * second + 1,
        massFirst: 0, massSecond: 1 }] })).toThrow(/Stale rim constraint masses/);
  });
});
