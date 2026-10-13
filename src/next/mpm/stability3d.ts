import { refusal, success, type Result, type Vec3 } from '../contracts/common';
import type { SceneDoc4 } from '../scene-v2/types';
import type { RadialGrid3d } from './radialGridForce3d';
import { RADIAL_GRID_3D_LIMITS } from './radialGridForce3d';
import type { Transfer3dLimits, TransferParticle3d } from './transfer3d';

/** Preparatory explicit-MPM admission, recalculated from the current particle state before each step. */
export interface Mpm3dStability {
  readonly minRestDensityKgPerM3: number;
  readonly soundSpeedBoundMPerSecond: number;
  readonly transportSpeedBoundMPerSecond: number;
  readonly externalAccelerationBoundMPerSecond2: number;
  readonly affineGradientBoundPerSecond: number;
  readonly travelDtSeconds: number;
  readonly isolatedParticleDtSeconds: number;
  readonly deformationDtSeconds: number;
  readonly stabilityDtSeconds: number;
}
export const MPM_3D_CFL_FRACTION = 0.4;
export const MPM_3D_ISOLATED_SAFETY = 0.5;
export const MPM_3D_DEFORMATION_FRACTION = 0.2;
const finite = (value: number) => Number.isFinite(value);
const finitePositive = (value: number) => finite(value) && value > 0;

/**
 * Pressure p = K(1-J) gives c(J) = J sqrt(K/rho0). The isolated-particle
 * restriction uses the quadratic B-spline/3D bound (6*3) for a linear
 * volumetric law. These are admission bounds, not a proof of stability
 * with contact, free surfaces or another constitutive model.
 */
export function mpm3dStabilityBound(scene: SceneDoc4, grid: RadialGrid3d,
  particles: readonly TransferParticle3d[], limits: Transfer3dLimits): Result<Mpm3dStability> {
  const dx = Math.fround(grid?.cellSizeMetres ?? NaN);
  const bulk = Math.fround(limits?.bulkModulusPa ?? NaN);
  const jMin = Math.fround(limits?.jBounds?.[0] ?? NaN);
  const jMax = Math.fround(limits?.jBounds?.[1] ?? NaN);
  if (!scene || !Array.isArray(scene.gravityMPerSecond2) || scene.gravityMPerSecond2.length !== 3
    || !scene.gravityMPerSecond2.every(finite) || !Array.isArray(scene.gravityFields)
    || !finitePositive(dx) || !finite(bulk) || bulk < 0
    || !finitePositive(jMin) || !finitePositive(jMax) || jMin >= jMax
    || !Array.isArray(particles) || !particles.length) {
    return refusal('invalid-input', 'Invalid 3D MPM stability inputs');
  }
  let minRestDensity = Infinity, transportSpeed = 0, maxGradient = 0;
  const supportRadius = 1.5 * Math.sqrt(3) * dx;
  for (const particle of particles) {
    if (!particle || !Array.isArray(particle.velocityMPerSecond) || particle.velocityMPerSecond.length !== 3
      || !particle.velocityMPerSecond.every(finite)
      || !Array.isArray(particle.affine) || particle.affine.length !== 9 || !particle.affine.every(finite)
      || !finitePositive(particle.massKg) || !finitePositive(particle.restVolumeM3)
      || !finitePositive(Math.fround(particle.J))
      || Math.fround(particle.J) < jMin || Math.fround(particle.J) > jMax) {
      return refusal('invalid-input', 'Invalid particle state for 3D stability admission');
    }
    const density = Math.fround(particle.massKg) / Math.fround(particle.restVolumeM3);
    const gradient = Math.hypot(...particle.affine.map(Math.fround));
    const transport = Math.hypot(...particle.velocityMPerSecond.map(Math.fround)) + supportRadius * gradient;
    if (!finitePositive(density) || !finite(gradient) || !finite(transport)) {
      return refusal('invalid-input', 'Unrepresentable density or particle velocity bound');
    }
    minRestDensity = Math.min(minRestDensity, density);
    transportSpeed = Math.max(transportSpeed, transport);
    maxGradient = Math.max(maxGradient, gradient);
  }
  let acceleration = Math.hypot(...scene.gravityMPerSecond2.map(Math.fround));
  for (const field of scene.gravityFields) {
    if (!field || !finite(field.maxAccelerationMPerSecond2) || field.maxAccelerationMPerSecond2 < 0) {
      return refusal('invalid-input', 'Invalid external acceleration bound');
    }
    if (field.enabled && field.affectFluid) acceleration += Math.fround(field.maxAccelerationMPerSecond2);
  }
  const soundSpeed = jMax * Math.sqrt(bulk / minRestDensity);
  const speed = transportSpeed + soundSpeed;
  const travel = MPM_3D_CFL_FRACTION * dx;
  const travelDt = speed === 0 && acceleration === 0 ? Infinity
    : acceleration === 0 ? travel / speed
      : 2 * travel / (speed + Math.sqrt(speed * speed + 2 * acceleration * travel));
  const isolatedDt = bulk === 0 ? Infinity
    : MPM_3D_ISOLATED_SAFETY * dx / jMax * Math.sqrt(minRestDensity / (18 * bulk));
  const deformationDt = maxGradient === 0 ? Infinity : MPM_3D_DEFORMATION_FRACTION / maxGradient;
  const stabilityDt = Math.min(RADIAL_GRID_3D_LIMITS.maxDtSeconds, travelDt, isolatedDt, deformationDt);
  if (!finite(acceleration) || acceleration < 0
    || !finite(soundSpeed) || !finite(transportSpeed) || !finitePositive(stabilityDt)
    || !(Math.fround(stabilityDt) > 0)) {
    return refusal('budget', '3D MPM stability bound cannot be represented');
  }
  return success(Object.freeze({ minRestDensityKgPerM3: minRestDensity,
    soundSpeedBoundMPerSecond: soundSpeed, transportSpeedBoundMPerSecond: transportSpeed,
    externalAccelerationBoundMPerSecond2: acceleration, affineGradientBoundPerSecond: maxGradient,
    travelDtSeconds: travelDt, isolatedParticleDtSeconds: isolatedDt,
    deformationDtSeconds: deformationDt, stabilityDtSeconds: stabilityDt }));
}

/** Lower timestep bound for a fixed-mass batch whose intermediate candidates are admitted after its fence. */
export function mpm3dFixedSlotBatchBound(scene: SceneDoc4, grid: RadialGrid3d,
  particles: readonly TransferParticle3d[], limits: Transfer3dLimits): Result<Mpm3dStability> {
  if (!limits || !Number.isFinite(Math.fround(limits.speedMaxMPerSecond))
    || !Number.isFinite(Math.fround(limits.affineMaxPerSecond))
    || limits.speedMaxMPerSecond < 0 || limits.affineMaxPerSecond < 0) {
    return refusal('invalid-input', 'Fixed-slot batch needs finite speed and affine limits');
  }
  if (!Array.isArray(particles) || particles.length === 0) {
    return refusal('invalid-input', 'Fixed-slot batch needs particles with fixed masses and volumes');
  }
  const speed = Math.fround(limits.speedMaxMPerSecond);
  const affine = Math.fround(limits.affineMaxPerSecond);
  const worst = particles.map(particle => ({ ...particle,
    velocityMPerSecond: [speed, speed, speed] as Vec3,
    affine: Array(9).fill(affine) }));
  return mpm3dStabilityBound(scene, grid, worst, limits);
}
