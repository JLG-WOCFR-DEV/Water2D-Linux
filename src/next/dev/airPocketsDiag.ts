import type { ApicLayout } from '../liquid/apic/layout';

/** Cell classification from projection masks + signed distance phi. */
export const CELL_VOID = 0;
export const CELL_LIQUID = 1;
export const CELL_SOLID = 2;

export interface ProjectionMasks {
  readonly tick: number;
  readonly simSeconds: number;
  readonly layout: ApicLayout;
  readonly cellType: Uint32Array;
  readonly phi: Float32Array;
  readonly faceWeight: Float32Array;
}

export interface AirPocket {
  readonly componentId: number;
  readonly cellCount: number;
  readonly volumeMetres3: number;
  readonly volumeMl: number;
  readonly centroidMetres: [number, number, number];
  readonly boundsMetres: {
    readonly min: [number, number, number];
    readonly max: [number, number, number];
  };
  /** Single-cell pockets (`cellCount < 2`) are rejected as physical proof per N3.3. */
  readonly physicalProof: boolean;
  readonly cellIndices: Uint32Array;
}

export interface AirPocketFrame {
  readonly tick: number;
  readonly simSeconds: number;
  readonly skyCellCount: number;
  readonly skyVolumeMl: number;
  readonly skyMask: Uint8Array;
  /** Entrained (non-sky) air pockets sorted descending by volume. */
  readonly pockets: readonly AirPocket[];
  readonly physicalPocketCount: number;
  readonly singleCellNoiseCount: number;
}

export interface TrackedAirPocketEvent {
  readonly trackId: number;
  readonly tick: number;
  readonly simSeconds: number;
  readonly positionMetres: [number, number, number];
  readonly volumeMl: number;
  readonly cellCount: number;
  readonly startTick: number;
  readonly startSeconds: number;
  readonly durationSeconds: number;
  readonly physicalProof: boolean;
  readonly ambiguousSplit: boolean;
  readonly ambiguousMerge: boolean;
  readonly parentTrackIds: readonly number[];
}

export interface TrackedAirSummary {
  readonly frames: readonly {
    readonly tick: number;
    readonly simSeconds: number;
    readonly skyCells: number;
    readonly physicalPockets: number;
    readonly singleCellNoise: number;
    readonly totalPhysicalVolumeMl: number;
    readonly maxPocketVolumeMl: number;
    readonly events: readonly TrackedAirPocketEvent[];
  }[];
  readonly totalTracks: number;
  readonly physicalTracks: number;
  readonly ambiguousSplits: number;
  readonly ambiguousMerges: number;
  readonly longestPhysicalTrackSeconds: number;
  readonly maxPhysicalPocketMl: number;
}

/** Classifies every grid cell into CELL_SOLID (2), CELL_LIQUID (1), or CELL_VOID (0). */
export function classifyProjectionCells(
  cellType: Uint32Array,
  phi: Float32Array,
): Uint8Array {
  const n = cellType.length;
  const kind = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (cellType[i] >= 2) kind[i] = CELL_SOLID;
    else if (cellType[i] === 1 || phi[i] < 0) kind[i] = CELL_LIQUID;
    else kind[i] = CELL_VOID;
  }
  return kind;
}

/** Checks whether the MAC face shared between cell `c` and `c + dir` (axis `a`, step `s = ±1`) is open. */
function isSharedFaceOpen(
  faceWeight: Float32Array,
  dims: readonly [number, number, number],
  x: number,
  y: number,
  z: number,
  a: 0 | 1 | 2,
  s: -1 | 1,
): boolean {
  const fx = dims[0] + 1;
  const fy = dims[1] + 1;
  const nx = x + (a === 0 && s > 0 ? 1 : 0);
  const ny = y + (a === 1 && s > 0 ? 1 : 0);
  const nz = z + (a === 2 && s > 0 ? 1 : 0);
  const faceIdx = (nx + fx * (ny + fy * nz)) * 4 + a;
  return faceWeight[faceIdx] > 0;
}

