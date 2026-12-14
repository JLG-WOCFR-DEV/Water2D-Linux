import type { Aabb, Vec3 } from '../../contracts/common';
import type { Collider } from '../../contracts/scene';
import { params as defaultParams } from '../../params';
import type { ParamRegistry } from '../../params/registry';
import { validateSceneDoc4 } from '../../scene-v2/codec';
import type { SceneDoc4 } from '../../scene-v2/types';
import vasesTemplate from '../../content/scenes/vases-communicants.json';
import {
  fixedDistance,
  fixedFluidVolume,
  fixedGeometry,
  MAX_FIXED_BOXES,
  type FixedBox,
} from './fixedObstacles';
import { apicLayout, DEFAULT_TIER, toCells, type ApicLayout, type ApicTier } from './layout';
import { particleLitres } from './materials';
import { SNAPSHOT_PARTICLE_STRIDE_BYTES } from './particleLayout';

export interface CircuitBoxDraft {
  readonly id: string;
  /** Axis-aligned box in SI metres (tank frame). */
  readonly bounds: Aabb;
}

export interface CircuitCompartmentDraft {
  readonly id: string;
  /** Compartment footprint in SI metres (tank frame). */
  readonly bounds: Aabb;
  /** Initial water height in SI metres above `tank.min[1]` (0 = dry). */
  readonly waterHeightMetres: number;
}

export interface CircuitOpeningSpec {
  /** Normal axis of the partition plane (0 = X, 1 = Y, 2 = Z). */
  readonly axis: 0 | 1 | 2;
  /** Plane position along `axis` in SI metres. */
  readonly planeMetres: number;
  /** Opening aperture window in SI metres (used for connectivity and transfer segment intersection). */
  readonly bounds: Aabb;
}

export interface CircuitDraft {
  readonly id?: string;
  readonly title?: string;
  readonly seed?: number;
  /** Defaults to the `vases-communicants` tank bounds `[-0.16, 0, -0.064] .. [0.16, 0.24, 0.064]`. */
  readonly tankBounds?: Aabb;
  readonly boxes: readonly CircuitBoxDraft[];
  readonly compartments: readonly CircuitCompartmentDraft[];
  readonly opening?: CircuitOpeningSpec;
  readonly emitters?: SceneDoc4['emitters'];
  readonly drains?: SceneDoc4['drains'];
}

export interface LockDraftOptions {
  readonly id?: string;
  readonly title?: string;
  readonly tankBounds?: Aabb;
  /** Partition centre along X (metres), default 0. */
  readonly partitionXMetres?: number;
  /** Partition full thickness along X (metres), default 0.016 (2 cells on default vases grid). */
  readonly partitionThicknessMetres?: number;
  /** Opening bottom height above tank floor (metres), default 0. */
  readonly openingBottomMetres?: number;
  /** Opening vertical height (metres), default 0.032. */
  readonly openingHeightMetres?: number;
  /** Opening depth along Z (metres); omit or >= tank depth to span the full depth. */
  readonly openingDepthMetres?: number;
  readonly leftLevelMetres: number;
  readonly rightLevelMetres: number;
}

export type CircuitRefusalCode =
  | 'too-many-boxes'
  | 'thin-wall'
  | 'invalid-bounds'
  | 'non-axis-aligned'
  | 'blocked-passage'
  | 'blocked-emitter'
  | 'blocked-drain'
  | 'oscillation'
  | 'layout'
  | 'schema';

export interface CircuitPieceRefusal {
  readonly pieceId: string;
  readonly code: CircuitRefusalCode;
  readonly detail: string;
}

export interface SnappedCircuitPiece {
  readonly id: string;
  readonly boundsMetres: Aabb;
  readonly cellMin: readonly [number, number, number];
  readonly cellMax: readonly [number, number, number];
  readonly sizeCells: readonly [number, number, number];
}

export interface CompartmentReport {
  readonly id: string;
  readonly initialWaterLitres: number;
  readonly openCells: number;
}

export interface OscillationPair {
  readonly first: { readonly dxMetres: number; readonly dims: readonly [number, number, number] };
  readonly second: { readonly dxMetres: number; readonly dims: readonly [number, number, number] };
}

export interface CircuitValidationReport {
  readonly ok: boolean;
  readonly scene: SceneDoc4 | null;
  readonly layout: ApicLayout | null;
  readonly pieces: readonly SnappedCircuitPiece[];
  readonly refusals: readonly CircuitPieceRefusal[];
  readonly compartments: readonly CompartmentReport[];
  readonly passageResolved: boolean;
  readonly passageOpenCells: number;
  readonly freeFluidVolumeLitres: number;
  readonly oscillation?: OscillationPair;
}

