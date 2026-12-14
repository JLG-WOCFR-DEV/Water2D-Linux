import type { StageCaptureSnapshot } from '../liquid/apic/ApicSim3d';

export type DistanceBand = '0-1' | '1-2' | '2-4';
export const DISTANCE_BANDS: readonly DistanceBand[] = ['0-1', '1-2', '2-4'];

export interface RelativeVelocity {
  /** Signed normal component (v_rel · n), m/s (> 0 receding, < 0 approaching). */
  readonly vn: number;
  /** Tangential speed |v_rel - vn * n|, m/s (>= 0). */
  readonly vt: number;
  /** Signed tangential component along an optional reference direction (e.g. +x in dam channel), m/s. */
  readonly vtSigned: number;
}

export interface StageBandStats {
  readonly count: number;
  readonly meanVnMPerS: number;
  readonly meanAbsVnMPerS: number;
  readonly meanVtMPerS: number;
  readonly medianVtMPerS: number;
  readonly meanVtSignedMPerS: number;
}

export interface BandDiagnostic {
  readonly band: DistanceBand;
  readonly witnessCount: number;
  /** Canonical particle indices (first 16 witnesses saved for reproducibility/Opus cross-checks). */
  readonly sampleWitnessIndices: readonly number[];
  readonly preG2p: StageBandStats;
  /** Interpolated faceVel at witness position using ONLY open fluid faces (faceWeight > 0). */
  readonly projectOpen: StageBandStats;
  /** Interpolated faceVel at witness position using ALL valid faces (exact g2p B-spline stencil, includes solid faces). */
  readonly projectAll: StageBandStats;
  /** Particle velocity immediately after g2p (before applyShift). */
  readonly afterG2p: StageBandStats;
  /** Particle velocity immediately after applyShift. */
  readonly afterShift: StageBandStats;
  /** Mean tangential speed drop between projectOpen -> projectAll (m/s and %): isolates stencil drag from solid faces. */
  readonly solidStencilDropVtMPerS: number;
  readonly solidStencilDropVtPct: number;
  /** Mean tangential speed change between preG2p -> afterG2p (m/s and %). */
  readonly g2pDeltaVtMPerS: number;
  /** Mean tangential speed change between afterG2p -> afterShift (m/s). */
  readonly shiftDeltaVtMPerS: number;
  /** Mean position displacement caused by applyShift (cells). */
  readonly meanShiftCells: number;
  /** Penetrations (distance < 0) after g2p and after applyShift among witnesses. */
  readonly penetrationsAfterG2p: number;
  readonly penetrationsAfterShift: number;
}

export interface SolidSurfaceQuery {
  /** Distance from point (in cells) to the solid surface (> 0 outside fluid, < 0 penetrating). */
  readonly distanceCells: (px: number, py: number, pz: number) => number;
  /** Outward unit normal from solid into fluid at point (in cells). */
  readonly normal: (px: number, py: number, pz: number) => readonly [number, number, number];
  /** Solid surface velocity at the contact point, in cells/s (includes omega x r for rotating bodies). */
  readonly solidVelocityCellsPerS: (px: number, py: number, pz: number) => readonly [number, number, number];
  /** Optional unit tangent direction for signed tangential speed (e.g. [1, 0, 0] in dam channel). */
  readonly referenceTangent?: readonly [number, number, number];
  /** Optional spatial filter on particle position (cells), e.g. dam channel front zone. */
  readonly filter?: (px: number, py: number, pz: number) => boolean;
}

export function classifyBand(distanceCells: number): DistanceBand | null {
  if (distanceCells < 0 || distanceCells >= 4) return null;
  if (distanceCells < 1) return '0-1';
  if (distanceCells < 2) return '1-2';
  return '2-4';
}

/** Exact quadratic B-spline weights matching apic3d.wgsl `weights(p)`. */
function quadWeights(coord: number): { base: number; w: [number, number, number] } {
  const cell = Math.floor(coord);
  const f = coord - cell - 0.5;
  return {
    base: cell - 1,
    w: [0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f)],
  };
}

