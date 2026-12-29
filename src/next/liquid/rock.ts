import type { Vec3 } from '../contracts/common';
import type { SceneRock } from '../scene-v2/types';

/**
 * A rock of any shape, from a few numbers (La crique, 27 December): rounded blocks melted together, pools carved out, then
 * a relief of lumps and ledges. Metres, negative inside. The solver and the picture both read it from the lattice of
 * apic/rockField.ts, so that the water meets the stone that is drawn. Idea of one distance field for both: Intertidal
 * (jeantimex, MIT), docs of rockfield.wgsl; the shapes and the code are ours.
 */

const hash = (x: number, y: number, z: number, seed: number): number => {
  let h =
    Math.imul(x, 0x27d4eb2d) ^
    Math.imul(y, 0x165667b1) ^
    Math.imul(z, 0x1b873593) ^
    Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
/** Smooth noise, -1 to 1, one lump per unit. The corners of the last lump are kept: neighbours are asked in turn. */
function lumps(seed: number): (x: number, y: number, z: number) => number {
  const corners = new Float64Array(8);
  let ci = NaN,
    cj = NaN,
    ck = NaN;
  return (x, y, z) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      k = Math.floor(z),
      u = fade(x - i),
      v = fade(y - j),
      w = fade(z - k);
    if (i !== ci || j !== cj || k !== ck) {
      for (let c = 0; c < 8; c++) corners[c] = hash(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2), seed);
      ci = i;
      cj = j;
      ck = k;
    }
    let sum = 0;
    for (let c = 0; c < 8; c++)
      sum += (c & 1 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (c & 4 ? w : 1 - w) * corners[c];
    return 2 * sum - 1;
  };
}

/** Ten times faster than Math.hypot, and nothing here comes near its overflow. */
const length = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);
const smoothMin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};

/** The relief reaches this many times `roughnessMetres` at most, either way. */
const RELIEF_REACH = 1.3;