/**
 * Flood-fills all void connected components through 6-neighbours and open faces (`faceWeight > 0`),
 * identifies the exterior sky component, and returns remaining entrained pockets sorted by volume descending.
 *
 * - When `openTop` is true, exterior sky is seeded from all top-layer interior void cells.
 * - When `openTop` is false (closed tank), if `previousSkyMask` is given, the sky is the component with the largest
 *   cell overlap with `previousSkyMask`; otherwise (initial frame) it is the largest void component touching the top
 *   interior layer (or largest void component overall).
 */
export function detectAirPockets(
  masks: ProjectionMasks,
  options: { readonly openTop: boolean; readonly previousSkyMask?: Uint8Array | null },
): AirPocketFrame {
  const { layout, cellType, phi, faceWeight, tick, simSeconds } = masks;
  const [nx, ny, nz] = layout.dims;
  const total = nx * ny * nz;
  const dx = layout.dxMetres;
  const cellVol = dx * dx * dx;
  const kind = classifyProjectionCells(cellType, phi);

  const compId = new Int32Array(total).fill(-1);
  const queue = new Int32Array(total);
  const components: { cells: number[]; touchesTop: boolean; prevSkyOverlap: number }[] = [];
  const topInteriorY = Math.min(ny - 1, Math.max(0, Math.floor(layout.hi[1] - 0.5)));

  const dirs: readonly [0 | 1 | 2, -1 | 1, number, number, number][] = [
    [0, -1, -1, 0, 0],
    [0, 1, 1, 0, 0],
    [1, -1, 0, -1, 0],
    [1, 1, 0, 1, 0],
    [2, -1, 0, 0, -1],
    [2, 1, 0, 0, 1],
  ];

  for (let start = 0; start < total; start++) {
    if (kind[start] !== CELL_VOID || compId[start] !== -1) continue;
    const id = components.length;
    compId[start] = id;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    const cells: number[] = [];
    let touchesTop = false;
    let prevSkyOverlap = 0;

    while (head < tail) {
      const idx = queue[head++];
      cells.push(idx);
      const x = idx % nx;
      const y = ((idx - x) / nx) % ny;
      const z = Math.floor(idx / (nx * ny));
      if (y >= topInteriorY) touchesTop = true;
      if (options.previousSkyMask && options.previousSkyMask[idx]) prevSkyOverlap++;

      for (const [a, s, dxI, dyI, dzI] of dirs) {
        const vx = x + dxI;
        const vy = y + dyI;
        const vz = z + dzI;
        if (vx < 0 || vx >= nx || vy < 0 || vy >= ny || vz < 0 || vz >= nz) continue;
        const nb = vx + nx * (vy + ny * vz);
        if (kind[nb] !== CELL_VOID || compId[nb] !== -1) continue;
        if (!isSharedFaceOpen(faceWeight, layout.dims, x, y, z, a, s)) continue;
        compId[nb] = id;
        queue[tail++] = nb;
      }
    }
    components.push({ cells, touchesTop, prevSkyOverlap });
  }

  const skySet = new Set<number>();
  if (options.openTop) {
    components.forEach((c, id) => {
      if (c.touchesTop) skySet.add(id);
    });
  } else if (components.length > 0) {
    let bestId = -1;
    if (options.previousSkyMask) {
      let bestOverlap = 0;
      components.forEach((c, id) => {
        if (c.prevSkyOverlap > bestOverlap) {
          bestOverlap = c.prevSkyOverlap;
          bestId = id;
        }
      });
    }
    if (bestId === -1) {
      // Initial sky in a closed tank: largest component touching ceiling (fallback to largest overall).
      let bestSize = -1;
      components.forEach((c, id) => {
        if (c.touchesTop && c.cells.length > bestSize) {
          bestSize = c.cells.length;
          bestId = id;
        }
      });
      if (bestId === -1) {
        components.forEach((c, id) => {
          if (c.cells.length > bestSize) {
            bestSize = c.cells.length;
            bestId = id;
          }
        });
      }
    }
    if (bestId !== -1) skySet.add(bestId);
  }

  const skyMask = new Uint8Array(total);
  let skyCellCount = 0;
  const pockets: AirPocket[] = [];
  const [ox, oy, oz] = layout.originMetres;

  components.forEach((c, id) => {
    if (skySet.has(id)) {
      for (const idx of c.cells) skyMask[idx] = 1;
      skyCellCount += c.cells.length;
      return;
    }
    let sx = 0,
      sy = 0,
      sz = 0;
    let minX = Infinity,
      minY = Infinity,
      minZ = Infinity;
    let maxX = -Infinity,
      maxY = -Infinity,
      maxZ = -Infinity;
    for (const idx of c.cells) {
      const x = idx % nx;
      const y = ((idx - x) / nx) % ny;
      const z = Math.floor(idx / (nx * ny));
      const mx = ox + (x + 0.5) * dx;
      const my = oy + (y + 0.5) * dx;
      const mz = oz + (z + 0.5) * dx;
      sx += mx;
      sy += my;
      sz += mz;
      if (mx - 0.5 * dx < minX) minX = mx - 0.5 * dx;
      if (my - 0.5 * dx < minY) minY = my - 0.5 * dx;
      if (mz - 0.5 * dx < minZ) minZ = mz - 0.5 * dx;
      if (mx + 0.5 * dx > maxX) maxX = mx + 0.5 * dx;
      if (my + 0.5 * dx > maxY) maxY = my + 0.5 * dx;
      if (mz + 0.5 * dx > maxZ) maxZ = mz + 0.5 * dx;
    }
    const count = c.cells.length;
    const volumeMetres3 = count * cellVol;
    pockets.push({
      componentId: id,
      cellCount: count,
      volumeMetres3,
      volumeMl: volumeMetres3 * 1e6,
      centroidMetres: [sx / count, sy / count, sz / count],
      boundsMetres: {
        min: [minX, minY, minZ],
        max: [maxX, maxY, maxZ],
      },
      physicalProof: count >= 2,
      cellIndices: Uint32Array.from(c.cells),
    });
  });

  pockets.sort((a, b) => b.cellCount - a.cellCount);
  const physicalPocketCount = pockets.filter((p) => p.physicalProof).length;

  return {
    tick,
    simSeconds,
    skyCellCount,
    skyVolumeMl: skyCellCount * cellVol * 1e6,
    skyMask,
    pockets,
    physicalPocketCount,
    singleCellNoiseCount: pockets.length - physicalPocketCount,
  };
}

