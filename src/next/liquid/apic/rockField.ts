import type { SceneRock } from '../../scene-v2/types';
import { rockShape } from '../rock';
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
    raw = new Float32Array(rowZ * nz),
    shape = rockShape(rock),
    [ox, oy, oz] = layout.originMetres;
  for (let k = 0, at = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++, at++) raw[at] = shape(ox + i * h, oy + j * h, oz + k * h) / h;
  const FAR = 1e9,
    d = new Float32Array(raw.length).fill(FAR),
    fixed = new Uint8Array(raw.length),
    strides = [1, rowY, rowZ];
  for (let k = 0, at = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++, at++) {
        const here = raw[at];
        let crossed = false,
          slope = 0;
        for (let a = 0; a < 3; a++) {
          const place = a === 0 ? i : a === 1 ? j : k,
            before = place > 0 ? raw[at - strides[a]] : here,
            after = place < nodes[a] - 1 ? raw[at + strides[a]] : here;
          crossed ||= before < 0 !== here < 0 || after < 0 !== here < 0;
          slope += ((after - before) / (place > 0 && place < nodes[a] - 1 ? 2 : 1)) ** 2;
        }
        if (!crossed) continue;
        d[at] = Math.min(Math.abs(here) / Math.max(Math.sqrt(slope), 0.3), 1.8);
        fixed[at] = 1;
      }
  for (let sweep = 0; sweep < 8; sweep++) {
    const di = sweep & 1 ? -1 : 1,
      dj = sweep & 2 ? -1 : 1,
      dk = sweep & 4 ? -1 : 1;
    for (let k = dk > 0 ? 0 : nz - 1; k >= 0 && k < nz; k += dk)
      for (let j = dj > 0 ? 0 : ny - 1; j >= 0 && j < ny; j += dj)
        for (let i = di > 0 ? 0 : nx - 1; i >= 0 && i < nx; i += di) {
          const at = i + rowY * j + rowZ * k;
          if (fixed[at]) continue;
          const x = Math.min(i > 0 ? d[at - 1] : FAR, i < nx - 1 ? d[at + 1] : FAR),
            y = Math.min(j > 0 ? d[at - rowY] : FAR, j < ny - 1 ? d[at + rowY] : FAR),
            z = Math.min(k > 0 ? d[at - rowZ] : FAR, k < nz - 1 ? d[at + rowZ] : FAR),
            a = Math.min(x, y, z),
            c = Math.max(x, y, z),
            b = Math.max(Math.min(x, y), Math.min(Math.max(x, y), z)); // the middle one
          if (a >= FAR) continue;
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
  for (let at = 0; at < d.length; at++) d[at] = ((raw[at] < 0 ? -1 : 1) * d[at]) / ROCK_NODES_PER_CELL;
  return { nodes, distances: d };
}

/** Distance at a point in cells, linear between the nodes, as the solver's shader reads it. */
export function rockDistance({ nodes, distances }: RockField, p: ArrayLike<number>): number {
  const g = [0, 1, 2].map((a) => Math.min(Math.max(p[a] * ROCK_NODES_PER_CELL, 0), nodes[a] - 1)),
    b = g.map((v, a) => Math.min(Math.floor(v), nodes[a] - 2)),
    f = g.map((v, a) => v - b[a]);
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const i = c & 1,
      j = (c >> 1) & 1,
      k = c >> 2;
    sum +=
      (i ? f[0] : 1 - f[0]) *
      (j ? f[1] : 1 - f[1]) *
      (k ? f[2] : 1 - f[2]) *
      distances[b[0] + i + nodes[0] * (b[1] + j + nodes[1] * (b[2] + k))];
  }
  return sum;
}