export interface TransferFlowReport {
  readonly durationSeconds: number;
  readonly particleLitres: number;
  /** Clean crossings from negative side to positive side whose segment intersects the opening window. */
  readonly forwardCount: number;
  /** Clean crossings from positive side to negative side whose segment intersects the opening window. */
  readonly backwardCount: number;
  readonly netCount: number;
  /** Crossings whose segment missed the opening window (e.g. over the top or corner clip). */
  readonly ambiguousForwardCount: number;
  readonly ambiguousBackwardCount: number;
  /** Isolated pump teleports / recirculation jumps exceeding `maxPhysicalStepMetres`. */
  readonly recirculationForwardCount: number;
  readonly recirculationBackwardCount: number;
  readonly forwardLitresPerSecond: number;
  readonly backwardLitresPerSecond: number;
  readonly netFlowLitresPerSecond: number;
  readonly transferVolumeLitres: number;
  readonly compartmentVolumeDeltaLitres: number;
  readonly compartmentVolumeFlowLitresPerSecond: number;
  /** Difference between compartment volume change and sum of all classified crossings (0 when particle count conserved). */
  readonly volumeCheckDiscrepancyLitres: number;
}

const MAX_SNAP_ITERATIONS = 10;
const HALF_EXTENT_EPS = 1e-4; // 1e-4 * dx ensures snapped 2-cell walls pass strict `half >= 1` in fixedBoxes

const cloneBaseScene = (): SceneDoc4 => structuredClone(vasesTemplate) as unknown as SceneDoc4;

function isValidAabb(box: Aabb): boolean {
  return (
    box.min.length === 3 &&
    box.max.length === 3 &&
    [...box.min, ...box.max].every(Number.isFinite) &&
    [0, 1, 2].every((a) => box.min[a] < box.max[a])
  );
}

function intersectAabb(a: Aabb, b: Aabb): Aabb | null {
  const min = [0, 1, 2].map((i) => Math.max(a.min[i], b.min[i])) as unknown as Vec3;
  const max = [0, 1, 2].map((i) => Math.min(a.max[i], b.max[i])) as unknown as Vec3;
  return min.every((v, i) => v < max[i] - 1e-12) ? { min, max } : null;
}