type Shape = (x: number, y: number, z: number) => number;
/** The rock without its relief, a distance whose slope never passes one, and the relief to take off it. */
function rockParts(rock: SceneRock): { bare: Shape; relief: Shape } {
  const blocks = rock.blocks.map((block) => ({
    ...block,
    cy: Math.cos(block.yawRadians),
    sy: Math.sin(block.yawRadians),
    ct: Math.cos(block.tiltRadians),
    st: Math.sin(block.tiltRadians),
  }));
  const pools = rock.pools ?? [],
    rough = rock.roughnessMetres,
    s = rock.seed,
    [large, small, dip, uneven] = [0, 1, 2, 3].map((n) => lumps(s + n));
  const bare: Shape = (x, y, z) => {
    let d = Infinity;
    for (const b of blocks) {
      const dx = x - b.centerMetres[0],
        dy = y - b.centerMetres[1],
        dz = z - b.centerMetres[2],
        // back out of the turn about the vertical, then out of the tilt
        px = b.cy * dx - b.sy * dz,
        qz = Math.abs(b.sy * dx + b.cy * dz) - b.halfExtentMetres[2] + b.cornerMetres,
        qx = Math.abs(b.ct * px + b.st * dy) - b.halfExtentMetres[0] + b.cornerMetres,
        qy = Math.abs(b.ct * dy - b.st * px) - b.halfExtentMetres[1] + b.cornerMetres,
        box =
          length(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
          Math.min(Math.max(qx, qy, qz), 0) -
          b.cornerMetres;
      d = d === Infinity ? box : smoothMin(d, box, rock.blendMetres);
    }
    for (const pool of pools) {
      const r = pool.radiusMetres,
        a = (x - pool.centerMetres[0]) / r[0],
        b = (y - pool.centerMetres[1]) / r[1],
        c = (z - pool.centerMetres[2]) / r[2];
      d = -smoothMin(-d, (length(a, b, c) - 1) * Math.min(...r), rock.blendMetres / 2);
    }
    return d;
  };
  const relief: Shape = (x, y, z) => {
    const body = 0.6 * large(x / 0.13, y / 0.1, z / 0.13) + 0.28 * small(x / 0.055, y / 0.045, z / 0.055),
      // Beds of the rock: a ledge every 4.5 cm or so, dipping towards the sea.
      bed = (y + 0.012 * dip(x / 0.16, 0.5, z / 0.16) + 0.3 * x - 0.16 * z) / 0.045,
      ledge =
        0.3 *
        (1 + uneven(x / 0.09, y / 0.09, z / 0.09)) *
        (2 * Math.abs(2 * (bed - Math.floor(bed)) - 1) - 1);
    return rough * (body + ledge);
  };
  return { bare, relief };
}
/** The rock's own distance, metres. Close to the true one near the surface only: the lattice measures it again. */
export function rockShape(rock: SceneRock): Shape {
  const { bare, relief } = rockParts(rock),
    rough = rock.roughnessMetres;
  return (x, y, z) => {
    const d = bare(x, y, z);
    return rough <= 0 || Math.abs(d) > 4 * rough ? d : d - relief(x, y, z);
  };
}
/** Nodes along each edge of the blocks passed over at once. */
const BLOCK = 4;
/** No relief is higher or deeper than this many `roughnessMetres`: the sum of its shares above. */
const RELIEF_MOST = 0.6 + 0.28 + 0.6;
/**
 * The shape at every node of a lattice, x first, in units of `unitMetres`. Within two steps of the surface each value is
 * `rockShape`'s, to the bit. Farther away only its sign is right, and that is all its readers use: a block of nodes the
 * surface cannot reach takes the value at its centre, and the relief is left out. A quarter of the time (29 December).
 */
export function sampleRock<T extends Float32Array | Float64Array>(
  rock: SceneRock,
  out: T,
  nodes: readonly number[],
  first: readonly number[],
  step: readonly number[],
  unitMetres: number,
): T {
  const { bare, relief } = rockParts(rock),
    [nx, ny, nz] = nodes,
    most = Math.max(...step),
    reach = RELIEF_MOST * rock.roughnessMetres + 2 * most,
    clear = reach + (Math.sqrt(3) * (BLOCK - 1) * most) / 2;
  for (let k0 = 0; k0 < nz; k0 += BLOCK)
    for (let j0 = 0; j0 < ny; j0 += BLOCK)
      for (let i0 = 0; i0 < nx; i0 += BLOCK) {
        const half = (BLOCK - 1) / 2,
          middle = bare(
            first[0] + (i0 + half) * step[0],
            first[1] + (j0 + half) * step[1],
            first[2] + (k0 + half) * step[2],
          ),
          far = Math.abs(middle) > clear;
        for (let k = k0; k < Math.min(k0 + BLOCK, nz); k++)
          for (let j = j0; j < Math.min(j0 + BLOCK, ny); j++)
            for (let i = i0; i < Math.min(i0 + BLOCK, nx); i++) {
              let d = middle;
              if (!far) {
                const x = first[0] + i * step[0],
                  y = first[1] + j * step[1],
                  z = first[2] + k * step[2];
                d = bare(x, y, z);
                if (rock.roughnessMetres > 0 && Math.abs(d) <= Math.min(reach, 4 * rock.roughnessMetres))
                  d -= relief(x, y, z);
              }
              out[i + nx * (j + ny * k)] = d / unitMetres;
            }
      }
  return out;
}

/** Share of a box of water, metres, that the rock leaves free, summed over a fine lattice of points. */
export function freeVolume(rock: SceneRock, min: Vec3, max: Vec3, stepMetres = 0.008): number {
  const n = [0, 1, 2].map((a) => Math.max(1, Math.round((max[a] - min[a]) / stepMetres))),
    h = [0, 1, 2].map((a) => (max[a] - min[a]) / n[a]),
    skins = sampleRock(
      rock,
      new Float64Array(n[0] * n[1] * n[2]),
      n,
      min.map((v, a) => v + 0.5 * h[a]),
      h,
      Math.min(...h),
    );
  let free = 0;
  for (let at = 0; at < skins.length; at++) free += Math.min(1, Math.max(0, 0.5 + skins[at]));
  return free * h[0] * h[1] * h[2];
}
/** For the checks: how far the relief can move the surface. */
export const reliefReach = (rock: SceneRock) => RELIEF_REACH * rock.roughnessMetres;