/**
 * Interpolates staggered MAC face velocities at cell-space position `(px, py, pz)` using the exact quadratic B-spline
 * kernel of `apic3d.wgsl`. When `openFacesOnly` is true, closed solid faces (`faceWeight[a] <= 0`) are excluded.
 */
export function interpolateFaceVelAt(
  faceVel: Float32Array,
  faceWeight: Float32Array,
  dims: readonly [number, number, number],
  px: number,
  py: number,
  pz: number,
  openFacesOnly: boolean,
): [number, number, number] {
  const fx = dims[0] + 1;
  const fy = dims[1] + 1;
  const fz = dims[2] + 1;
  const out: [number, number, number] = [0, 0, 0];
  const p = [px, py, pz];

  for (let a = 0; a < 3; a++) {
    const wx = quadWeights(p[0] + (a === 0 ? 0.5 : 0));
    const wy = quadWeights(p[1] + (a === 1 ? 0.5 : 0));
    const wz = quadWeights(p[2] + (a === 2 ? 0.5 : 0));
    let sum = 0;
    let total = 0;
    const bit = 1 << a;
    for (let k = 0; k < 3; k++) {
      const nz = wz.base + k;
      if (nz < 0 || nz >= fz) continue;
      const wk = wz.w[k];
      for (let j = 0; j < 3; j++) {
        const ny = wy.base + j;
        if (ny < 0 || ny >= fy) continue;
        const wjk = wy.w[j] * wk;
        for (let i = 0; i < 3; i++) {
          const nx = wx.base + i;
          if (nx < 0 || nx >= fx) continue;
          const idx = (nx + fx * (ny + fy * nz)) * 4;
          const bits = faceVel[idx + 3] | 0;
          if ((bits & bit) === 0) continue;
          if (openFacesOnly && faceWeight[idx + a] <= 0) continue;
          const w = wx.w[i] * wjk;
          sum += w * faceVel[idx + a];
          total += w;
        }
      }
    }
    if (total > 1e-6) out[a] = sum / total;
  }
  return out;
}

/** Decomposes `v - vSolid` into normal and tangential components (in m/s). */
export function decomposeRelativeVelocity(
  velCellsPerS: readonly [number, number, number],
  solidVelCellsPerS: readonly [number, number, number],
  normal: readonly [number, number, number],
  dxMetres: number,
  referenceTangent?: readonly [number, number, number],
): RelativeVelocity {
  const rx = (velCellsPerS[0] - solidVelCellsPerS[0]) * dxMetres;
  const ry = (velCellsPerS[1] - solidVelCellsPerS[1]) * dxMetres;
  const rz = (velCellsPerS[2] - solidVelCellsPerS[2]) * dxMetres;
  const vn = rx * normal[0] + ry * normal[1] + rz * normal[2];
  const tx = rx - vn * normal[0];
  const ty = ry - vn * normal[1];
  const tz = rz - vn * normal[2];
  const vt = Math.hypot(tx, ty, tz);
  const vtSigned = referenceTangent
    ? tx * referenceTangent[0] + ty * referenceTangent[1] + tz * referenceTangent[2]
    : vt;
  return { vn, vt, vtSigned };
}

/** Planar wall query (e.g. dam channel bottom floor y = lo[1] with outward normal [0, 1, 0]). */
export function makeFloorWallQuery(
  floorYCells: number,
  filter?: (px: number, py: number, pz: number) => boolean,
): SolidSurfaceQuery {
  return {
    distanceCells: (_px, py, _pz) => py - floorYCells,
    normal: () => [0, 1, 0],
    solidVelocityCellsPerS: () => [0, 0, 0],
    referenceTangent: [1, 0, 0],
    filter,
  };
}

/**
 * Rigid sphere body query (center & radius in cells, linear velocity in cells/s, angular velocity in rad/s).
 * Subtracts both translation `vBody` AND rotation `omega x (R * n)` at the surface contact point.
 */
