import { refusal, success, type Result, type Revision } from '../contracts/common';
import type { ParamRegistry } from '../params/registry';
import type { SceneDoc4 } from '../scene-v2/types';
import { packExteriorMpm3d } from './exteriorBox3d';
import { snapshotExteriorMpm3d } from './exteriorSnapshot3d';
import type { SimSnapshotV2 } from '../scene-v2/backend';
import { seedInitialFluidRegions3d } from './initialFluidSeed3d';
import type { RadialGrid3d } from './radialGridForce3d';
import { mpm3dStabilityBound } from './stability3d';
import { TRANSFER_3D_MAX_PARTICLES, type Transfer3dLimits } from './transfer3d';

export interface ExteriorInitialCheckpoint3d {
  readonly snapshot: SimSnapshotV2;
  readonly prescribedMassKg: number;
  readonly representedMassKg: number;
  readonly prescribedVolumeCubicMetres: number;
  readonly representedVolumeCubicMetres: number;
}

/** Build the exact GPU pilot checkpoint from a scene continuum source.
 * This is the fixed-slot single-liquid path; wider capacities and multiple
 * phases require a different solver admission, never silent truncation. */
export function createExteriorInitialCheckpoint3d(scene: SceneDoc4, registry: ParamRegistry,
  options: { readonly targetSpacingMetres: number; readonly grid: RadialGrid3d;
    readonly limits: Transfer3dLimits; readonly revision: Revision }): Result<ExteriorInitialCheckpoint3d> {
  if (!options || !options.grid || !options.limits || !options.revision) {
    return refusal('invalid-input', 'Initial exterior MPM checkpoint needs grid, limits and revision');
  }
  const seeded = seedInitialFluidRegions3d(scene, registry,
    { targetSpacingMetres: options.targetSpacingMetres,
      particleCapacity: TRANSFER_3D_MAX_PARTICLES });
  if (!seeded.ok) return seeded;
  if (scene.bodies.length || scene.emitters.length || scene.dyeZones.length) {
    return refusal('unsupported', 'Current exterior pilot cannot initialize bodies, emitters or dye zones');
  }
  const regionMaterials = new Set(scene.initialFluidRegions!.map(region => region.fluidMaterialId));
  const material = scene.fluidMaterials.find(item => item.id === [...regionMaterials][0]);
  if (regionMaterials.size !== 1 || material?.model !== 'liquid') {
    return refusal('unsupported', 'Current exterior pilot requires one liquid material');
  }
  const stability = mpm3dStabilityBound(scene, options.grid, seeded.value.particles, options.limits);
  if (!stability.ok) return stability;
  const dt = Math.fround(Math.min(0.001, 0.5 * stability.value.stabilityDtSeconds));
  if (!(dt > 0)) return refusal('budget', 'Initial MPM step is not representable');
  const packet = packExteriorMpm3d(scene, registry, options.grid,
    dt, seeded.value.particles, options.limits);
  if (!packet.ok) return packet;
  const rng = scene.seed % 0x1_0000_0000;
  const snapshot = snapshotExteriorMpm3d({ scene, revision: options.revision,
    capacity: seeded.value.particles.length, completedSeconds: 0, tick: 0,
    packed: packet.value.transfer.particles, identities: seeded.value.identities,
    state: { grid: options.grid, limits: options.limits, debtSeconds: 0,
      rngState: [rng], nextParticleId: seeded.value.nextParticleId },
    bodyStates: [], emitterStates: [] }, registry);
  if (!snapshot.ok) return snapshot;
  return success({ snapshot: snapshot.value,
    prescribedMassKg: seeded.value.prescribedMassKg,
    representedMassKg: seeded.value.representedMassKg,
    prescribedVolumeCubicMetres: seeded.value.prescribedVolumeCubicMetres,
    representedVolumeCubicMetres: seeded.value.representedVolumeCubicMetres });
}
