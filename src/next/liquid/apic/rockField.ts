import type { SceneRock } from '../../scene-v2/types';
import { sampleRock } from '../rock';
import type { ApicLayout } from './layout';

/** Lattice nodes per solver cell along each axis: the cell corners, and halfway between them (fixedObstacles.wgsl). */
export const ROCK_NODES_PER_CELL = 2;

/** The rock's signed distance in solver cells, at every half cell of the grid. */
export interface RockField {
  readonly nodes: readonly [number, number, number];
  readonly distances: Float32Array;
}

/**
 * True distances from the rock's shape: the nodes beside the surface keep theirs, divided by the slope of the shape
 * there, and the others are measured from them (fast sweeping of |grad d| = 1; Zhao, Mathematics of Computation 74, 2005,
 * https://doi.org/10.1090/S0025-5718-04-01678-3). Contacts and mirrored velocities need a slope of one.
 */
export function bakeRock(rock: SceneRock, layout: ApicLayout): RockField {
  const nodes = layout.dims.map((n) => n * ROCK_NODES_PER_CELL + 1) as unknown as [number, number, number],
    [nx, ny, nz] = nodes,
    rowY = nx,
    rowZ = nx * ny,
    h = layout.dxMetres / ROCK_NODES_PER_CELL,
    raw = sampleRock(rock, new Float32Array(rowZ * nz), nodes, layout.originMetres, [h, h, h], h);
  // One node of nothing all around spares the sweeps a test of the edges for each neighbour.
  const FAR = 1e9,
    px = nx + 2,
    pz = px * (ny + 2),
    d = new Float32Array(pz * (nz + 2)).fill(FAR),
    fixed = new Uint8Array(d.length),
    strides = [1, rowY, rowZ];
  for (let k = 0, at = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++, at++) {
        const here = raw[at],
          inside = here < 0;
        if (!(
          (i > 0 && raw[at - 1] < 0 !== inside) ||
          (i < nx - 1 && raw[at + 1] < 0 !== inside) ||
          (j > 0 && raw[at - rowY] < 0 !== inside) ||
          (j < ny - 1 && raw[at + rowY] < 0 !== inside) ||
          (k > 0 && raw[at - rowZ] < 0 !== inside) ||
          (k < nz - 1 && raw[at + rowZ] < 0 !== inside)
        ))
          continue;
        let slope = 0;
        for (let a = 0; a < 3; a++) {
          const place = a === 0 ? i : a === 1 ? j : k,
            before = place > 0 ? raw[at - strides[a]] : here,
            after = place < nodes[a] - 1 ? raw[at + strides[a]] : here;
          slope += ((after - before) / (place > 0 && place < nodes[a] - 1 ? 2 : 1)) ** 2;
        }
        const own = i + 1 + px * (j + 1) + pz * (k + 1);
        d[own] = Math.min(Math.abs(here) / Math.max(Math.sqrt(slope), 0.3), 1.8);
        fixed[own] = 1;
      }
  for (let sweep = 0; sweep < 8; sweep++) {
    const di = sweep & 1 ? -1 : 1,
      dj = sweep & 2 ? -1 : 1,
      dk = sweep & 4 ? -1 : 1;
    for (let k = dk > 0 ? 1 : nz; k >= 1 && k <= nz; k += dk)
      for (let j = dj > 0 ? 1 : ny; j >= 1 && j <= ny; j += dj)
        for (let n = 0, at = (di > 0 ? 1 : nx) + px * j + pz * k; n < nx; n++, at += di) {
          const x0 = d[at - 1],
            x1 = d[at + 1],
            y0 = d[at - px],
            y1 = d[at + px],
            z0 = d[at - pz],
            z1 = d[at + pz],
            x = x0 < x1 ? x0 : x1,
            y = y0 < y1 ? y0 : y1,
            z = z0 < z1 ? z0 : z1,
            low = x < y ? x : y,
            a = low < z ? low : z;
          // A node lies at least 1/sqrt(3) farther than its nearest neighbour: most have settled and stop here.
          if (d[at] <= a + 0.577 || a >= FAR || fixed[at]) continue;
          const high = x < y ? y : x,
            c = high > z ? high : z,
            under = high < z ? high : z,
            b = low > under ? low : under; // the middle one
          let reached = a + 1;
          if (reached > b) {
            reached = 0.5 * (a + b + Math.sqrt(2 - (a - b) * (a - b)));
            if (reached > c) {
              const s = a + b + c;
              reached = (s + Math.sqrt(Math.max(s * s - 3 * (a * a + b * b + c * c - 1), 0))) / 3;
            }
          }
          if (reached < d[at]) d[at] = reached;
        }
  }
  const distances = new Float32Array(raw.length);
  for (let k = 0, at = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++, at++)
        distances[at] =
          ((raw[at] < 0 ? -1 : 1) * d[i + 1 + px * (j + 1) + pz * (k + 1)]) / ROCK_NODES_PER_CELL;
  return { nodes, distances };
}

/** Distance at a point in cells, linear between the nodes, as the solver's shader reads it. */
export function rockDistance({ nodes, distances }: RockField, p: ArrayLike<number>): number {
  // No array here: it is asked for every particle of the first water and every node of the cut cells.
  const x = Math.min(Math.max(p[0] * ROCK_NODES_PER_CELL, 0), nodes[0] - 1),
    y = Math.min(Math.max(p[1] * ROCK_NODES_PER_CELL, 0), nodes[1] - 1),
    z = Math.min(Math.max(p[2] * ROCK_NODES_PER_CELL, 0), nodes[2] - 1),
    i = Math.min(Math.floor(x), nodes[0] - 2),
    j = Math.min(Math.floor(y), nodes[1] - 2),
    k = Math.min(Math.floor(z), nodes[2] - 2),
    u = x - i,
    v = y - j,
    w = z - k,
    at = i + nodes[0] * (j + nodes[1] * k);
  let sum = 0;
  for (let c = 0; c < 8; c++)
    sum +=
      (c & 1 ? u : 1 - u) *
      (c & 2 ? v : 1 - v) *
      (c & 4 ? w : 1 - w) *
      distances[at + (c & 1) + nodes[0] * (((c >> 1) & 1) + nodes[1] * (c >> 2))];
  return sum;
}
