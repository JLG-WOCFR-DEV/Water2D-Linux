// N5: tile-compacted local redistance pass (4x4x4 tiles, 64 threads/workgroup).
// Builds occupied tile mask, dilates by the exact L1<=5 stencil halo (33 tile neighbours),
// compacts active and evicted tile lists in ascending index order via integer prefix sum,
// emits indirect dispatch arguments, clears evicted tiles to +PHI_FAR, and runs
// redistanceInit + 4x redistance strictly on active tiles (bit-exact with dense passes).

const PHI_FAR = 5.0;
const TILE_SIZE = 4u;
const SCAN_WG = 256u;

struct TileParams {
  dims: vec4u,   // nx, ny, nz, 0
  bDims: vec4u,  // bx, by, bz, tileCount
};

@group(0) @binding(0) var<uniform> TP: TileParams;
@group(0) @binding(1) var<storage, read> phiIn: array<f32>;
@group(0) @binding(2) var<storage, read_write> phiOut: array<f32>;
@group(0) @binding(3) var<storage, read> cellType: array<u32>;
@group(0) @binding(4) var<storage, read_write> rawMask: array<u32>;
@group(0) @binding(5) var<storage, read_write> activeMask: array<u32>;
@group(0) @binding(6) var<storage, read_write> prevMask: array<u32>;
@group(0) @binding(7) var<storage, read_write> evictMask: array<u32>;
@group(0) @binding(8) var<storage, read_write> activePrefix: array<u32>;
@group(0) @binding(9) var<storage, read_write> activeBlockSums: array<u32>;
@group(0) @binding(10) var<storage, read_write> activeBlockOffsets: array<u32>;
@group(0) @binding(11) var<storage, read_write> evictPrefix: array<u32>;
@group(0) @binding(12) var<storage, read_write> evictBlockSums: array<u32>;
@group(0) @binding(13) var<storage, read_write> evictBlockOffsets: array<u32>;
@group(0) @binding(14) var<storage, read_write> activeList: array<u32>;
@group(0) @binding(15) var<storage, read_write> evictList: array<u32>;
@group(0) @binding(16) var<storage, read_write> activeIndirect: array<u32>;
@group(0) @binding(17) var<storage, read_write> evictIndirect: array<u32>;
@group(0) @binding(18) var<storage, read_write> phiAlt: array<f32>;

fn tileCoord(b: u32) -> vec3u {
  let bx = TP.bDims.x;
  let by = TP.bDims.y;
  return vec3u(b % bx, (b / bx) % by, b / (bx * by));
}

fn tileIndex(t: vec3i) -> u32 {
  return u32(t.x) + TP.bDims.x * (u32(t.y) + TP.bDims.y * u32(t.z));
}

fn insideTile(t: vec3i) -> bool {
  return all(t >= vec3i(0)) && all(t < vec3i(TP.bDims.xyz));
}

fn insideCells(c: vec3i) -> bool {
  return all(c >= vec3i(0)) && all(c < vec3i(TP.dims.xyz));
}

fn cellIndex(c: vec3i) -> u32 {
  return u32(c.x) + TP.dims.x * (u32(c.y) + TP.dims.y * u32(c.z));
}

fn axisCell(a: i32) -> vec3i {
  return vec3i(select(0, 1, a == 0), select(0, 1, a == 1), select(0, 1, a == 2));
}

fn cellInTile(tileIdx: u32, lane: u32) -> vec3i {
  let tc = tileCoord(tileIdx);
  let local = vec3u(lane & 3u, (lane >> 2u) & 3u, lane >> 4u);
  return vec3i(tc * TILE_SIZE + local);
}

var<workgroup> wgOccupied: atomic<u32>;

