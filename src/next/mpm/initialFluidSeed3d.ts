import { refusal, success, type Result, type Vec3 } from '../contracts/common';
import type { ParamRegistry } from '../params/registry';
import { validateSceneDoc4 } from '../scene-v2/codec';
import type { SceneDoc4 } from '../scene-v2/types';
import type { ExteriorParticleIdentity3d } from './exteriorSnapshot3d';
import type { TransferParticle3d } from './transfer3d';

export interface InitialFluidSeed3d {
  readonly particles: readonly TransferParticle3d[];
  readonly identities: readonly ExteriorParticleIdentity3d[];
  readonly nextParticleId: number;
  /** Totals of the actual f32 particle values sent to the GPU. */
  readonly representedVolumeCubicMetres: number;
  readonly representedMassKg: number;
  /** Analytical continuum totals from the scene, independent of resolution. */
  readonly prescribedVolumeCubicMetres: number;
  readonly prescribedMassKg: number;
}

const MAX_SEED_PARTICLES = 1_000_000;
const relativeError = (actual: number, expected: number): number =>
  Math.abs(actual - expected) / Math.max(Number.MIN_VALUE, Math.abs(expected));

/** Deterministic box quadrature for the scene's initial continuum fluid.
 * The backend chooses resolution; every sample receives its cell's physical
 * volume and the referenced material density. This does not clip solids or
 * establish a solver grid, so init must still admit collisions and capacity. */
export function seedInitialFluidRegions3d(scene: SceneDoc4, registry: ParamRegistry,
  options: { readonly targetSpacingMetres: number; readonly particleCapacity: number }): Result<InitialFluidSeed3d> {
  if (!options || !Number.isFinite(options.targetSpacingMetres)
    || !(Math.fround(options.targetSpacingMetres) > 0)
    || !Number.isSafeInteger(options.particleCapacity) || options.particleCapacity < 1
    || options.particleCapacity > MAX_SEED_PARTICLES) {
    return refusal('invalid-input', 'Initial fluid seed needs finite spacing and bounded capacity');
  }
  const checked = validateSceneDoc4(scene, registry);
  if (!checked.ok) return checked;
  const source = checked.value;
  if (source.dimension !== 3 || !source.initialFluidRegions?.length) {
    return refusal('unsupported', '3D initial fluid regions are required');
  }
  if (source.waterState !== null) {
    return refusal('unsupported', 'Approximate water attachment requires its decoder; it cannot be replaced by initial regions');
  }
  const particles: TransferParticle3d[] = [];
  const identities: ExteriorParticleIdentity3d[] = [];
  let prescribedVolumeCubicMetres = 0, prescribedMassKg = 0;
  let representedVolumeCubicMetres = 0, representedMassKg = 0;
  for (const region of source.initialFluidRegions) {
    const extent = region.bounds.min.map((minimum, axis) => region.bounds.max[axis] - minimum);
    const dimensions = extent.map(length => Math.ceil(length / options.targetSpacingMetres));
    if (dimensions.some(value => !Number.isSafeInteger(value) || value < 1
      || value > options.particleCapacity)) return refusal('budget', `Initial fluid region ${region.id} exceeds capacity`);
    const count = dimensions.reduce((total, size) => total * size, 1);
    if (!Number.isSafeInteger(count) || count > options.particleCapacity - particles.length) {
      return refusal('budget', `Initial fluid region ${region.id} exceeds capacity`);
    }
    const volume = extent.reduce((product, length) => product * length, 1);
    const material = source.fluidMaterials.findIndex(item => item.id === region.fluidMaterialId);
    const density = source.fluidMaterials[material].densityKgPerM3;
    const cellVolume = Math.fround(volume / count);
    const cellMass = Math.fround(cellVolume * density);
    const velocity = region.velocityMPerSecond.map(Math.fround) as unknown as Vec3;
    const dye = Math.fround(region.dyeConcentration);
    const color = region.colorLinear.map(Math.fround) as unknown as ExteriorParticleIdentity3d['colorLinear'];
    if (!Number.isFinite(volume) || !(volume > 0) || !Number.isFinite(volume * density)
      || !(cellVolume > 0) || !Number.isFinite(cellVolume)
      || !(cellMass > 0) || !Number.isFinite(cellMass)
      || velocity.some(value => !Number.isFinite(value))
      || relativeError(count * cellVolume, volume) > 1e-6
      || relativeError(count * cellMass, volume * density) > 1e-6) {
      return refusal('invalid-input', `Initial fluid region ${region.id} is not representable in f32`);
    }
    const [nx, ny, nz] = dimensions;
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const cell = [x, y, z];
      const position = cell.map((index, axis) => Math.fround(region.bounds.min[axis]
        + (index + 0.5) * extent[axis] / dimensions[axis])) as unknown as Vec3;
      if (position.some((value, axis) => !Number.isFinite(value)
        || value < region.bounds.min[axis] || value > region.bounds.max[axis])) {
        return refusal('invalid-input', `Initial fluid region ${region.id} has unrepresentable positions`);
      }
      particles.push({ positionMetres: position, velocityMPerSecond: [...velocity] as Vec3,
        massKg: cellMass, restVolumeM3: cellVolume, J: 1,
        affine: [0, 0, 0, 0, 0, 0, 0, 0, 0],
        deformation: [1, 0, 0, 0, 1, 0, 0, 0, 1] });
      identities.push({ id: particles.length, material, dye, colorLinear: [...color] as ExteriorParticleIdentity3d['colorLinear'] });
    }
    prescribedVolumeCubicMetres += volume;
    prescribedMassKg += volume * density;
    representedVolumeCubicMetres += count * cellVolume;
    representedMassKg += count * cellMass;
  }
  if (!Number.isFinite(prescribedVolumeCubicMetres) || !Number.isFinite(prescribedMassKg)
    || relativeError(representedVolumeCubicMetres, prescribedVolumeCubicMetres) > 1e-6
    || relativeError(representedMassKg, prescribedMassKg) > 1e-6) {
    return refusal('invalid-input', 'Initial fluid totals are not representable in f32');
  }
  return success({ particles, identities, nextParticleId: particles.length + 1,
    representedVolumeCubicMetres, representedMassKg,
    prescribedVolumeCubicMetres, prescribedMassKg });
}
