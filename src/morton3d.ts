/**
 * 3D Morton (Z-Order Curve) spatial hashing & subgroup-coalesced grid counting
 * for WebGPU PBF3D neighbor search.
 *
 * Interleaving the 10-bit coordinates (x, y, z) into a 30-bit Z-order key
 * keeps 3x3x3 neighborhood lookups spatially coherent in GPU L1/L2 caches
 * compared to linear row-major `x + (y + z*gh)*gw` indexing.
 *
 * For non-power-of-two grids `(gw, gh, gz)`, tiled Morton indexing partitions
 * the domain into 4x4x4 Morton micro-tiles (64 cells per tile, exact bijective
 * mapping for padded tile counts without inflating storage past a single tile
 * boundary), preserving spatial locality across arbitrary tank aspect ratios.
 */

export const MORTON_MAX_COORD_10 = 1023;
export const MORTON_TILE_BITS = 2; // 4x4x4 = 64 cells per Z-order micro-tile
export const MORTON_TILE_SIZE = 1 << MORTON_TILE_BITS; // 4

/** Spreads the lowest 10 bits of `v` with 2 zero bits between each bit. */
export function expandBits3D(v: number): number {
  let x = (v >>> 0) & 0x3ff;
  x = (x | (x << 16)) & 0x030000ff;
  x = (x | (x << 8)) & 0x0300f00f;
  x = (x | (x << 4)) & 0x030c30c3;
  x = (x | (x << 2)) & 0x09249249;
  return x >>> 0;
}

/** Compacts every 3rd bit of a 30-bit Morton code back to a 10-bit coordinate. */
export function compactBits3D(code: number): number {
  let x = (code >>> 0) & 0x09249249;
  x = (x | (x >>> 2)) & 0x030c30c3;
  x = (x | (x >>> 4)) & 0x0300f00f;
  x = (x | (x >>> 8)) & 0x030000ff;
  x = (x | (x >>> 16)) & 0x000003ff;
  return x >>> 0;
}

/** Encodes 10-bit integer coordinates (x, y, z) into a 30-bit Morton Z-order key. */
export function morton3Encode(x: number, y: number, z: number): number {
  return (
    (expandBits3D(x) | (expandBits3D(y) << 1) | (expandBits3D(z) << 2)) >>> 0
  );
}

/** Decodes a 30-bit Morton Z-order key back into (x, y, z). */
export function morton3Decode(code: number): [number, number, number] {
  return [
    compactBits3D(code),
    compactBits3D(code >>> 1),
    compactBits3D(code >>> 2),
  ];
}

/**
 * Bijective tiled Morton cell index for arbitrary 3D grids `(gw, gh, gz)`.
 * Divides space into 4×4×4 Morton micro-tiles (64 cells/tile) laid out in
 * macro-tile order, giving full 3D locality inside every 4³ block while
 * supporting arbitrary tank aspect ratios with tightly bounded cell count.
 */
export function tiledMortonCellCount(gw: number, gh: number, gz: number): number {
  const tw = Math.ceil(Math.max(1, Math.trunc(gw)) / MORTON_TILE_SIZE);
  const th = Math.ceil(Math.max(1, Math.trunc(gh)) / MORTON_TILE_SIZE);
  const tz = Math.ceil(Math.max(1, Math.trunc(gz)) / MORTON_TILE_SIZE);
  return tw * th * tz * (MORTON_TILE_SIZE ** 3);
}

export function tiledMortonCellId(
  cx: number,
  cy: number,
  cz: number,
  gw: number,
  gh: number,
  gz: number,
): number {
  const x = Math.min(Math.max(0, Math.trunc(cx)), Math.max(1, Math.trunc(gw)) - 1);
  const y = Math.min(Math.max(0, Math.trunc(cy)), Math.max(1, Math.trunc(gh)) - 1);
  const z = Math.min(Math.max(0, Math.trunc(cz)), Math.max(1, Math.trunc(gz)) - 1);
  const tw = Math.ceil(Math.max(1, Math.trunc(gw)) / MORTON_TILE_SIZE);
  const th = Math.ceil(Math.max(1, Math.trunc(gh)) / MORTON_TILE_SIZE);
  const tx = x >>> MORTON_TILE_BITS;
  const ty = y >>> MORTON_TILE_BITS;
  const tz = z >>> MORTON_TILE_BITS;
  const lx = x & (MORTON_TILE_SIZE - 1);
  const ly = y & (MORTON_TILE_SIZE - 1);
  const lz = z & (MORTON_TILE_SIZE - 1);
  const macro = tx + (ty + tz * th) * tw;
  const micro = morton3Encode(lx, ly, lz);
  return (macro << 6) | micro;
}