export function makeSphereBodyQuery(
  centerCells: readonly [number, number, number],
  radiusCells: number,
  linearVelCellsPerS: readonly [number, number, number],
  angularVelRadPerS: readonly [number, number, number],
  referenceTangent?: readonly [number, number, number],
): SolidSurfaceQuery {
  return {
    distanceCells: (px, py, pz) =>
      Math.hypot(px - centerCells[0], py - centerCells[1], pz - centerCells[2]) - radiusCells,
    normal: (px, py, pz) => {
      const dx = px - centerCells[0];
      const dy = py - centerCells[1];
      const dz = pz - centerCells[2];
      const len = Math.hypot(dx, dy, dz);
      return len > 1e-8 ? [dx / len, dy / len, dz / len] : [1, 0, 0];
    },
    solidVelocityCellsPerS: (px, py, pz) => {
      const dx = px - centerCells[0];
      const dy = py - centerCells[1];
      const dz = pz - centerCells[2];
      const len = Math.hypot(dx, dy, dz);
      const scale = len > 1e-8 ? radiusCells / len : 0;
      const rx = dx * scale;
      const ry = dy * scale;
      const rz = dz * scale;
      // v_contact = v_body + omega x r (cells/s, since r is in cells and omega is in rad/s)
      const [wx, wy, wz] = angularVelRadPerS;
      return [
        linearVelCellsPerS[0] + (wy * rz - wz * ry),
        linearVelCellsPerS[1] + (wz * rx - wx * rz),
        linearVelCellsPerS[2] + (wx * ry - wy * rx),
      ];
    },
    referenceTangent,
  };
}

function summarize(samples: readonly RelativeVelocity[]): StageBandStats {
  const n = samples.length;
  if (n === 0) {
    return { count: 0, meanVnMPerS: 0, meanAbsVnMPerS: 0, meanVtMPerS: 0, medianVtMPerS: 0, meanVtSignedMPerS: 0 };
  }
  let sumVn = 0;
  let sumAbsVn = 0;
  let sumVt = 0;
  let sumVtSigned = 0;
  const vts = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    sumVn += s.vn;
    sumAbsVn += Math.abs(s.vn);
    sumVt += s.vt;
    sumVtSigned += s.vtSigned;
    vts[i] = s.vt;
  }
  vts.sort();
  const mid = Math.floor(n / 2);
  const medianVtMPerS = n % 2 ? vts[mid] : 0.5 * (vts[mid - 1] + vts[mid]);
  return {
    count: n,
    meanVnMPerS: sumVn / n,
    meanAbsVnMPerS: sumAbsVn / n,
    meanVtMPerS: sumVt / n,
    medianVtMPerS,
    meanVtSignedMPerS: sumVtSigned / n,
  };
}

/**
 * Analyzes a captured substep across `project` (open & all valid faces), `g2p`, and `applyShift`
 * tracking the exact same canonical witness particles per distance band (`0-1`, `1-2`, `2-4` cells).
 */