function isAxisAlignedOrientation(q: readonly [number, number, number, number]): boolean {
  const [x, y, z, w] = q;
  if (![x, y, z, w].every(Number.isFinite) || Math.abs(Math.hypot(x, y, z, w) - 1) > 1e-4) return false;
  const m = [
    [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
    [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
    [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
  ];
  return m.every((row) => row.every((v) => Math.abs(v) < 1e-4 || Math.abs(Math.abs(v) - 1) < 1e-4));
}

function colliderToAabb(c: Collider): Aabb | null {
  if (c.shape.kind !== 'box' || !isAxisAlignedOrientation(c.transform.orientation)) return null;
  const [x, y, z, w] = c.transform.orientation;
  const axes = [
    [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
    [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
    [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
  ];
  const localHalf = c.shape.halfExtentMetres.map((v, i) => Math.abs(v * c.transform.scale[i]));
  const worldHalf = [0, 1, 2].map(
    (a) =>
      Math.abs(axes[0][a]) * localHalf[0] +
      Math.abs(axes[1][a]) * localHalf[1] +
      Math.abs(axes[2][a]) * localHalf[2],
  );
  return {
    min: c.transform.position.map((v, a) => v - worldHalf[a]) as unknown as Vec3,
    max: c.transform.position.map((v, a) => v + worldHalf[a]) as unknown as Vec3,
  };
}

function aabbToCollider(id: string, bounds: Aabb, dx: number): Collider {
  const eps = dx * HALF_EXTENT_EPS;
  return {
    id,
    shape: {
      kind: 'box',
      halfExtentMetres: [
        (bounds.max[0] - bounds.min[0]) / 2 + eps,
        (bounds.max[1] - bounds.min[1]) / 2 + eps,
        (bounds.max[2] - bounds.min[2]) / 2 + eps,
      ],
    },
    transform: {
      position: [
        (bounds.min[0] + bounds.max[0]) / 2,
        (bounds.min[1] + bounds.max[1]) / 2,
        (bounds.min[2] + bounds.max[2]) / 2,
      ],
      orientation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    },
    friction: 0,
  };
}

/**
 * Builds a canonical 2-compartment sluice/lock draft starting from `vases-communicants.json`.
 * All coordinates are SI metres in the tank frame.
 */
export function buildLockDraft(options: LockDraftOptions): CircuitDraft {
  const base = cloneBaseScene();
  const tank = options.tankBounds ?? base.tank.bounds;
  const px = options.partitionXMetres ?? 0;
  const halfT = (options.partitionThicknessMetres ?? 0.016) / 2;
  const openBot = tank.min[1] + (options.openingBottomMetres ?? 0);
  const openTop = openBot + (options.openingHeightMetres ?? 0.032);
  const tankDepth = tank.max[2] - tank.min[2];
  const openDepth = options.openingDepthMetres ?? tankDepth;
  const zMid = (tank.min[2] + tank.max[2]) / 2;
  const openZMin = Math.max(tank.min[2], zMid - openDepth / 2);
  const openZMax = Math.min(tank.max[2], zMid + openDepth / 2);

  const boxes: CircuitBoxDraft[] = [];
  if (openZMin > tank.min[2] + 1e-6) {
    boxes.push({
      id: 'cloison-arriere',
      bounds: { min: [px - halfT, tank.min[1], tank.min[2]], max: [px + halfT, tank.max[1], openZMin] },
    });
  }
  if (openZMax < tank.max[2] - 1e-6) {
    boxes.push({
      id: 'cloison-avant',
      bounds: { min: [px - halfT, tank.min[1], openZMax], max: [px + halfT, tank.max[1], tank.max[2]] },
    });
  }
  if (openBot > tank.min[1] + 1e-6) {
    boxes.push({
      id: 'cloison-seuil',
      bounds: { min: [px - halfT, tank.min[1], openZMin], max: [px + halfT, openBot, openZMax] },
    });
  }
  if (openTop < tank.max[1] - 1e-6) {
    boxes.push({
      id: 'cloison-linteau',
      bounds: { min: [px - halfT, openTop, openZMin], max: [px + halfT, tank.max[1], openZMax] },
    });
  }

  return {
    id: options.id ?? 'ecluse-circuit',
    title: options.title ?? 'Écluse à deux compartiments',
    tankBounds: tank,
    boxes,
    compartments: [
      {
        id: 'gauche',
        bounds: { min: [tank.min[0], tank.min[1], tank.min[2]], max: [px, tank.max[1], tank.max[2]] },
        waterHeightMetres: options.leftLevelMetres,
      },
      {
        id: 'droite',
        bounds: { min: [px, tank.min[1], tank.min[2]], max: [tank.max[0], tank.max[1], tank.max[2]] },
        waterHeightMetres: options.rightLevelMetres,
      },
    ],
    opening: {
      axis: 0,
      planeMetres: px,
      bounds: { min: [px - halfT, openBot, openZMin], max: [px + halfT, openTop, openZMax] },
    },
  };
}

function buildCandidateScene(draft: CircuitDraft): SceneDoc4 {
  const base = cloneBaseScene();
  const tank = draft.tankBounds ? structuredClone(draft.tankBounds) : base.tank.bounds;
  const waterRegions: NonNullable<SceneDoc4['initialFluidRegions']>[number][] = [];
  for (const comp of draft.compartments) {
    const h = Math.max(0, comp.waterHeightMetres);
    if (h <= 0) continue;
    const clipped = intersectAabb(
      {
        min: [comp.bounds.min[0], tank.min[1], comp.bounds.min[2]],
        max: [comp.bounds.max[0], Math.min(tank.max[1], tank.min[1] + h), comp.bounds.max[2]],
      },
      tank,
    );
    if (!clipped) continue;
    waterRegions.push({
      id: `eau-${comp.id}`,
      bounds: clipped,
      fluidMaterialId: 'eau',
      velocityMPerSecond: [0, 0, 0],
      dyeConcentration: 0,
      colorLinear: [0, 0, 0, 0],
    });
  }
  return {
    ...base,
    id: draft.id ?? 'ecluse-circuit',
    title: draft.title ?? 'Circuit',
    seed: draft.seed ?? base.seed,
    tank: { ...base.tank, bounds: tank },
    world: { ...base.world, bounds: structuredClone(tank) },
    colliders: [],
    emitters: draft.emitters ? structuredClone(draft.emitters) : [],
    drains: draft.drains ? structuredClone(draft.drains) : [],
    initialFluidRegions: waterRegions,
  };
}

function snapBoxToLayout(
  box: CircuitBoxDraft,
  layout: ApicLayout,
): { snapped: SnappedCircuitPiece; thinAxes: number[] } {
  const dx = layout.dxMetres;
  const origin = layout.originMetres;
  const cMin = [0, 1, 2].map((a) => Math.round((box.bounds.min[a] - origin[a]) / dx)) as [number, number, number];
  const cMax = [0, 1, 2].map((a) => Math.round((box.bounds.max[a] - origin[a]) / dx)) as [number, number, number];
  const sizeCells = [cMax[0] - cMin[0], cMax[1] - cMin[1], cMax[2] - cMin[2]] as const;
  const thinAxes = [0, 1, 2].filter((a) => sizeCells[a] < 2);
  const boundsMetres: Aabb = {
    min: [origin[0] + cMin[0] * dx, origin[1] + cMin[1] * dx, origin[2] + cMin[2] * dx],
    max: [origin[0] + cMax[0] * dx, origin[1] + cMax[1] * dx, origin[2] + cMax[2] * dx],
  };
  return {
    snapped: { id: box.id, boundsMetres, cellMin: cMin, cellMax: cMax, sizeCells },
    thinAxes,
  };
}

/** 6-neighbour BFS on interior open cells verifying connectivity between two compartments. */
function checkPassageAndOpenCells(
  layout: ApicLayout,
  boxes: readonly FixedBox[],
  compartments: readonly CircuitCompartmentDraft[],
  opening?: CircuitOpeningSpec,
): { passageResolved: boolean; passageOpenCells: number; openCellsByCompartment: number[] } {
  const [nx, ny, nz] = layout.dims;
  const x0 = Math.ceil(layout.lo[0]);
  const x1 = Math.floor(layout.hi[0]);
  const y0 = Math.ceil(layout.lo[1]);
  const y1 = Math.floor(layout.hi[1]);
  const z0 = Math.ceil(layout.lo[2]);
  const z1 = Math.floor(layout.hi[2]);
  const total = nx * ny * nz;
  const open = new Uint8Array(total);
  const idx = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  const dx = layout.dxMetres;
  const origin = layout.originMetres;

  const openCellsByCompartment = compartments.map(() => 0);
  let passageOpenCells = 0;

  for (let z = z0; z < z1; z++) {
    const mz = origin[2] + (z + 0.5) * dx;
    for (let y = y0; y < y1; y++) {
      const my = origin[1] + (y + 0.5) * dx;
      for (let x = x0; x < x1; x++) {
        const mx = origin[0] + (x + 0.5) * dx;
        if (fixedDistance(boxes, [x + 0.5, y + 0.5, z + 0.5]) <= 0) continue;
        open[idx(x, y, z)] = 1;
        for (let c = 0; c < compartments.length; c++) {
          const b = compartments[c].bounds;
          if (mx >= b.min[0] && mx <= b.max[0] && my >= b.min[1] && my <= b.max[1] && mz >= b.min[2] && mz <= b.max[2]) {
            openCellsByCompartment[c]++;
          }
        }
        if (opening) {
          const ob = opening.bounds;
          const inWindow = [0, 1, 2].every((a) => {
            const m = a === 0 ? mx : a === 1 ? my : mz;
            return a === opening.axis
              ? Math.abs(m - opening.planeMetres) <= Math.max((ob.max[a] - ob.min[a]) / 2, dx)
              : m >= ob.min[a] && m <= ob.max[a];
          });
          if (inWindow) passageOpenCells++;
        }
      }
    }
  }

  if (compartments.length < 2) {
    return { passageResolved: true, passageOpenCells, openCellsByCompartment };
  }

  // BFS from all open cells in compartment 0 to any open cell in compartment 1.
  const c0 = compartments[0].bounds;
  const c1 = compartments[1].bounds;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  for (let z = z0; z < z1; z++) {
    const mz = origin[2] + (z + 0.5) * dx;
    for (let y = y0; y < y1; y++) {
      const my = origin[1] + (y + 0.5) * dx;
      for (let x = x0; x < x1; x++) {
        const mx = origin[0] + (x + 0.5) * dx;
        const id = idx(x, y, z);
        if (!open[id]) continue;
        if (mx >= c0.min[0] && mx <= c0.max[0] && my >= c0.min[1] && my <= c0.max[1] && mz >= c0.min[2] && mz <= c0.max[2]) {
          visited[id] = 1;
          queue[tail++] = id;
        }
      }
    }
  }

  let reached = false;
  const dirs = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ] as const;

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % nx;
    const cy = Math.floor(cur / nx) % ny;
    const cz = Math.floor(cur / (nx * ny));
    const mx = origin[0] + (cx + 0.5) * dx;
    const my = origin[1] + (cy + 0.5) * dx;
    const mz = origin[2] + (cz + 0.5) * dx;
    if (mx >= c1.min[0] && mx <= c1.max[0] && my >= c1.min[1] && my <= c1.max[1] && mz >= c1.min[2] && mz <= c1.max[2]) {
      reached = true;
      break;
    }
    for (const [ox, oy, oz] of dirs) {
      const nx2 = cx + ox;
      const ny2 = cy + oy;
      const nz2 = cz + oz;
      if (nx2 < x0 || nx2 >= x1 || ny2 < y0 || ny2 >= y1 || nz2 < z0 || nz2 >= z1) continue;
      const nid = idx(nx2, ny2, nz2);
      if (!open[nid] || visited[nid]) continue;
      visited[nid] = 1;
      queue[tail++] = nid;
    }
  }

  return {
    passageResolved: reached && (!opening || passageOpenCells > 0),
    passageOpenCells,
    openCellsByCompartment,
  };
}

function checkEmittersAndDrains(
  scene: SceneDoc4,
  layout: ApicLayout,
  boxes: readonly FixedBox[],
): CircuitPieceRefusal[] {
  const out: CircuitPieceRefusal[] = [];
  const tank = scene.tank.bounds;
  const dx = layout.dxMetres;
  for (const emitter of scene.emitters) {
    if (!emitter.enabled || emitter.massKgPerSecond <= 0) continue;
    const center = emitter.bounds.min.map((v, a) => (v + emitter.bounds.max[a]) / 2) as unknown as Vec3;
    const inside = [0, 1, 2].every((a) => center[a] > tank.min[a] + dx && center[a] < tank.max[a] - dx);
    const clear = fixedDistance(boxes, toCells(layout, center)) >= 0.5;
    if (!inside || !clear) {
      out.push({
        pieceId: emitter.id,
        code: 'blocked-emitter',
        detail: !inside
          ? `Emitter ${emitter.id} must stay more than 1 cell (${(dx * 1000).toFixed(1)} mm) inside tank walls`
          : `Emitter ${emitter.id} overlaps or is blocked by a fixed wall`,
      });
    }
  }
  for (const drain of scene.drains) {
    if (!drain.enabled) continue;
    const center = drain.bounds.min.map((v, a) => (v + drain.bounds.max[a]) / 2) as unknown as Vec3;
    const inside = [0, 1, 2].every((a) => center[a] >= tank.min[a] && center[a] <= tank.max[a]);
    const clear = fixedDistance(boxes, toCells(layout, center)) >= 0.5;
    if (!inside || !clear) {
      out.push({
        pieceId: drain.id,
        code: 'blocked-drain',
        detail: `Drain ${drain.id} is outside the tank or obstructed by a fixed wall`,
      });
    }
  }
  return out;
}

/**
 * Common N6 validator used by both the P7 circuit editor and scene import.
 * Snaps axis-aligned boxes onto grid planes (`originMetres + k * dx`), enforces <= 8 boxes and >= 2 dx thickness,
 * iterates layout against free fluid volume (detecting plane oscillation), checks passage connectivity & emitter/drain
 * clearance, and reports per-compartment free water volumes.
 */
export function validateCircuitDraft(
  draft: CircuitDraft,
  tier: ApicTier = DEFAULT_TIER,
  registry: ParamRegistry = defaultParams,
): CircuitValidationReport {
  const refusals: CircuitPieceRefusal[] = [];
  if (draft.boxes.length > MAX_FIXED_BOXES) {
    for (let i = MAX_FIXED_BOXES; i < draft.boxes.length; i++) {
      refusals.push({
        pieceId: draft.boxes[i].id,
        code: 'too-many-boxes',
        detail: `At most ${MAX_FIXED_BOXES} fixed boxes are supported`,
      });
    }
  }
  for (const box of draft.boxes) {
    if (!isValidAabb(box.bounds)) {
      refusals.push({
        pieceId: box.id,
        code: 'invalid-bounds',
        detail: `Box ${box.id} must have finite bounds with min < max on all axes`,
      });
    }
  }

  const baseScene = buildCandidateScene(draft);
  const initialLayout = apicLayout(baseScene, tier);
  if (!initialLayout.ok) {
    refusals.push({ pieceId: 'scene', code: 'layout', detail: initialLayout.detail });
    return {
      ok: false,
      scene: null,
      layout: null,
      pieces: [],
      refusals,
      compartments: [],
      passageResolved: false,
      passageOpenCells: 0,
      freeFluidVolumeLitres: 0,
    };
  }

  const validBoxes = draft.boxes.slice(0, MAX_FIXED_BOXES).filter((b) => isValidAabb(b.bounds));
  let layout = initialLayout.value;
  let snappedPieces: SnappedCircuitPiece[] = [];
  let candidateScene: SceneDoc4 = baseScene;
  let fixedBoxesResolved: readonly FixedBox[] = [];
  let freeVolumeM3 = 0;

  const seenStates = new Map<string, { readonly dxMetres: number; readonly dims: readonly [number, number, number] }>();
  let converged = false;
  let oscillation: OscillationPair | undefined;

  for (let iter = 0; iter < MAX_SNAP_ITERATIONS; iter++) {
    const snappedAll = validBoxes.map((b) => snapBoxToLayout(b, layout));
    snappedPieces = snappedAll.map((s) => s.snapped);
    const key = snappedPieces
      .map((p) => `${p.cellMin.join(',')}:${p.cellMax.join(',')}`)
      .join('|');
    const dimsSnapshot: [number, number, number] = [layout.dims[0], layout.dims[1], layout.dims[2]];

    candidateScene = {
      ...baseScene,
      colliders: snappedPieces.map((p) => aabbToCollider(p.id, p.boundsMetres, layout.dxMetres)),
    };
    const geom = fixedGeometry(candidateScene, layout, false);
    if (!geom.ok) {
      refusals.push({ pieceId: 'scene', code: 'layout', detail: geom.detail });
      break;
    }
    fixedBoxesResolved = geom.value;
    freeVolumeM3 = fixedBoxesResolved.length
      ? fixedFluidVolume(candidateScene, fixedBoxesResolved, layout)
      : (candidateScene.initialFluidRegions ?? []).reduce(
          (sum, r) =>
            sum +
            (r.bounds.max[0] - r.bounds.min[0]) *
              (r.bounds.max[1] - r.bounds.min[1]) *
              (r.bounds.max[2] - r.bounds.min[2]),
          0,
        );

    const nextLayoutRes = apicLayout(candidateScene, tier, freeVolumeM3);
    if (!nextLayoutRes.ok) {
      refusals.push({ pieceId: 'scene', code: 'layout', detail: nextLayoutRes.detail });
      break;
    }
    const nextLayout = nextLayoutRes.value;
    const nextSnapped = validBoxes.map((b) => snapBoxToLayout(b, nextLayout).snapped);
    const nextKey = nextSnapped
      .map((p) => `${p.cellMin.join(',')}:${p.cellMax.join(',')}`)
      .join('|');

    if (Math.abs(nextLayout.dxMetres - layout.dxMetres) <= 1e-9 && nextKey === key) {
      layout = nextLayout;
      snappedPieces = nextSnapped;
      candidateScene = {
        ...baseScene,
        colliders: snappedPieces.map((p) => aabbToCollider(p.id, p.boundsMetres, layout.dxMetres)),
      };
      const finalGeom = fixedGeometry(candidateScene, layout, false);
      if (finalGeom.ok) {
        fixedBoxesResolved = finalGeom.value;
        freeVolumeM3 = fixedBoxesResolved.length
          ? fixedFluidVolume(candidateScene, fixedBoxesResolved, layout)
          : freeVolumeM3;
      }
      converged = true;
      break;
    }

    if (nextKey !== key) {
      const previous = seenStates.get(nextKey);
      if (previous) {
        oscillation = {
          first: previous,
          second: { dxMetres: layout.dxMetres, dims: dimsSnapshot },
        };
        refusals.push({
          pieceId: 'layout',
          code: 'oscillation',
          detail: `Grid plane snapping oscillates between dx=${(previous.dxMetres * 1000).toFixed(2)} mm (${previous.dims.join('×')}) and dx=${(layout.dxMetres * 1000).toFixed(2)} mm (${dimsSnapshot.join('×')})`,
        });
        break;
      }
      seenStates.set(key, { dxMetres: layout.dxMetres, dims: dimsSnapshot });
    }
    layout = nextLayout;
  }

  if (!converged && !oscillation && refusals.length === 0) {
    refusals.push({
      pieceId: 'layout',
      code: 'oscillation',
      detail: 'Grid plane snapping did not converge within iteration budget',
    });
  }

  // Check per-piece >= 2 dx thickness on the final snapped layout
  for (const p of snappedPieces) {
    const thinAxes = [0, 1, 2].filter((a) => p.sizeCells[a] < 2);
    if (thinAxes.length) {
      const axisNames = thinAxes.map((a) => ['X', 'Y', 'Z'][a]).join(',');
      refusals.push({
        pieceId: p.id,
        code: 'thin-wall',
        detail: `Piece ${p.id} is thinner than 2 cells (${(2 * layout.dxMetres * 1000).toFixed(1)} mm) on axis ${axisNames} (got ${p.sizeCells.join('×')} cells)`,
      });
    }
  }

  // Schema validation with validateSceneDoc4 and strict fixedGeometry check
  const schemaCheck = validateSceneDoc4(candidateScene, registry);
  if (!schemaCheck.ok) {
    refusals.push({ pieceId: 'scene', code: 'schema', detail: schemaCheck.detail });
  }
  if (!refusals.some((r) => r.code === 'thin-wall' || r.code === 'too-many-boxes')) {
    const strictGeom = fixedGeometry(candidateScene, layout, true);
    if (!strictGeom.ok) {
      refusals.push({ pieceId: 'scene', code: 'thin-wall', detail: strictGeom.detail });
    }
  }

  // Connectivity + emitter/drain clearance + exact per-compartment water volume outside solids
  const connectivity = checkPassageAndOpenCells(layout, fixedBoxesResolved, draft.compartments, draft.opening);
  if (!connectivity.passageResolved) {
    refusals.push({
      pieceId: 'passage',
      code: 'blocked-passage',
      detail: 'No resolved open grid passage connects the compartments',
    });
  }
  refusals.push(...checkEmittersAndDrains(candidateScene, layout, fixedBoxesResolved));

  const compartments: CompartmentReport[] = draft.compartments.map((comp, idx) => {
    const clippedRegions = (candidateScene.initialFluidRegions ?? [])
      .map((r) => {
        const inter = intersectAabb(r.bounds, comp.bounds);
        return inter ? { ...r, bounds: inter } : null;
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
    const compScene: SceneDoc4 = { ...candidateScene, initialFluidRegions: clippedRegions };
    const volM3 =
      clippedRegions.length === 0
        ? 0
        : fixedBoxesResolved.length
          ? fixedFluidVolume(compScene, fixedBoxesResolved, layout)
          : clippedRegions.reduce(
              (sum, r) =>
                sum +
                (r.bounds.max[0] - r.bounds.min[0]) *
                  (r.bounds.max[1] - r.bounds.min[1]) *
                  (r.bounds.max[2] - r.bounds.min[2]),
              0,
            );
    return {
      id: comp.id,
      initialWaterLitres: volM3 * 1000,
      openCells: connectivity.openCellsByCompartment[idx] ?? 0,
    };
  });

  const ok = refusals.length === 0;
  return {
    ok,
    scene: ok && schemaCheck.ok ? schemaCheck.value : null,
    layout,
    pieces: snappedPieces,
    refusals,
    compartments,
    passageResolved: connectivity.passageResolved,
    passageOpenCells: connectivity.passageOpenCells,
    freeFluidVolumeLitres: freeVolumeM3 * 1000,
    ...(oscillation ? { oscillation } : {}),
  };
}

/** Re-runs the common circuit validator on an imported `SceneDoc4` at the chosen quality tier. */
export function validateCircuitScene(
  scene: SceneDoc4,
  tier: ApicTier = DEFAULT_TIER,
  options?: {
    readonly compartments?: readonly CircuitCompartmentDraft[];
    readonly opening?: CircuitOpeningSpec;
    readonly registry?: ParamRegistry;
  },
): CircuitValidationReport {
  const refusals: CircuitPieceRefusal[] = [];
  const boxes: CircuitBoxDraft[] = [];
  for (const c of scene.colliders) {
    if (c.shape.kind !== 'box' || c.friction !== 0) {
      refusals.push({
        pieceId: c.id,
        code: 'non-axis-aligned',
        detail: `Collider ${c.id} must be a frictionless axis-aligned box`,
      });
      continue;
    }
    const aabb = colliderToAabb(c);
    if (!aabb) {
      refusals.push({
        pieceId: c.id,
        code: 'non-axis-aligned',
        detail: `Collider ${c.id} is rotated off the tank axes`,
      });
      continue;
    }
    boxes.push({ id: c.id, bounds: aabb });
  }
  if (refusals.length) {
    return {
      ok: false,
      scene: null,
      layout: null,
      pieces: [],
      refusals,
      compartments: [],
      passageResolved: false,
      passageOpenCells: 0,
      freeFluidVolumeLitres: 0,
    };
  }
  const tank = scene.tank.bounds;
  const compartments: readonly CircuitCompartmentDraft[] =
    options?.compartments ??
    (scene.initialFluidRegions ?? []).map((r) => ({
      id: r.id,
      bounds: {
        min: [r.bounds.min[0], tank.min[1], r.bounds.min[2]],
        max: [r.bounds.max[0], tank.max[1], r.bounds.max[2]],
      },
      waterHeightMetres: Math.max(0, r.bounds.max[1] - tank.min[1]),
    }));

  return validateCircuitDraft(
    {
      id: scene.id,
      title: scene.title,
      seed: scene.seed,
      tankBounds: scene.tank.bounds,
      boxes,
      compartments,
      opening: options?.opening,
      emitters: scene.emitters,
      drains: scene.drains,
    },
    tier,
    options?.registry ?? defaultParams,
  );
}

/** Revalidates a circuit draft across multiple quality tiers (e.g. default, high, ultra). */
export function validateCircuitDraftAcrossTiers(
  draft: CircuitDraft,
  tiers: Readonly<Record<string, ApicTier>>,
  registry: ParamRegistry = defaultParams,
): Readonly<Record<string, CircuitValidationReport>> {
  const out: Record<string, CircuitValidationReport> = {};
  for (const [name, tier] of Object.entries(tiers)) {
    out[name] = validateCircuitDraft(draft, tier, registry);
  }
  return out;
}

/**
 * N6 point 3: measures net transfer flow (L/s) across a fixed opening without injection by matching particles by index
 * between two canonical 20-float snapshots. Separates clean aperture crossings, ambiguous crossings (missed aperture),
 * and pump recirculation teleports (step length > `maxPhysicalStepMetres`), and cross-checks against compartment volume delta.
 */
export function measureOpeningTransfer(
  beforeParticles: ArrayBuffer,
  afterParticles: ArrayBuffer,
  layout: ApicLayout,
  opening: CircuitOpeningSpec,
  durationSeconds: number,
  options?: {
    readonly beforeCodes?: Uint32Array;
    readonly afterCodes?: Uint32Array;
    readonly maxPhysicalStepMetres?: number;
  },
): TransferFlowReport {
  const f0 = new Float32Array(beforeParticles);
  const f1 = new Float32Array(afterParticles);
  const stride = SNAPSHOT_PARTICLE_STRIDE_BYTES / 4;
  const n0 = Math.floor(f0.length / stride);
  const n1 = Math.floor(f1.length / stride);
  const common = Math.min(n0, n1);
  const dx = layout.dxMetres;
  const [ox, oy, oz] = layout.originMetres;
  const axis = opening.axis;
  const plane = opening.planeMetres;
  const maxStep = options?.maxPhysicalStepMetres ?? Math.max(0.08, 8 * dx, 3.5 * Math.max(0, durationSeconds));
  const codes0 = options?.beforeCodes;
  const codes1 = options?.afterCodes;

  let beforePosCount = 0;
  let afterPosCount = 0;
  let forwardCount = 0;
  let backwardCount = 0;
  let ambiguousForwardCount = 0;
  let ambiguousBackwardCount = 0;
  let recirculationForwardCount = 0;
  let recirculationBackwardCount = 0;

  for (let i = 0; i < common; i++) {
    const active0 = !codes0 || (codes0[i] ?? 0) !== 0;
    const active1 = !codes1 || (codes1[i] ?? 0) !== 0;
    const o = i * stride;
    const x0 = ox + f0[o] * dx;
    const y0 = oy + f0[o + 1] * dx;
    const z0 = oz + f0[o + 2] * dx;
    const x1 = ox + f1[o] * dx;
    const y1 = oy + f1[o + 1] * dx;
    const z1 = oz + f1[o + 2] * dx;
    const p0: [number, number, number] = [x0, y0, z0];
    const p1: [number, number, number] = [x1, y1, z1];

    const s0 = p0[axis] - plane;
    const s1 = p1[axis] - plane;
    if (active0 && s0 >= 0) beforePosCount++;
    if (active1 && s1 >= 0) afterPosCount++;
    if (!active0 || !active1) continue;

    const crossedForward = s0 < 0 && s1 >= 0;
    const crossedBackward = s0 >= 0 && s1 < 0;
    if (!crossedForward && !crossedBackward) continue;

    const stepDist = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    if (stepDist > maxStep) {
      if (crossedForward) recirculationForwardCount++;
      else recirculationBackwardCount++;
      continue;
    }

    const denom = p1[axis] - p0[axis];
    const t = Math.abs(denom) > 1e-12 ? (plane - p0[axis]) / denom : 0.5;
    const hit: [number, number, number] = [
      x0 + t * (x1 - x0),
      y0 + t * (y1 - y0),
      z0 + t * (z1 - z0),
    ];
    const inOpening = [0, 1, 2].every((a) => {
      if (a === axis) return true;
      return hit[a] >= opening.bounds.min[a] - 1e-6 && hit[a] <= opening.bounds.max[a] + 1e-6;
    });

    if (inOpening) {
      if (crossedForward) forwardCount++;
      else backwardCount++;
    } else {
      if (crossedForward) ambiguousForwardCount++;
      else ambiguousBackwardCount++;
    }
  }

  const perParticleL = particleLitres(dx);
  const safeDuration = Math.max(durationSeconds, 1e-9);
  const netCount = forwardCount - backwardCount;
  const transferVolumeLitres = netCount * perParticleL;
  const compartmentVolumeDeltaLitres = (afterPosCount - beforePosCount) * perParticleL;
  const totalNetAllCategories =
    netCount +
    (ambiguousForwardCount - ambiguousBackwardCount) +
    (recirculationForwardCount - recirculationBackwardCount);

  return {
    durationSeconds,
    particleLitres: perParticleL,
    forwardCount,
    backwardCount,
    netCount,
    ambiguousForwardCount,
    ambiguousBackwardCount,
    recirculationForwardCount,
    recirculationBackwardCount,
    forwardLitresPerSecond: (forwardCount * perParticleL) / safeDuration,
    backwardLitresPerSecond: (backwardCount * perParticleL) / safeDuration,
    netFlowLitresPerSecond: transferVolumeLitres / safeDuration,
    transferVolumeLitres,
    compartmentVolumeDeltaLitres,
    compartmentVolumeFlowLitresPerSecond: compartmentVolumeDeltaLitres / safeDuration,
    volumeCheckDiscrepancyLitres: compartmentVolumeDeltaLitres - totalNetAllCategories * perParticleL,
  };
}
