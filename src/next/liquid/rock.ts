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
    Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x1b873593) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
/** Smooth noise, -1 to 1, one lump per unit. */
export function lumps(x: number, y: number, z: number, seed: number): number {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = Math.floor(z),
    u = fade(x - i),
    v = fade(y - j),
    w = fade(z - k);
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const a = c & 1,
      b = (c >> 1) & 1,
      d = c >> 2;
    sum += (a ? u : 1 - u) * (b ? v : 1 - v) * (d ? w : 1 - w) * hash(i + a, j + b, k + d, seed);
  }
  return 2 * sum - 1;
}

const smoothMin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};

/** The relief reaches this many times `roughnessMetres` at most, either way. */
const RELIEF_REACH = 1.3;

/** The rock's own distance, metres. Close to the true one near the surface only: the lattice measures it again. */
export function rockShape(rock: SceneRock): (x: number, y: number, z: number) => number {
  const blocks = rock.blocks.map((block) => ({
    ...block,
    cy: Math.cos(block.yawRadians),
    sy: Math.sin(block.yawRadians),
    ct: Math.cos(block.tiltRadians),
    st: Math.sin(block.tiltRadians),
  }));
  const pools = rock.pools ?? [],
    rough = rock.roughnessMetres;
  return (x, y, z) => {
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
          Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
          Math.min(Math.max(qx, qy, qz), 0) -
          b.cornerMetres;
      d = d === Infinity ? box : smoothMin(d, box, rock.blendMetres);
    }
    for (const pool of pools) {
      const r = pool.radiusMetres,
        a = (x - pool.centerMetres[0]) / r[0],
        b = (y - pool.centerMetres[1]) / r[1],
        c = (z - pool.centerMetres[2]) / r[2];
      d = -smoothMin(-d, (Math.hypot(a, b, c) - 1) * Math.min(...r), rock.blendMetres / 2);
    }
    if (rough <= 0 || Math.abs(d) > 4 * rough) return d;
    const s = rock.seed,
      body = 0.6 * lumps(x / 0.13, y / 0.1, z / 0.13, s) + 0.28 * lumps(x / 0.055, y / 0.045, z / 0.055, s + 1),
      // Beds of the rock: a ledge every 4.5 cm or so, dipping towards the sea.
      bed = (y + 0.012 * lumps(x / 0.16, 0.5, z / 0.16, s + 2) + 0.3 * x - 0.16 * z) / 0.045,
      ledge = 0.3 * (1 + lumps(x / 0.09, y / 0.09, z / 0.09, s + 3)) * (2 * Math.abs(2 * (bed - Math.floor(bed)) - 1) - 1);
    return d - rough * (body + ledge);
  };
}

/** Share of a box of water, metres, that the rock leaves free, summed over a fine lattice of points. */
export function freeVolume(rock: SceneRock, min: Vec3, max: Vec3, stepMetres = 0.008): number {
  const shape = rockShape(rock),
    n = [0, 1, 2].map((a) => Math.max(1, Math.round((max[a] - min[a]) / stepMetres))),
    h = [0, 1, 2].map((a) => (max[a] - min[a]) / n[a]),
    skin = Math.min(...h);
  let free = 0;
  for (let k = 0; k < n[2]; k++)
    for (let j = 0; j < n[1]; j++)
      for (let i = 0; i < n[0]; i++) {
        const d = shape(min[0] + (i + 0.5) * h[0], min[1] + (j + 0.5) * h[1], min[2] + (k + 0.5) * h[2]);
        free += Math.min(1, Math.max(0, 0.5 + d / skin));
      }
  return free * h[0] * h[1] * h[2];
}
/** For the checks: how far the relief can move the surface. */
export const reliefReach = (rock: SceneRock) => RELIEF_REACH * rock.roughnessMetres;