/**
 * Shared WGSL Morton 3D bit-interleaving and 4×4×4 tiled Z-order cell indexing.
 */
export const MORTON3_WGSL = /* wgsl */`
fn mortonExpand3D(v : u32) -> u32 {
  var x = v & 0x3ffu;
  x = (x | (x << 16u)) & 0x030000ffu;
  x = (x | (x << 8u))  & 0x0300f00fu;
  x = (x | (x << 4u))  & 0x030c30c3u;
  x = (x | (x << 2u))  & 0x09249249u;
  return x;
}
fn morton3Encode(x : u32, y : u32, z : u32) -> u32 {
  return mortonExpand3D(x) | (mortonExpand3D(y) << 1u) | (mortonExpand3D(z) << 2u);
}
fn tiledMortonCellId(cx : u32, cy : u32, cz : u32, gw : u32, gh : u32) -> u32 {
  let tw = (gw + 3u) >> 2u;
  let th = (gh + 3u) >> 2u;
  let macro = (cx >> 2u) + ((cy >> 2u) + (cz >> 2u) * th) * tw;
  let micro = morton3Encode(cx & 3u, cy & 3u, cz & 3u);
  return (macro << 6u) | micro;
}
`;

/**
 * Subgroup-coalesced particle grid counter (`enable subgroups`).
 *
 * Instead of every lane issuing a conflicting global `atomicAdd` into the same
 * spatial cell (up to 32–64 collisions per warp in dense water), active lanes
 * iteratively elect a leader cell via `subgroupBroadcastFirst`, count all
 * matching lanes with `subgroupBallot` + `countOneBits`, and issue ONE single
 * `atomicAdd` per unique cell per subgroup.
 */
export const kGridCountSubgroupBody = /* wgsl */`
@group(0) @binding(1) var<storage, read>       pos    : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read_write> gcount : array<atomic<u32>>;
@compute @workgroup_size(64)
fn main(
  @builtin(global_invocation_id) gid : vec3u,
  @builtin(subgroup_invocation_id) lane : u32
) {
  let i = gid.x;
  let isAlive = i < P.N && alive[i] != 0u;
  var myCell = 0xffffffffu;
  if (isAlive) { myCell = cellId(pos[i].xyz); }
  var pending = isAlive;
  // Bounded uniform rounds guarantee subgroup-uniform control flow under WGSL
  // static uniformity rules while coalescing up to 4 dominant cells per warp
  // into a single global atomicAdd each.
  for (var round = 0u; round < 4u; round++) {
    let activeMask = subgroupBallot(pending);
    var leaderLane = 0u;
    if (activeMask.x != 0u) { leaderLane = countTrailingZeros(activeMask.x); }
    else if (activeMask.y != 0u) { leaderLane = 32u + countTrailingZeros(activeMask.y); }
    else if (activeMask.z != 0u) { leaderLane = 64u + countTrailingZeros(activeMask.z); }
    else if (activeMask.w != 0u) { leaderLane = 96u + countTrailingZeros(activeMask.w); }
    let leaderCell = subgroupShuffle(myCell, leaderLane);
    let matches = pending && myCell == leaderCell;
    let matchMask = subgroupBallot(matches);
    let total = countOneBits(matchMask.x) + countOneBits(matchMask.y)
      + countOneBits(matchMask.z) + countOneBits(matchMask.w);
    if (total > 0u && lane == leaderLane && leaderCell < arrayLength(&gcount)) {
      atomicAdd(&gcount[leaderCell], total);
    }
    pending = pending && !matches;
  }
  if (pending && myCell < arrayLength(&gcount)) {
    atomicAdd(&gcount[myCell], 1u);
  }
}`;
