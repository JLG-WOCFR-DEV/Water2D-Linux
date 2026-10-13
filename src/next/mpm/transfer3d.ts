import { refusal, success, type Result, type Vec3 } from '../contracts/common';
import type { ParamRegistry } from '../params/registry';
import type { SceneDoc4 } from '../scene-v2/types';
import { packRadialGridForce3d, type RadialGrid3d } from './radialGridForce3d';
import { mpm3dStabilityBound } from './stability3d';

export interface TransferParticle3d {
  readonly positionMetres: Vec3;
  readonly velocityMPerSecond: Vec3;
  readonly massKg: number;
  readonly restVolumeM3: number;
  readonly J: number;
  /** Row-major velocity gradient, s^-1. */
  readonly affine: readonly number[];
  /** Row-major material deformation, dimensionless. */
  readonly deformation: readonly number[];
}
export interface Transfer3dLimits {
  readonly bulkModulusPa: number;
  readonly jBounds: readonly [number, number];
  readonly nodeOccupancyMax: number;
  readonly massMaxKg: number;
  readonly restVolumeMaxM3: number;
  readonly speedMaxMPerSecond: number;
  readonly affineMaxPerSecond: number;
}
export interface PackedTransfer3d {
  readonly particles: Float32Array;
  readonly uniform: ArrayBuffer;
  readonly slots: number;
  readonly stabilityDtSeconds: number;
  readonly massScale: number;
  readonly momentumScale: number;
  readonly maximumMassQuantizationKg: number;
  readonly maximumMomentumQuantizationKgMPerSecond: number;
}
export const TRANSFER_3D_MAX_PARTICLES = 256;
const I32_MAX = 2_147_483_647;

function scaleFor(perNode: number, perContribution: number, occupancy: number): number {
  for (let exponent = 40; exponent >= 0; exponent--) {
    const scale = 2 ** exponent;
    if (perContribution * scale + 1 < 2 ** 23
      && 4 * (perNode * scale + 27 * occupancy) < I32_MAX) return scale;
  }
  throw new RangeError('3D fixed-point atomic capacity exceeded');
}
function determinant3(f: readonly number[]): number {
  return f[0] * (f[4] * f[8] - f[5] * f[7])
    - f[1] * (f[3] * f[8] - f[5] * f[6])
    + f[2] * (f[3] * f[7] - f[4] * f[6]);
}