@compute @workgroup_size(64)
fn markOccupiedTiles(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let b = group.x;
  if (b >= TP.bDims.w) { return; }
  if (lane == 0u) { atomicStore(&wgOccupied, 0u); }
  workgroupBarrier();
  let c = cellInTile(b, lane);
  if (insideCells(c)) {
    let idx = cellIndex(c);
    if (phiIn[idx] < PHI_FAR || cellType[idx] == 3u) {
      atomicStore(&wgOccupied, 1u);
    }
  }
  workgroupBarrier();
  if (lane == 0u) {
    rawMask[b] = atomicLoad(&wgOccupied);
  }
}

// Exact L1 <= 5 cell stencil halo for 4x4x4 tiles: 3x3x3 neighbourhood + 6 axial +-2 tiles (33 tiles).
@compute @workgroup_size(64)
fn dilateAndDiffTiles(@builtin(global_invocation_id) id: vec3u) {
  let b = id.x;
  if (b >= TP.bDims.w) { return; }
  let tc = vec3i(tileCoord(b));
  var keep = 0u;
  for (var dz = -1; dz <= 1; dz++) {
    for (var dy = -1; dy <= 1; dy++) {
      for (var dx = -1; dx <= 1; dx++) {
        let nb = tc + vec3i(dx, dy, dz);
        if (insideTile(nb) && rawMask[tileIndex(nb)] != 0u) {
          keep = 1u;
        }
      }
    }
  }
  if (keep == 0u) {
    for (var a = 0; a < 3; a++) {
      for (var s = -2; s <= 2; s += 4) {
        let nb = tc + s * axisCell(a);
        if (insideTile(nb) && rawMask[tileIndex(nb)] != 0u) {
          keep = 1u;
        }
      }
    }
  }
  let wasActive = prevMask[b];
  activeMask[b] = keep;
  evictMask[b] = select(0u, 1u, wasActive != 0u && keep == 0u);
  prevMask[b] = keep;
}

var<workgroup> scanA: array<u32, 256>;
var<workgroup> scanE: array<u32, 256>;

@compute @workgroup_size(256)
fn scanTileBlocks(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let idx = group.x * SCAN_WG + lane;
  let inRange = idx < TP.bDims.w;
  let aVal = select(0u, activeMask[idx], inRange);
  let eVal = select(0u, evictMask[idx], inRange);
  scanA[lane] = aVal;
  scanE[lane] = eVal;
  workgroupBarrier();
  for (var offset = 1u; offset < SCAN_WG; offset <<= 1u) {
    let addA = select(0u, scanA[lane - offset], lane >= offset);
    let addE = select(0u, scanE[lane - offset], lane >= offset);
    workgroupBarrier();
    scanA[lane] += addA;
    scanE[lane] += addE;
    workgroupBarrier();
  }
  if (inRange) {
    activePrefix[idx] = scanA[lane] - aVal;
    evictPrefix[idx] = scanE[lane] - eVal;
  }
  if (lane == SCAN_WG - 1u) {
    activeBlockSums[group.x] = scanA[lane];
    evictBlockSums[group.x] = scanE[lane];
  }
}

@compute @workgroup_size(256)
fn scanTileTotals(@builtin(local_invocation_index) lane: u32) {
  let blocks = (TP.bDims.w + SCAN_WG - 1u) / SCAN_WG;
  let inRange = lane < blocks;
  let aVal = select(0u, activeBlockSums[lane], inRange);
  let eVal = select(0u, evictBlockSums[lane], inRange);
  scanA[lane] = aVal;
  scanE[lane] = eVal;
  workgroupBarrier();
  for (var offset = 1u; offset < SCAN_WG; offset <<= 1u) {
    let addA = select(0u, scanA[lane - offset], lane >= offset);
    let addE = select(0u, scanE[lane - offset], lane >= offset);
    workgroupBarrier();
    scanA[lane] += addA;
    scanE[lane] += addE;
    workgroupBarrier();
  }
  if (inRange) {
    activeBlockOffsets[lane] = scanA[lane] - aVal;
    evictBlockOffsets[lane] = scanE[lane] - eVal;
  }
  if (lane == SCAN_WG - 1u) {
    activeIndirect[0] = scanA[lane];
    activeIndirect[1] = 1u;
    activeIndirect[2] = 1u;
    activeIndirect[3] = 0u;
    evictIndirect[0] = scanE[lane];
    evictIndirect[1] = 1u;
    evictIndirect[2] = 1u;
    evictIndirect[3] = 0u;
  }
}

