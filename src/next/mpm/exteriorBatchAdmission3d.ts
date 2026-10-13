import { refusal, success, type Result } from '../contracts/common';
import type { ParamRegistry } from '../params/registry';
import type { SimSnapshotV2 } from '../scene-v2/backend';
import { packExteriorMpm3d } from './exteriorBox3d';
import { restoreExteriorMpm3d, snapshotExteriorMpm3d } from './exteriorSnapshot3d';
import { mpm3dStabilityBound } from './stability3d';

export interface ExteriorBatchAdmission3d {
  readonly preStepStabilityDtSeconds: readonly number[];
  readonly finalStabilityDtSeconds: number;
  readonly finalPacked: Float32Array;
}

/** Post-fence all-or-nothing admission for command-free fixed-slot batches. */
export function admitExteriorBatchCandidates3d(initial: SimSnapshotV2, registry: ParamRegistry,
  dtSeconds: number, candidates: readonly Float32Array[]): Result<ExteriorBatchAdmission3d> {
  if (!Array.isArray(candidates) || candidates.length < 1 || candidates.length > 4
    || !Number.isFinite(dtSeconds) || !(dtSeconds > 0) || Math.fround(dtSeconds) !== dtSeconds
    || !Number.isSafeInteger(initial?.tick + candidates.length)) {
    return refusal('invalid-input', 'Exterior batch needs one to four candidates and an exact f32 timestep');
  }
  const restored = restoreExteriorMpm3d(initial, registry);
  if (!restored.ok) return restored;
  const { scene } = initial;
  const { grid, limits } = restored.value.state;
  const bounds: number[] = [];
  let current = restored.value;
  for (let index = 0; index < candidates.length; index++) {
    const bound = mpm3dStabilityBound(scene, grid, current.particles, limits);
    if (!bound.ok) return bound;
    bounds.push(bound.value.stabilityDtSeconds);
    if (dtSeconds > bound.value.stabilityDtSeconds) {
      return refusal('budget', `Exterior batch step ${index + 1} exceeds its source stability bound`);
    }
    const packet = packExteriorMpm3d(scene, registry, grid, dtSeconds,
      current.particles, limits);
    if (!packet.ok) return packet;
    const packed = candidates[index];
    if (!(packed instanceof Float32Array) || packed.length !== current.packed.length) {
      return refusal('invalid-input', `Exterior batch candidate ${index + 1} has invalid length`);
    }
    for (let slot = 0; slot < initial.liveCount; slot++) {
      const offset = slot * 36;
      if (packed[offset + 8] !== current.packed[offset + 8]
        || packed[offset + 9] !== current.packed[offset + 9]) {
        return refusal('invalid-input', `Exterior batch candidate ${index + 1} changed fixed mass or volume`);
      }
    }
    const snapshot = snapshotExteriorMpm3d({ scene, revision: initial.revision,
      capacity: initial.capacity, completedSeconds: initial.completedSeconds + (index + 1) * dtSeconds,
      tick: initial.tick + index + 1, packed, identities: current.identities,
      state: { ...current.state, debtSeconds: 0 },
      bodyStates: initial.bodyStates, emitterStates: initial.emitterStates }, registry);
    if (!snapshot.ok) return snapshot;
    const next = restoreExteriorMpm3d(snapshot.value, registry);
    if (!next.ok) return next;
    current = next.value;
  }
  const finalBound = mpm3dStabilityBound(scene, grid, current.particles, limits);
  if (!finalBound.ok) return finalBound;
  return success(Object.freeze({ preStepStabilityDtSeconds: Object.freeze(bounds),
    finalStabilityDtSeconds: finalBound.value.stabilityDtSeconds,
    finalPacked: new Float32Array(current.packed) }));
}