/** Bounded 3D SI transfer packet compatible with radialGridForce3d node slots. */
export function packTransfer3d(scene: SceneDoc4, registry: ParamRegistry, grid: RadialGrid3d,
  dtSeconds: number, particles: readonly TransferParticle3d[], limits: Transfer3dLimits): Result<PackedTransfer3d> {
  const radial = packRadialGridForce3d(scene, registry, grid, dtSeconds);
  if (!radial.ok) return radial;
  if (!Array.isArray(particles) || !particles.length || particles.length > TRANSFER_3D_MAX_PARTICLES
    || !limits || !Number.isSafeInteger(limits.nodeOccupancyMax) || limits.nodeOccupancyMax < 1
    || limits.nodeOccupancyMax > particles.length || !Array.isArray(limits.jBounds) || limits.jBounds.length !== 2) {
    return refusal('invalid-input', 'Invalid bounded particle/occupancy limits');
  }
  const { bulkModulusPa, massMaxKg, restVolumeMaxM3, speedMaxMPerSecond, affineMaxPerSecond } = limits;
  const [jMin, jMax] = limits.jBounds;
  if (![bulkModulusPa, massMaxKg, restVolumeMaxM3, speedMaxMPerSecond, affineMaxPerSecond, jMin, jMax]
    .every(value => Number.isFinite(Math.fround(value)))
    || bulkModulusPa < 0 || !(Math.fround(massMaxKg) > 0)
    || !(Math.fround(restVolumeMaxM3) > 0) || speedMaxMPerSecond < 0
    || affineMaxPerSecond < 0 || !(Math.fround(jMin) > 0)
    || !(Math.fround(jMin) < Math.fround(jMax))) {
    return refusal('invalid-input', 'Invalid SI solver limits');
  }
  const bulkLimit = Math.fround(bulkModulusPa), massLimit = Math.fround(massMaxKg);
  const volumeLimit = Math.fround(restVolumeMaxM3), speedLimit = Math.fround(speedMaxMPerSecond);
  const affineLimit = Math.fround(affineMaxPerSecond);
  const lowerJ = Math.fround(jMin), upperJ = Math.fround(jMax);
  const stability = mpm3dStabilityBound(scene, grid, particles, limits);
  if (!stability.ok) return stability;
  // The shader executes the f32-encoded value, which can round above a double bound.
  if (Math.fround(dtSeconds) > stability.value.stabilityDtSeconds) {
    return refusal('invalid-input', 'Requested 3D MPM step exceeds the state-derived stability admission');
  }
  const dx = Math.fround(grid.cellSizeMetres);
  const displacement = 1.5 * dx;
  const pressureMax = 4 * Math.fround(dtSeconds) / (dx * dx) * volumeLimit * bulkLimit
    * Math.max(Math.abs(lowerJ - 1), Math.abs(upperJ - 1));
  const momentumPerContribution = massLimit * speedLimit
    + (3 * massLimit * affineLimit + pressureMax) * displacement;
  const massPerNode = limits.nodeOccupancyMax * massLimit;
  const momentumPerNode = limits.nodeOccupancyMax * momentumPerContribution;
  if (![pressureMax, momentumPerContribution, massPerNode, momentumPerNode]
    .every(value => Number.isFinite(Math.fround(value)))) {
    return refusal('budget', '3D fixed-point bound is not representable in f32');
  }
  let massScale: number, momentumScale: number;
  try {
    massScale = scaleFor(massPerNode, massLimit, limits.nodeOccupancyMax);
    momentumScale = scaleFor(momentumPerNode, momentumPerContribution, limits.nodeOccupancyMax);
  } catch { return refusal('budget', '3D fixed-point atomic capacity exceeded'); }
  const packed = new Float32Array(particles.length * 36);
  const world = scene.world.bounds;
  for (const [index, particle] of particles.entries()) {
    if (!particle || !Array.isArray(particle.positionMetres) || particle.positionMetres.length !== 3
      || !Array.isArray(particle.velocityMPerSecond) || particle.velocityMPerSecond.length !== 3
      || !Array.isArray(particle.affine) || particle.affine.length !== 9
      || !Array.isArray(particle.deformation) || particle.deformation.length !== 9) {
      return refusal('invalid-input', `Particle ${index} shape mismatch`);
    }
    const numbers = [...particle.positionMetres, ...particle.velocityMPerSecond, particle.massKg,
      particle.restVolumeM3, particle.J, ...particle.affine, ...particle.deformation];
    if (!numbers.every(value => Number.isFinite(Math.fround(value)))) {
      return refusal('invalid-input', `Particle ${index} has nonfinite f32 state`);
    }
    if (!(Math.fround(particle.massKg) > 0) || Math.fround(particle.massKg) > massLimit
      || Math.fround(particle.massKg) * massScale < 1) {
      return refusal('invalid-input', `Particle ${index} mass exceeds transfer limits`);
    }
    if (!(Math.fround(particle.restVolumeM3) > 0) || Math.fround(particle.restVolumeM3) > volumeLimit) {
      return refusal('invalid-input', `Particle ${index} rest volume exceeds transfer limits`);
    }
    if (!(Math.fround(particle.J) >= lowerJ) || !(Math.fround(particle.J) <= upperJ)) {
      return refusal('invalid-input', `Particle ${index} J exceeds constitutive bounds`);
    }
    if (particle.velocityMPerSecond.some((value: number) => Math.abs(Math.fround(value)) > speedLimit)) {
      return refusal('invalid-input', `Particle ${index} velocity exceeds transfer limit`);
    }
    if (particle.affine.some((value: number) => Math.abs(Math.fround(value)) > affineLimit)) {
      return refusal('invalid-input', `Particle ${index} affine gradient exceeds transfer limit`);
    }
    if (Math.abs(determinant3(particle.deformation) / particle.J - 1) > 1e-4) {
      return refusal('invalid-input', `Particle ${index} deformation/J mismatch`);
    }
    for (let axis = 0; axis < 3; axis++) {
      const coordinate = Math.fround(particle.positionMetres[axis]);
      const relative = Math.fround(Math.fround(coordinate - Math.fround(grid.originMetres[axis])) / Math.fround(dx));
      const base = Math.floor(relative - 0.5);
      if (coordinate < world.min[axis] || coordinate > world.max[axis]
        || base < 0 || base + 2 >= grid.nodeDimensions[axis]) {
        return refusal('invalid-input', `Particle ${index} lacks full 3D stencil/world support`);
      }
    }
    const offset = index * 36;
    packed.set([...particle.positionMetres, 0, ...particle.velocityMPerSecond, 0,
      particle.massKg, particle.restVolumeM3, particle.J, 1], offset);
    for (let row = 0; row < 3; row++) {
      packed.set([...particle.affine.slice(row * 3, row * 3 + 3), 0], offset + 12 + row * 4);
      packed.set([...particle.deformation.slice(row * 3, row * 3 + 3), 0], offset + 24 + row * 4);
    }
  }
  // Seven 16-byte lanes match p2g3d.wgsl.
  const uniform = new ArrayBuffer(112), f = new Float32Array(uniform), u = new Uint32Array(uniform);
  u.set([...grid.nodeDimensions, particles.length], 0);
  f.set([dx, dtSeconds, bulkModulusPa, massScale], 4);
  f.set([momentumScale, ...grid.originMetres], 8);
  f.set([...scene.tank.bounds.min, 0], 12);
  f.set([...scene.tank.bounds.max, 0], 16);
  f.set([jMin, jMax, speedMaxMPerSecond, affineMaxPerSecond], 20);
  u.set([limits.nodeOccupancyMax, scene.world.tankTopBoundary === 'open' ? 1 : 0,
    radial.value.slots, 0], 24);
  return success({ particles: packed, uniform, slots: radial.value.slots,
    stabilityDtSeconds: stability.value.stabilityDtSeconds, massScale, momentumScale,
    maximumMassQuantizationKg: 27 * limits.nodeOccupancyMax / massScale,
    maximumMomentumQuantizationKgMPerSecond: 27 * limits.nodeOccupancyMax / momentumScale });
}