export function analyzeStageCapture(
  capture: StageCaptureSnapshot,
  query: SolidSurfaceQuery,
  existingWitnesses?: Partial<Record<DistanceBand, readonly number[]>>,
): Record<DistanceBand, BandDiagnostic> {
  const { count, layout, particlesPre, particlesAfterG2p, particlesAfterShift, faceVel, faceWeight } = capture;
  const dx = layout.dxMetres;

  const bands: Record<DistanceBand, number[]> = { '0-1': [], '1-2': [], '2-4': [] };
  if (existingWitnesses) {
    for (const band of DISTANCE_BANDS) {
      bands[band] = [...(existingWitnesses[band] ?? [])];
    }
  } else {
    for (let i = 0; i < count; i++) {
      const o = i * 16;
      const px = particlesPre[o];
      const py = particlesPre[o + 1];
      const pz = particlesPre[o + 2];
      if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) continue;
      if (query.filter && !query.filter(px, py, pz)) continue;
      const band = classifyBand(query.distanceCells(px, py, pz));
      if (band) bands[band].push(i);
    }
  }

  const out = {} as Record<DistanceBand, BandDiagnostic>;
  for (const band of DISTANCE_BANDS) {
    const indices = bands[band];
    const pre: RelativeVelocity[] = [];
    const projOpen: RelativeVelocity[] = [];
    const projAll: RelativeVelocity[] = [];
    const afterG2p: RelativeVelocity[] = [];
    const afterShift: RelativeVelocity[] = [];
    let shiftSum = 0;
    let penG2p = 0;
    let penShift = 0;

    for (const idx of indices) {
      const o = idx * 16;
      const px = particlesPre[o];
      const py = particlesPre[o + 1];
      const pz = particlesPre[o + 2];
      const n = query.normal(px, py, pz);
      const vs = query.solidVelocityCellsPerS(px, py, pz);

      pre.push(
        decomposeRelativeVelocity(
          [particlesPre[o + 4], particlesPre[o + 5], particlesPre[o + 6]],
          vs,
          n,
          dx,
          query.referenceTangent,
        ),
      );
      projOpen.push(
        decomposeRelativeVelocity(
          interpolateFaceVelAt(faceVel, faceWeight, layout.dims, px, py, pz, true),
          vs,
          n,
          dx,
          query.referenceTangent,
        ),
      );
      projAll.push(
        decomposeRelativeVelocity(
          interpolateFaceVelAt(faceVel, faceWeight, layout.dims, px, py, pz, false),
          vs,
          n,
          dx,
          query.referenceTangent,
        ),
      );

      const gx = particlesAfterG2p[o];
      const gy = particlesAfterG2p[o + 1];
      const gz = particlesAfterG2p[o + 2];
      if (query.distanceCells(gx, gy, gz) < 0) penG2p++;
      afterG2p.push(
        decomposeRelativeVelocity(
          [particlesAfterG2p[o + 4], particlesAfterG2p[o + 5], particlesAfterG2p[o + 6]],
          query.solidVelocityCellsPerS(gx, gy, gz),
          query.normal(gx, gy, gz),
          dx,
          query.referenceTangent,
        ),
      );

      const sx = particlesAfterShift[o];
      const sy = particlesAfterShift[o + 1];
      const sz = particlesAfterShift[o + 2];
      if (query.distanceCells(sx, sy, sz) < 0) penShift++;
      shiftSum += Math.hypot(sx - gx, sy - gy, sz - gz);
      afterShift.push(
        decomposeRelativeVelocity(
          [particlesAfterShift[o + 4], particlesAfterShift[o + 5], particlesAfterShift[o + 6]],
          query.solidVelocityCellsPerS(sx, sy, sz),
          query.normal(sx, sy, sz),
          dx,
          query.referenceTangent,
        ),
      );
    }

    const sPre = summarize(pre);
    const sOpen = summarize(projOpen);
    const sAll = summarize(projAll);
    const sG2p = summarize(afterG2p);
    const sShift = summarize(afterShift);
    const dropVt = sOpen.meanVtMPerS - sAll.meanVtMPerS;
    const dropPct = sOpen.meanVtMPerS > 1e-6 ? (dropVt / sOpen.meanVtMPerS) * 100 : 0;

    out[band] = {
      band,
      witnessCount: indices.length,
      sampleWitnessIndices: indices.slice(0, 16),
      preG2p: sPre,
      projectOpen: sOpen,
      projectAll: sAll,
      afterG2p: sG2p,
      afterShift: sShift,
      solidStencilDropVtMPerS: dropVt,
      solidStencilDropVtPct: dropPct,
      g2pDeltaVtMPerS: sG2p.meanVtMPerS - sPre.meanVtMPerS,
      shiftDeltaVtMPerS: sShift.meanVtMPerS - sG2p.meanVtMPerS,
      meanShiftCells: indices.length ? shiftSum / indices.length : 0,
      penetrationsAfterG2p: penG2p,
      penetrationsAfterShift: penShift,
    };
  }
  return out;
}