@compute @workgroup_size(64)
fn scatterTileLists(@builtin(global_invocation_id) id: vec3u) {
  let b = id.x;
  if (b >= TP.bDims.w) { return; }
  let blk = b / SCAN_WG;
  if (activeMask[b] != 0u) {
    activeList[activePrefix[b] + activeBlockOffsets[blk]] = b;
  }
  if (evictMask[b] != 0u) {
    evictList[evictPrefix[b] + evictBlockOffsets[blk]] = b;
  }
}

@compute @workgroup_size(64)
fn clearEvictedTiles(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let b = evictList[group.x];
  let c = cellInTile(b, lane);
  if (!insideCells(c)) { return; }
  let idx = cellIndex(c);
  phiOut[idx] = PHI_FAR;
  phiAlt[idx] = PHI_FAR;
}

fn crossingDistance(c: vec3i, value: f32) -> f32 {
  var inverse = 0.0;
  for (var a = 0; a < 3; a++) {
    var theta = 2.0;
    for (var s = -1; s <= 1; s += 2) {
      let nb = c + s * axisCell(a);
      if (!insideCells(nb) || cellType[cellIndex(nb)] == 3u) { continue; }
      let other = phiIn[cellIndex(nb)];
      if ((other < 0.0) != (value < 0.0)) { theta = min(theta, value / (value - other)); }
    }
    if (theta <= 1.0) { let t = max(theta, 1e-3); inverse += 1.0 / (t * t); }
  }
  return select(-1.0, 1.0 / sqrt(inverse), inverse > 0.0);
}

@compute @workgroup_size(64)
fn redistanceInitTiled(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let b = activeList[group.x];
  let c = cellInTile(b, lane);
  if (!insideCells(c)) { return; }
  let idx = cellIndex(c);
  let value = phiIn[idx];
  if (cellType[idx] == 3u) { phiOut[idx] = value; return; }
  let sign = select(1.0, -1.0, value < 0.0);
  let d = crossingDistance(c, value);
  phiOut[idx] = sign * select(PHI_FAR, d, d >= 0.0);
}

@compute @workgroup_size(64)
fn redistanceTiled(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let b = activeList[group.x];
  let c = cellInTile(b, lane);
  if (!insideCells(c)) { return; }
  let idx = cellIndex(c);
  let value = phiIn[idx];
  if (cellType[idx] == 3u) { phiOut[idx] = value; return; }
  var near = vec3f(PHI_FAR);
  for (var a = 0; a < 3; a++) {
    for (var s = -1; s <= 1; s += 2) {
      let nb = c + s * axisCell(a);
      if (!insideCells(nb) || cellType[cellIndex(nb)] == 3u) { continue; }
      let other = phiIn[cellIndex(nb)];
      if ((other < 0.0) != (value < 0.0)) { phiOut[idx] = value; return; }
      near[a] = min(near[a], abs(other));
    }
  }
  let a0 = min(near.x, min(near.y, near.z));
  let a2 = max(near.x, max(near.y, near.z));
  let a1 = near.x + near.y + near.z - a0 - a2;
  var d = a0 + 1.0;
  if (d > a1) {
    d = 0.5 * (a0 + a1 + sqrt(max(2.0 - (a0 - a1) * (a0 - a1), 0.0)));
    if (d > a2) {
      let t = a0 + a1 + a2;
      d = (t + sqrt(max(t * t - 3.0 * (a0 * a0 + a1 * a1 + a2 * a2 - 1.0), 0.0))) / 3.0;
    }
  }
  phiOut[idx] = select(1.0, -1.0, value < 0.0) * min(min(abs(value), d), PHI_FAR);
}