/**
 * Associates entrained air pockets across consecutive frames by exact cell-index overlap,
 * tracking duration and explicitly flagging ambiguous splits (1 -> >=2) and merges (>=2 -> 1).
 */
export function trackAirPockets(frames: readonly AirPocketFrame[]): TrackedAirSummary {
  let nextTrackId = 1;
  let ambiguousSplits = 0;
  let ambiguousMerges = 0;
  let longestPhysicalTrackSeconds = 0;
  let maxPhysicalPocketMl = 0;
  const physicalTrackIds = new Set<number>();

  interface ActiveTrack {
    readonly trackId: number;
    readonly startTick: number;
    readonly startSeconds: number;
    readonly cells: Set<number>;
  }

  let prevTracks: ActiveTrack[] = [];
  const outFrames: TrackedAirSummary['frames'][number][] = [];

  for (const frame of frames) {
    // Build overlap matrix between prevTracks and frame.pockets
    const prevToCurr = prevTracks.map(() => [] as { currIdx: number; overlap: number }[]);
    const currToPrev = frame.pockets.map(() => [] as { prevIdx: number; overlap: number }[]);

    for (let c = 0; c < frame.pockets.length; c++) {
      const cells = frame.pockets[c].cellIndices;
      for (let p = 0; p < prevTracks.length; p++) {
        let overlap = 0;
        const pSet = prevTracks[p].cells;
        for (let k = 0; k < cells.length; k++) {
          if (pSet.has(cells[k])) overlap++;
        }
        if (overlap > 0) {
          prevToCurr[p].push({ currIdx: c, overlap });
          currToPrev[c].push({ prevIdx: p, overlap });
        }
      }
    }

    const nextActive: ActiveTrack[] = [];
    const events: TrackedAirPocketEvent[] = [];
    let totalPhysicalVolumeMl = 0;
    let maxPocketVolumeMl = 0;

    for (let c = 0; c < frame.pockets.length; c++) {
      const pocket = frame.pockets[c];
      const parents = currToPrev[c];
      const ambiguousMerge = parents.length >= 2;
      if (ambiguousMerge) ambiguousMerges++;

      // Best parent by largest overlap (tie-break by smallest trackId for determinism)
      let primaryParentIdx = -1;
      let bestOverlap = 0;
      for (const link of parents) {
        if (
          link.overlap > bestOverlap ||
          (link.overlap === bestOverlap &&
            primaryParentIdx !== -1 &&
            prevTracks[link.prevIdx].trackId < prevTracks[primaryParentIdx].trackId)
        ) {
          bestOverlap = link.overlap;
          primaryParentIdx = link.prevIdx;
        }
      }

      const ambiguousSplit =
        primaryParentIdx !== -1 && prevToCurr[primaryParentIdx].length >= 2;

      // Only the largest child of a split inherits the parent's trackId; siblings start new tracks flagged as splits.
      let inheritsId = false;
      if (primaryParentIdx !== -1) {
        const siblings = prevToCurr[primaryParentIdx];
        let bestChild = siblings[0];
        for (const sib of siblings) {
          if (sib.overlap > bestChild.overlap) bestChild = sib;
        }
        inheritsId = bestChild.currIdx === c;
      }

      let trackId: number;
      let startTick: number;
      let startSeconds: number;
      if (primaryParentIdx !== -1 && inheritsId) {
        const parent = prevTracks[primaryParentIdx];
        trackId = parent.trackId;
        startTick = parent.startTick;
        startSeconds = parent.startSeconds;
      } else {
        trackId = nextTrackId++;
        startTick = frame.tick;
        startSeconds = frame.simSeconds;
      }

      const durationSeconds = frame.simSeconds - startSeconds;
      if (pocket.physicalProof) {
        physicalTrackIds.add(trackId);
        totalPhysicalVolumeMl += pocket.volumeMl;
        if (pocket.volumeMl > maxPocketVolumeMl) maxPocketVolumeMl = pocket.volumeMl;
        if (pocket.volumeMl > maxPhysicalPocketMl) maxPhysicalPocketMl = pocket.volumeMl;
        if (durationSeconds > longestPhysicalTrackSeconds) longestPhysicalTrackSeconds = durationSeconds;
      }

      events.push({
        trackId,
        tick: frame.tick,
        simSeconds: frame.simSeconds,
        positionMetres: pocket.centroidMetres,
        volumeMl: pocket.volumeMl,
        cellCount: pocket.cellCount,
        startTick,
        startSeconds,
        durationSeconds,
        physicalProof: pocket.physicalProof,
        ambiguousSplit,
        ambiguousMerge,
        parentTrackIds: parents.map((link) => prevTracks[link.prevIdx].trackId),
      });

      const cellSet = new Set<number>();
      for (let k = 0; k < pocket.cellIndices.length; k++) cellSet.add(pocket.cellIndices[k]);
      nextActive.push({ trackId, startTick, startSeconds, cells: cellSet });
    }

    // Count distinct split source events in this transition
    for (const children of prevToCurr) {
      if (children.length >= 2) ambiguousSplits++;
    }

    outFrames.push({
      tick: frame.tick,
      simSeconds: frame.simSeconds,
      skyCells: frame.skyCellCount,
      physicalPockets: frame.physicalPocketCount,
      singleCellNoise: frame.singleCellNoiseCount,
      totalPhysicalVolumeMl,
      maxPocketVolumeMl,
      events,
    });
    prevTracks = nextActive;
  }

  return {
    frames: outFrames,
    totalTracks: nextTrackId - 1,
    physicalTracks: physicalTrackIds.size,
    ambiguousSplits,
    ambiguousMerges,
    longestPhysicalTrackSeconds,
    maxPhysicalPocketMl,
  };
}
