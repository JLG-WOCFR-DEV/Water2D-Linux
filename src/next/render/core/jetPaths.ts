import type { Aabb } from '../../contracts/common';
import type { GravityField, SceneDoc4 } from '../../scene-v2/types';
import { referenceGravityFieldAcceleration } from '../../scene-v2/gravity';
import type { V3 } from './math';

/** 1.2 s of flight, sampled every 50 ms; midpoint integration with two substeps per 1/120 s quantum. */
export const JET_PATH_POINTS = 25;
export interface LitJet {
  readonly nozzleMetres: V3;
  readonly velocityMPerSecond: V3;
  readonly radiusMetres: number;
  readonly intensity: number;
}
export function integrateJetPaths(
  jets: readonly LitJet[],
  gravity: V3,
  fields: readonly GravityField[],
  world: Aabb,
  tank: Aabb,
): Float32Array<ArrayBuffer> {
  // The semantic reference only reads dimension and these two bounds (no solver state or stepping).
  const context = { dimension: 3, world: { bounds: world }, tank: { bounds: tank } } as SceneDoc4;
  const data = new Float32Array((8 + 4 * JET_PATH_POINTS) * 4);
  const acceleration = (p: V3): V3 => {
    const a = [...gravity];
    for (const field of fields) {
      const contribution = referenceGravityFieldAcceleration(field, context, p, 'fluid');
      for (let axis = 0; axis < 3; axis++) a[axis] += contribution[axis];
    }
    return a as unknown as V3;
  };
  for (let j = 0; j < Math.min(jets.length, 4); j++) {
    const jet = jets[j],
      lo = [...jet.nozzleMetres],
      hi = [...jet.nozzleMetres];
    let p: V3 = jet.nozzleMetres,
      v: V3 = jet.velocityMPerSecond,
      stopped = false;
    for (let i = 0; i < JET_PATH_POINTS; i++) {
      data.set([...p, i * 0.05], 32 + (j * JET_PATH_POINTS + i) * 4);
      for (let axis = 0; axis < 3; axis++) {
        lo[axis] = Math.min(lo[axis], p[axis]);
        hi[axis] = Math.max(hi[axis], p[axis]);
      }
      if (i === JET_PATH_POINTS - 1 || stopped) continue;
      for (let sub = 0; sub < 12; sub++) {
        const dt = 1 / 240,
          a = acceleration(p);
        const mid = p.map((x, axis) => x + v[axis] * dt * 0.5) as unknown as V3;
        const nextA = acceleration(mid);
        const next = p.map((x, axis) => x + (v[axis] + a[axis] * dt * 0.5) * dt) as unknown as V3;
        // A tap may stand over the rim: its water comes down from there.
        if (
          next.some((x, axis) => x < tank.min[axis] || x > Math.max(tank.max[axis], jet.nozzleMetres[axis]))
        ) {
          stopped = true;
          break;
        }
        p = next;
        v = v.map((x, axis) => x + nextA[axis] * dt) as unknown as V3;
      }
    }
    data.set([...lo.map((x) => x - 3 * jet.radiusMetres), 0], j * 8);
    data.set([...hi.map((x) => x + 3 * jet.radiusMetres), 0], j * 8 + 4);
  }
  return data;
}
