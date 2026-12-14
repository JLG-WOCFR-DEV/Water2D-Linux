import { describe, expect, it } from 'vitest';
import {
  detectAirPockets,
  trackAirPockets,
  type ProjectionMasks,
} from '../src/next/dev/airPocketsDiag';

function makeGrid(dims: [number, number, number], dx = 0.01) {
  const [nx, ny, nz] = dims;
  const total = nx * ny * nz;
  const cellType = new Uint32Array(total).fill(1); // liquid everywhere by default
  const phi = new Float32Array(total).fill(-1);
  const faceWeight = new Float32Array((nx + 1) * (ny + 1) * (nz + 1) * 4).fill(1);

  const cellIdx = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  const setVoid = (x: number, y: number, z: number) => {
    const i = cellIdx(x, y, z);
    cellType[i] = 0;
    phi[i] = 1;
  };
  const setSolid = (x: number, y: number, z: number) => {
    const i = cellIdx(x, y, z);
    cellType[i] = 2;
    phi[i] = 1;
  };
  const closeFace = (x: number, y: number, z: number, axis: 0 | 1 | 2) => {
    const fx = nx + 1;
    const fy = ny + 1;
    faceWeight[(x + fx * (y + fy * z)) * 4 + axis] = 0;
  };

  // Perimeter walls (x=0, x=nx-1, y=0, y=ny-1, z=0, z=nz-1)
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++)
        if (x === 0 || x === nx - 1 || y === 0 || y === ny - 1 || z === 0 || z === nz - 1) setSolid(x, y, z);

  const layout = {
    dxMetres: dx,
    dims,
    lo: [1, 1, 1] as const,
    hi: [nx - 1, ny - 1, nz - 1] as const,
    originMetres: [0, 0, 0] as const,
    tank: { min: [dx, dx, dx] as const, max: [(nx - 1) * dx, (ny - 1) * dx, (nz - 1) * dx] as const },
  };

  const toMasks = (tick: number, simSeconds: number): ProjectionMasks => ({
    tick,
    simSeconds,
    layout,
    cellType: new Uint32Array(cellType),
    phi: new Float32Array(phi),
    faceWeight: new Float32Array(faceWeight),
  });

  return { setVoid, setSolid, closeFace, toMasks };
}

describe('airPocketsDiag (N3.3)', () => {
  it('separates exterior sky from trapped multi-cell pockets, respects closed faces, and flags 1-cell noise', () => {
    const g = makeGrid([8, 8, 5], 0.01);
    // Top sky layer at y = 6
    for (let z = 1; z < 4; z++) for (let x = 1; x < 7; x++) g.setVoid(x, 6, z);
    // Trapped 4-cell pocket at y = 2, x = 2..3, z = 2..3
    g.setVoid(2, 2, 2);
    g.setVoid(3, 2, 2);
    g.setVoid(2, 2, 3);
    g.setVoid(3, 2, 3);
    // Single-cell void noise at (5, 2, 2)
    g.setVoid(5, 2, 2);
    // Another 2-cell void touching y=6 ONLY across a closed face (y=6 face closed) -> must stay separate from sky!
    g.setVoid(5, 5, 2);
    g.setVoid(6, 5, 2);
    g.closeFace(5, 6, 2, 1);
    g.closeFace(6, 6, 2, 1);

    const frame = detectAirPockets(g.toMasks(10, 0.1), { openTop: false });
    expect(frame.skyCellCount).toBe(18);
    expect(frame.pockets.length).toBe(3);
    // Sorted descending by volume: 4 cells, 2 cells, 1 cell (noise)
    expect(frame.pockets.map((p) => p.cellCount)).toEqual([4, 2, 1]);
    expect(frame.pockets.map((p) => p.physicalProof)).toEqual([true, true, false]);
    expect(frame.physicalPocketCount).toBe(2);
    expect(frame.singleCellNoiseCount).toBe(1);
    // Volume of 4 cells at dx = 1 cm = 4 mL
    expect(frame.pockets[0].volumeMl).toBeCloseTo(4, 6);
  });

  it('tracks pockets across ticks by overlap and flags ambiguous splits and merges', () => {
    // Frame 0: one 3-cell pocket at x = 2, 3, 4 (y = 2, z = 2)
    const g0 = makeGrid([8, 8, 5], 0.01);
    for (let z = 1; z < 4; z++) for (let x = 1; x < 7; x++) g0.setVoid(x, 6, z);
    g0.setVoid(2, 2, 2);
    g0.setVoid(3, 2, 2);
    g0.setVoid(4, 2, 2);
    const f0 = detectAirPockets(g0.toMasks(0, 0), { openTop: false });

    // Frame 1: splits into TWO 2-cell pockets overlapping the original at x=1..2 and x=4..5
    const g1 = makeGrid([8, 8, 5], 0.01);
    for (let z = 1; z < 4; z++) for (let x = 1; x < 7; x++) g1.setVoid(x, 6, z);
    g1.setVoid(1, 2, 2);
    g1.setVoid(2, 2, 2);
    g1.setVoid(4, 2, 2);
    g1.setVoid(5, 2, 2);
    const f1 = detectAirPockets(g1.toMasks(1, 0.05), { openTop: false, previousSkyMask: f0.skyMask });

    // Frame 2: merges back into one 4-cell pocket x=1..4 (overlaps track 1 by 2 cells, track 2 by 1 cell)
    const g2 = makeGrid([8, 8, 5], 0.01);
    for (let z = 1; z < 4; z++) for (let x = 1; x < 7; x++) g2.setVoid(x, 6, z);
    g2.setVoid(1, 2, 2);
    g2.setVoid(2, 2, 2);
    g2.setVoid(3, 2, 2);
    g2.setVoid(4, 2, 2);
    const f2 = detectAirPockets(g2.toMasks(2, 0.1), { openTop: false, previousSkyMask: f1.skyMask });

    const summary = trackAirPockets([f0, f1, f2]);
    expect(summary.ambiguousSplits).toBe(1);
    expect(summary.ambiguousMerges).toBe(1);
    expect(summary.frames[1].events.every((e) => e.ambiguousSplit)).toBe(true);
    expect(summary.frames[2].events[0].ambiguousMerge).toBe(true);
    expect(summary.frames[2].events[0].parentTrackIds.length).toBe(2);
    expect(summary.longestPhysicalTrackSeconds).toBeCloseTo(0.1, 6);
  });
});
