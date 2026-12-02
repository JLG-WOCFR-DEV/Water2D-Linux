import { BODY_WATER_HEIGHT_WGSL, BODY_SURFACE_COLUMNS_WGSL, SURFBOARD_GEOMETRY_WGSL, VOLUMETRIC_BUOYANCY_WGSL } from '../../floatingBodies3d';
import { HEAD, NBR_BODY, WW_P, CORNERS_PER_PARTICLE, MAX_BODIES_3 } from './head';
import { BUBBLE_WGSL } from '../../bubblePhysics3d';
import { MAX_ROCKS } from '../../renderSafety';
import { WATER_LEVEL_GRID_3D, WATER_LEVEL_SCALE_3D } from '../../waterLevel3d';
import { DUCK_PROXY_GEOMETRY_WGSL, DUCK_PROXY_VOLUME_WGSL } from '../../duckProxy3d';
import { kGridCountSubgroupBody } from '../../morton3d';

// ---- grille ----
export const kGridCount = HEAD + `
@group(0) @binding(1) var<storage, read>       pos    : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read_write> gcount : array<atomic<u32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  atomicAdd(&gcount[cellId(pos[i].xyz)], 1u);
}`;

/** Subgroup-coalesced cell counter (requires optional WebGPU `subgroups` feature). */
export const kGridCountSubgroup = 'enable subgroups;\n' + HEAD + kGridCountSubgroupBody;

/**
 * Exclusive scan of one 512-value block per workgroup. The same pipeline is
 * used recursively for cell counts and for every level of block sums.
 *
 * `dst` contains block-local prefixes after this pass; `blockSums` feeds the
 * next hierarchy level. A later kGridScanAdd pass propagates global offsets.
 */
export const kGridScan = `
struct GridScanParams {
  count : u32,
  _pad0 : u32,
  _pad1 : u32,
  _pad2 : u32,
};
@group(0) @binding(0) var<uniform> S : GridScanParams;
@group(0) @binding(1) var<storage, read>       src       : array<u32>;
@group(0) @binding(2) var<storage, read_write> dst       : array<u32>;
@group(0) @binding(3) var<storage, read_write> blockSums : array<u32>;
var<workgroup> part : array<u32, 512>;
@compute @workgroup_size(256)
fn main(
  @builtin(local_invocation_id) lid : vec3u,
  @builtin(workgroup_id) wid : vec3u
) {
  let tid = lid.x;
  let count = min(S.count, min(arrayLength(&src), arrayLength(&dst)));
  let base = wid.x * 512u;
  let lo = base + tid;
  let hi = lo + 256u;
  part[tid] = 0u;
  part[tid + 256u] = 0u;
  if (lo < count) { part[tid] = src[lo]; }
  if (hi < count) { part[tid + 256u] = src[hi]; }
  workgroupBarrier();

  // Inclusive Hillis-Steele scan. Reads happen before the first barrier and
  // writes after it, so every iteration observes one immutable prior stage.
  for (var d = 1u; d < 512u; d <<= 1u) {
    var addLo = 0u;
    var addHi = 0u;
    if (tid >= d) { addLo = part[tid - d]; }
    if (tid + 256u >= d) { addHi = part[tid + 256u - d]; }
    workgroupBarrier();
    part[tid] += addLo;
    part[tid + 256u] += addHi;
    workgroupBarrier();
  }

  var exclusiveLo = 0u;
  if (tid > 0u) { exclusiveLo = part[tid - 1u]; }
  let exclusiveHi = part[tid + 255u];
  if (lo < count) { dst[lo] = exclusiveLo; }
  if (hi < count) { dst[hi] = exclusiveHi; }
  if (tid == 255u && wid.x < arrayLength(&blockSums)) {
    blockSums[wid.x] = part[511];
  }
  // The former 2D-style guard was:
  // min(GRID_MAX, arrayLength(&gcount))
}`;

/**
 * Same 512-value exclusive scan, using subgroup collectives when the optional
 * WebGPU `subgroups` feature was requested on the device. Each lane owns one
 * adjacent pair; subgroup totals are combined through a tiny shared array.
 */
export const kGridScanSubgroup = `
enable subgroups;
struct GridScanParams {
  count : u32,
  _pad0 : u32,
  _pad1 : u32,
  _pad2 : u32,
};
@group(0) @binding(0) var<uniform> S : GridScanParams;
@group(0) @binding(1) var<storage, read>       src       : array<u32>;
@group(0) @binding(2) var<storage, read_write> dst       : array<u32>;
@group(0) @binding(3) var<storage, read_write> blockSums : array<u32>;
// WebGPU implementations may expose subgroups smaller than a warp/wave.
var<workgroup> subgroupTotals : array<u32, 128>;
@compute @workgroup_size(256)
fn main(
  @builtin(local_invocation_id) lid : vec3u,
  @builtin(workgroup_id) wid : vec3u,
  @builtin(subgroup_size) subgroupSize : u32,
  @builtin(subgroup_invocation_id) subgroupLane : u32
) {
  let tid = lid.x;
  let subgroupId = tid / subgroupSize;
  let subgroupCount = (256u + subgroupSize - 1u) / subgroupSize;
  let count = min(S.count, min(arrayLength(&src), arrayLength(&dst)));
  let base = wid.x * 512u;
  let lo = base + tid * 2u;
  let hi = lo + 1u;
  var loValue = 0u;
  var hiValue = 0u;
  if (lo < count) { loValue = src[lo]; }
  if (hi < count) { hiValue = src[hi]; }

  let pairValue = loValue + hiValue;
  let pairPrefix = subgroupExclusiveAdd(pairValue);
  let subgroupTotal = subgroupAdd(pairValue);
  if (subgroupLane == subgroupSize - 1u) {
    subgroupTotals[subgroupId] = subgroupTotal;
  }
  workgroupBarrier();

  if (tid == 0u) {
    var running = 0u;
    for (var i = 0u; i < subgroupCount; i++) {
      let value = subgroupTotals[i];
      subgroupTotals[i] = running;
      running += value;
    }
    if (wid.x < arrayLength(&blockSums)) { blockSums[wid.x] = running; }
  }
  workgroupBarrier();

  let prefix = subgroupTotals[subgroupId] + pairPrefix;
  if (lo < count) { dst[lo] = prefix; }
  if (hi < count) { dst[hi] = prefix + loValue; }
}`;

/** Adds the already-scanned parent-block offset to every local prefix. */
export const kGridScanAdd = `
struct GridScanParams {
  count : u32,
  _pad0 : u32,
  _pad1 : u32,
  _pad2 : u32,
};
@group(0) @binding(0) var<uniform> S : GridScanParams;
@group(0) @binding(1) var<storage, read_write> data    : array<u32>;
@group(0) @binding(2) var<storage, read>       offsets : array<u32>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  let count = min(S.count, arrayLength(&data));
  if (i >= count) { return; }
  let block = i / 512u;
  if (block < arrayLength(&offsets)) {
    data[i] += offsets[block];
  }
}`;

/** Publishes the sentinel prefix, initializes scatter cursors and counters. */
export const kGridScanFinalize = `
struct GridScanParams {
  count : u32,
  _pad0 : u32,
  _pad1 : u32,
  _pad2 : u32,
};
@group(0) @binding(0) var<uniform> S : GridScanParams;
@group(0) @binding(1) var<storage, read>       gcount   : array<u32>;
@group(0) @binding(2) var<storage, read_write> gstart   : array<u32>;
@group(0) @binding(3) var<storage, read_write> gcur     : array<u32>;
@group(0) @binding(4) var<storage, read_write> counters : array<atomic<u32>>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let startCapacity = max(arrayLength(&gstart), 1u) - 1u;
  let count = min(S.count, min(arrayLength(&gcount), min(arrayLength(&gcur), startCapacity)));
  let i = gid.x;
  if (i < count) { gcur[i] = gstart[i]; }
  if (i == 0u) {
    var total = 0u;
    if (count > 0u) { total = gstart[count - 1u] + gcount[count - 1u]; }
    gstart[count] = total;
    atomicStore(&counters[1], total);
  }
}`;

export const kGridScatter = HEAD + `
@group(0) @binding(1) var<storage, read>       pos   : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive : array<u32>;
@group(0) @binding(3) var<storage, read_write> gcur  : array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> sidx  : array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let slot = atomicAdd(&gcur[cellId(pos[i].xyz)], 1u);
  if (slot < min(CAPC, arrayLength(&sidx))) { sidx[slot] = i; }
}`;

/** Stable neighbour order after atomic scatter, without an occupancy cap or scratch buffer. */
export const kGridOrder = `
@group(0) @binding(0) var<storage, read> starts: array<u32>;
@group(0) @binding(1) var<storage, read_write> ids: array<u32>;
fn sift(first: u32, count: u32, initialRoot: u32) {
  var root = initialRoot;
  loop {
    var child = root * 2u + 1u;
    if (child >= count) { break; }
    if (child + 1u < count) {
      if (ids[first + child] < ids[first + child + 1u]) { child++; }
    }
    if (ids[first + root] >= ids[first + child]) { break; }
    let value = ids[first + root];
    ids[first + root] = ids[first + child];
    ids[first + child] = value;
    root = child;
  }
}
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) group: vec3u,
        @builtin(num_workgroups) groups: vec3u,
        @builtin(local_invocation_id) local: vec3u) {
  let cell = (group.y * groups.x + group.x) * 64u + local.x;
  if (cell + 1u >= arrayLength(&starts)) { return; }
  let first = starts[cell]; let end = starts[cell + 1u];
  if (end <= first || end > arrayLength(&ids)) { return; }
  let count = end - first;
  // One invocation owns each disjoint cell. Heapsort has O(m log m) worst-case work.
  for (var root = count / 2u; root > 0u; root--) { sift(first, count, root - 1u); }
  for (var remaining = count - 1u; remaining > 0u; remaining--) {
    let value = ids[first];
    ids[first] = ids[first + remaining]; ids[first + remaining] = value;
    sift(first, remaining, 0u);
  }
}`;

/**
 * Réordonnancement physique, moitié A : positions courantes/prédites et masque.
 * La permutation vient du scatter et la sentinelle gstart[nCells] donne le
 * nombre actif réel, qui peut être inférieur à P.N pendant émission/vidange.
 */
export const kGridReorderA = HEAD + `
@group(0) @binding(1) var<storage, read>       sidx       : array<u32>;
@group(0) @binding(2) var<storage, read>       gstart     : array<u32>;
@group(0) @binding(3) var<storage, read>       pv          : array<vec4f>;
@group(0) @binding(4) var<storage, read>       qq          : array<vec4f>;
@group(0) @binding(5) var<storage, read_write> pvSorted    : array<vec4f>;
@group(0) @binding(6) var<storage, read_write> qqSorted    : array<vec4f>;
@group(0) @binding(7) var<storage, read_write> aliveSorted : array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N) { return; }
  let nCells = min(P.gw * P.gh * P.gz, max(arrayLength(&gstart), 1u) - 1u);
  let activeN = min(P.N, gstart[nCells]);
  if (i < activeN) {
    let src = sidx[i];
    if (src < P.N && src < arrayLength(&pv) && src < arrayLength(&qq)) {
      pvSorted[i] = pv[src];
      qqSorted[i] = qq[src];
      aliveSorted[i] = 1u;
      return;
    }
  }
  pvSorted[i] = vec4f(0.0);
  qqSorted[i] = vec4f(0.0);
  aliveSorted[i] = 0u;
}`;

/** Réordonnancement moitié B : vitesses, vitesse prédite et index identitaire. */
export const kGridReorderB = HEAD + `
@group(0) @binding(1) var<storage, read_write> sidx     : array<u32>;
@group(0) @binding(2) var<storage, read>       gstart   : array<u32>;
@group(0) @binding(3) var<storage, read>       velBuf   : array<vec4f>;
@group(0) @binding(4) var<storage, read>       qv       : array<vec4f>;
@group(0) @binding(5) var<storage, read_write> velSorted: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> qvSorted : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N) { return; }
  let nCells = min(P.gw * P.gh * P.gz, max(arrayLength(&gstart), 1u) - 1u);
  let activeN = min(P.N, gstart[nCells]);
  if (i < activeN) {
    let src = sidx[i];
    if (src < P.N && src < arrayLength(&velBuf) && src < arrayLength(&qv)) {
      velSorted[i] = velBuf[src];
      qvSorted[i] = qv[src];
      // Après le gather, les plages de cellules pointent directement dans les
      // tableaux physiques : les kernels voisins gardent leur contrat sidx[e].
      sidx[i] = i;
      return;
    }
  }
  velSorted[i] = vec4f(0.0);
  qvSorted[i] = vec4f(0.0);
}`;

// ---- prédiction (+ force souris le long du ray caméra) ----
export const kPredict = HEAD + `
struct MouseU {
  on    : f32,
  roX   : f32, roY : f32, roZ : f32,
  dX    : f32, dY  : f32, dZ  : f32,
  mvX   : f32, mvY : f32, mvZ : f32,
  rad   : f32,
  force : f32,
};
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       velBuf : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> qq     : array<vec4f>;
@group(0) @binding(4) var<storage, read_write> qv     : array<vec4f>;
@group(0) @binding(5) var<storage, read>       alive  : array<u32>;
@group(0) @binding(6) var<uniform> Mouse : MouseU;
@group(0) @binding(7) var<storage, read> obst  : array<vec4f>;

fn projectBox(xIn : vec3f) -> vec3f {
  var x = confineBox(xIn);
  for (var k = 0u; k < min(P.obstN, MAX_OBSTC); k++) {
    let o = obst[k];
    let rr = o.w + 3.0;
    let dxy = x - o.xyz;
    let d2 = dot(dxy, dxy);
    if (d2 < rr * rr && d2 > 1e-9) {
      x = o.xyz + normalize(dxy) * rr;
    }
  }
  return confineBox(x);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  var vel = velBuf[i].xyz;
  let boxCenter = 0.5 * vec3f(P.minX + P.maxX, P.minY + P.maxY, P.minZ + P.maxZ);
  if ((P.mode & MODE_GRAV_SPHERE) != 0u) {
    let toC = boxCenter - pv[i].xyz;
    let distC = length(toC);
    if (distC > 6.0) {
      vel += (toC / distC) * (P.grav * 0.85) * P.dt;
    }
    vel *= 0.996;
  } else if ((P.mode & MODE_GRAV_ZERO) != 0u) {
    // Microgravity: gentle centering spring so the floating water orb stays in view.
    let toC = boxCenter - pv[i].xyz;
    vel += toC * 0.45 * P.dt;
    vel *= 0.996;
  } else if ((P.mode & MODE_GRAV_INVERT) != 0u) {
    vel.y += P.grav * P.dt;
  } else if ((P.mode & MODE_GRAV_TILT) != 0u) {
    vel.x += P.grav * 0.55 * P.dt;
    vel.y -= P.grav * 0.84 * P.dt;
  } else {
    vel.y -= P.grav * P.dt;
  }
  let impulse = Mouse.force;
  if (impulse > 0.01) {
    let ro = vec3f(Mouse.roX, Mouse.roY, Mouse.roZ);
    let rd = normalize(vec3f(Mouse.dX, Mouse.dY, Mouse.dZ));
    let t = dot(pv[i].xyz - ro, rd);
    let cp = ro + rd * max(t, 0.0);
    let dxy = pv[i].xyz - cp;
    let r2 = dot(dxy, dxy);
    let rr = Mouse.rad * Mouse.rad;
    if (r2 < rr && t > 0.0) {
      let fall = 1.0 - r2 / rr;
      vel += vec3f(Mouse.mvX, Mouse.mvY, Mouse.mvZ) * fall * P.dt * (14.0 + 6.0 * step(1.0, P.tension)) * impulse;
      let l = sqrt(r2);
      if (l > 1e-4 && l < Mouse.rad * 0.45) {
        vel += (dxy / l) * fall * P.dt * 180.0 * impulse;
      }
    }
  }
  let sp = length(vel);
  if (sp > MAXSPD) { vel *= MAXSPD / sp; }
  qv[i] = vec4f(vel, 0.0);
  qq[i] = vec4f(projectBox(pv[i].xyz + vel * P.dt), 0.0);
}`;

// ---- lambda ----
export const kLambda = HEAD + `
@group(0) @binding(1) var<storage, read>       qq      : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive   : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart  : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx    : array<u32>;
@group(0) @binding(5) var<storage, read_write> lam     : array<f32>;
@group(0) @binding(6) var<storage, read_write> counters: array<atomic<u32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
` + NBR_BODY.replace('POS_SRC', 'qq') + `
  var rho = poly6(0.0);
  var neighborCount = 0u;
  let rho0 = rhoTarget();
  var sgx = 0.0; var sgy = 0.0; var sgz = 0.0; var s2 = 0.0;
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
          let j = sidx[e];
          if (j == i) { continue; }
          let dxyz = xi - qq[j].xyz;
          let r2 = dot(dxyz, dxyz);
          if (r2 >= HR2) { continue; }
          rho += poly6(r2);
          let r = sqrt(r2) + 1e-6;
          let g = K_SPKY * (HRAD - r) * (HRAD - r) / r / rho0;
          let gv = g * dxyz;
          s2 += dot(gv, gv);
          sgx -= gv.x; sgy -= gv.y; sgz -= gv.z;
        }
      }
    }
  }
  s2 += sgx * sgx + sgy * sgy + sgz * sgz;
  lam[i] = -((rho / rho0) - 1.0) / (s2 + LAMBDA_EPS);
  atomicMax(&counters[2], bitcast<u32>(abs(lam[i])));
  let densityRelativeError = abs((rho / rho0) - 1.0);
  atomicMax(&counters[4], bitcast<u32>(densityRelativeError));
  // Mean absolute error, fixed point 1/4096. The clamp keeps the accumulated
  // value below u32 even at 100 k particles and four diagnostic iterations.
  atomicAdd(&counters[6], u32(round(clamp(densityRelativeError, 0.0, 1.0) * 4096.0)));
  atomicAdd(&counters[7], 1u);
}`;

// Diagnostic hors boucle produit : densité sur positions corrigées et grille exacte.
export const kDensityAudit = HEAD + `
@group(0) @binding(1) var<storage, read>       pv      : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive   : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart  : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx    : array<u32>;
@group(0) @binding(5) var<storage, read_write> counters: array<atomic<u32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
` + NBR_BODY.replace('POS_SRC', 'pv') + `
  var rho = poly6(0.0);
  var neighborCount = 0u;
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
          let j = sidx[e];
          if (j == i) { continue; }
          let dxyz = xi - pv[j].xyz;
          let r2 = dot(dxyz, dxyz);
          if (r2 >= HR2) { continue; }
          neighborCount++;
          rho += poly6(r2);
        }
      }
    }
  }
  let densitySignedError = (rho / rhoTarget()) - 1.0;
  let densityRelativeError = abs(densitySignedError);
  atomicMax(&counters[4], bitcast<u32>(densityRelativeError));
  atomicAdd(&counters[6], u32(round(clamp(densityRelativeError, 0.0, 1.0) * 4096.0)));
  atomicAdd(&counters[7], 1u);
  // An infinite S=16 lattice has 26 neighbours inside h=28. Keeping at least
  // 18 excludes the intentionally under-dense free surface from convergence.
  if (neighborCount >= 18u) {
    atomicMax(&counters[11], bitcast<u32>(densityRelativeError));
    atomicAdd(&counters[12], u32(round(clamp(densityRelativeError, 0.0, 1.0) * 4096.0)));
    atomicAdd(&counters[13], 1u);
    if (densitySignedError >= 0.0) {
      atomicAdd(&counters[14], u32(round(clamp(densitySignedError, 0.0, 1.0) * 4096.0)));
    } else {
      atomicAdd(&counters[15], u32(round(clamp(-densitySignedError, 0.0, 1.0) * 4096.0)));
    }
  }
}`;

// ---- IPBF implicite expérimental (Diaz et al. 2025) ----
// Une première passe publie les contraintes comprimées. La seconde minimise
// l'énergie locale de toutes les contraintes influencées par la particule i.
export const kIpbfConstraint = HEAD + `
@group(0) @binding(1) var<storage, read>       qq      : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive   : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart  : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx    : array<u32>;
@group(0) @binding(5) var<storage, read_write> constraint : array<f32>;
@group(0) @binding(6) var<storage, read_write> counters: array<atomic<u32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
` + NBR_BODY.replace('POS_SRC', 'qq') + `
  var rho = poly6(0.0);
  var neighborCount = 0u;
  let rho0 = rhoTarget();
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let cell = u32(dx + (dy + dz * gy) * gx);
        for (var entry = gstart[cell]; entry < min(gstart[cell + 1u], gstart[cell] + MAX_CELL_CANDIDATES); entry++) {
          let j = sidx[entry];
          if (j == i) { continue; }
          let r2 = dot(xi - qq[j].xyz, xi - qq[j].xyz);
          if (r2 < HR2) { rho += poly6(r2); neighborCount++; }
        }
      }
    }
  }
  let signedError = (rho / rho0) - 1.0;
  let absoluteError = abs(signedError);
  let keepInteriorTension = (P.mode & MODE_IPBF_INTERIOR) != 0u && neighborCount >= IPBF_INTERIOR_NEIGHBORS;
  constraint[i] = select(max(signedError, 0.0), signedError, keepInteriorTension);
  atomicMax(&counters[2], bitcast<u32>(abs(constraint[i])));
  atomicMax(&counters[4], bitcast<u32>(absoluteError));
  atomicAdd(&counters[6], u32(round(clamp(absoluteError, 0.0, 1.0) * 4096.0)));
  atomicAdd(&counters[7], 1u);
}`;

export const kIpbfNewton = HEAD + `
@group(0) @binding(1) var<storage, read>       qq         : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive      : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart     : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx       : array<u32>;
@group(0) @binding(5) var<storage, read>       constraint : array<f32>;
@group(0) @binding(6) var<storage, read_write> dOut       : array<vec4f>;
@group(0) @binding(7) var<storage, read>       obst       : array<vec4f>;
fn projectBoxIpbf(xIn : vec3f) -> vec3f {
  var x = confineBox(xIn);
  for (var k = 0u; k < min(P.obstN, MAX_OBSTC); k++) {
    let o = obst[k];
    let rr = o.w + 3.0;
    let dxyz = x - o.xyz;
    let d2 = dot(dxyz, dxyz);
    if (d2 < rr * rr && d2 > 1e-9) { x = o.xyz + normalize(dxyz) * rr; }
  }
  return confineBox(x);
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
` + NBR_BODY.replace('POS_SRC', 'qq') + `
  let invRho0 = 1.0 / rhoTarget();
  var selfGrad = vec3f(0.0);
  var selfHess = mat3x3f(vec3f(0.0), vec3f(0.0), vec3f(0.0));
  var energyGrad = vec3f(0.0);
  var energyHess = mat3x3f(vec3f(0.0), vec3f(0.0), vec3f(0.0));
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let cell = u32(dx + (dy + dz * gy) * gx);
        for (var entry = gstart[cell]; entry < min(gstart[cell + 1u], gstart[cell] + MAX_CELL_CANDIDATES); entry++) {
          let j = sidx[entry];
          if (j == i) { continue; }
          let dxyz = xi - qq[j].xyz;
          let r2 = dot(dxyz, dxyz);
          if (r2 >= HR2) { continue; }
          // Pour C_j, dériver W(x_j-x_i) par rapport à x_i produit le même
          // gradient radial que dériver W(x_i-x_j) par rapport à x_i.
          let gradCj = poly6Grad(dxyz) * invRho0;
          let hessCj = poly6Hessian(dxyz) * invRho0;
          selfGrad += gradCj;
          selfHess += hessCj;
          let cj = constraint[j];
          if (abs(cj) > 1e-8) {
            energyGrad += cj * gradCj;
            energyHess += ipbfHessianTerm(cj, gradCj, hessCj);
          }
        }
      }
    }
  }
  let selfConstraint = constraint[i];
  if (abs(selfConstraint) > 1e-8) {
    energyGrad += selfConstraint * selfGrad;
    energyHess += ipbfHessianTerm(selfConstraint, selfGrad, selfHess);
  }
  var step = solveIpbf3(energyHess, -energyGrad) * IPBF_RELAX;
  // Garde-fou Water2D : le voisinage n'est reconstruit qu'au pas suivant.
  // La relaxation 1/2 reste celle du papier; cette borne évite de sortir de
  // plus d'une demi-cellule pendant une itération Jacobi.
  let stepLength = length(step);
  if (stepLength > S * 0.45) { step *= S * 0.45 / stepLength; }
  dOut[i] = vec4f(projectBoxIpbf(xi + step), 0.0);
}`;

// Dernière itération avec solution alternative plus souple (alpha*=1/1000),
// utilisée ensuite uniquement pour retirer l'énergie cinétique excédentaire.
export const kIpbfNewtonDamped = HEAD + `
@group(0) @binding(1) var<storage, read>       qq         : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive      : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart     : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx       : array<u32>;
@group(0) @binding(5) var<storage, read>       constraint : array<f32>;
@group(0) @binding(6) var<storage, read_write> dOut       : array<vec4f>;
@group(0) @binding(7) var<storage, read>       inertial   : array<vec4f>;
@group(0) @binding(8) var<storage, read_write> softOut    : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
` + NBR_BODY.replace('POS_SRC', 'qq') + `
  let invRho0 = 1.0 / rhoTarget();
  var selfGrad = vec3f(0.0);
  var selfHess = mat3x3f(vec3f(0.0), vec3f(0.0), vec3f(0.0));
  var energyGrad = vec3f(0.0);
  var energyHess = mat3x3f(vec3f(0.0), vec3f(0.0), vec3f(0.0));
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let cell = u32(dx + (dy + dz * gy) * gx);
        for (var entry = gstart[cell]; entry < min(gstart[cell + 1u], gstart[cell] + MAX_CELL_CANDIDATES); entry++) {
          let j = sidx[entry];
          if (j == i) { continue; }
          let dxyz = xi - qq[j].xyz;
          if (dot(dxyz, dxyz) >= HR2) { continue; }
          let gradCj = poly6Grad(dxyz) * invRho0;
          let hessCj = poly6Hessian(dxyz) * invRho0;
          selfGrad += gradCj;
          selfHess += hessCj;
          let cj = constraint[j];
          if (abs(cj) > 1e-8) {
            energyGrad += cj * gradCj;
            energyHess += ipbfHessianTerm(cj, gradCj, hessCj);
          }
        }
      }
    }
  }
  let selfConstraint = constraint[i];
  if (abs(selfConstraint) > 1e-8) {
    energyGrad += selfConstraint * selfGrad;
    energyHess += ipbfHessianTerm(selfConstraint, selfGrad, selfHess);
  }
  var stiffStep = solveIpbf3(energyHess, -energyGrad) * IPBF_RELAX;
  let inertiaScale = IPBF_DAMP_ALPHA / max(P.dt * P.dt, 1e-8);
  var softHess = energyHess;
  softHess[0][0] += inertiaScale;
  softHess[1][1] += inertiaScale;
  softHess[2][2] += inertiaScale;
  let softGrad = energyGrad + inertiaScale * (xi - inertial[i].xyz);
  var softStep = solveIpbf3(softHess, -softGrad) * IPBF_RELAX;
  let stiffLength = length(stiffStep);
  if (stiffLength > S * 0.45) { stiffStep *= S * 0.45 / stiffLength; }
  let softLength = length(softStep);
  if (softLength > S * 0.45) { softStep *= S * 0.45 / softLength; }
  dOut[i] = vec4f(xi + stiffStep, 0.0);
  softOut[i] = vec4f(xi + softStep, 0.0);
}`;

export const kIpbfApplyDamped = HEAD + `
@group(0) @binding(1) var<storage, read_write> qq      : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive   : array<u32>;
@group(0) @binding(3) var<storage, read>       dIn     : array<vec4f>;
@group(0) @binding(4) var<storage, read_write> softPos : array<vec4f>;
@group(0) @binding(5) var<storage, read>       obst    : array<vec4f>;
fn projectBoxIpbfDamped(xIn : vec3f) -> vec3f {
  var x = confineBox(xIn);
  for (var k = 0u; k < min(P.obstN, MAX_OBSTC); k++) {
    let o = obst[k];
    let rr = o.w + 3.0;
    let dxyz = x - o.xyz;
    let d2 = dot(dxyz, dxyz);
    if (d2 < rr * rr && d2 > 1e-9) { x = o.xyz + normalize(dxyz) * rr; }
  }
  return confineBox(x);
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  qq[i] = vec4f(projectBoxIpbfDamped(dIn[i].xyz), 0.0);
  softPos[i] = vec4f(projectBoxIpbfDamped(softPos[i].xyz), 0.0);
}`;

export const kIpbfApply = HEAD + `
@group(0) @binding(1) var<storage, read_write> qq    : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive : array<u32>;
@group(0) @binding(3) var<storage, read>       dIn   : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  qq[i] = vec4f(dIn[i].xyz, 0.0);
}`;

// ---- delta de position ----
export const kDeltaCalc = HEAD + `
@group(0) @binding(1) var<storage, read>       qq     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx   : array<u32>;
@group(0) @binding(5) var<storage, read>       lam    : array<f32>;
@group(0) @binding(6) var<storage, read_write> dOut   : array<vec4f>;
@group(0) @binding(7) var<storage, read>       obst   : array<vec4f>;
@group(0) @binding(8) var<storage, read_write> qPrev  : array<vec4f>;
fn projectBoxD(xIn : vec3f) -> vec3f {
  var x = confineBox(xIn);
  for (var k = 0u; k < min(P.obstN, MAX_OBSTC); k++) {
    let o = obst[k];
    let rr = o.w + 3.0;
    let dxy = x - o.xyz;
    let d2 = dot(dxy, dxy);
    if (d2 < rr * rr && d2 > 1e-9) {
      x = o.xyz + normalize(dxy) * rr;
    }
  }
  return confineBox(x);
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
` + NBR_BODY.replace('POS_SRC', 'qq') + `
  var dl = vec3f(0.0);
  let rho0 = rhoTarget();
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
          let j = sidx[e];
          if (j == i) { continue; }
          let dxyz = xi - qq[j].xyz;
          let r2 = dot(dxyz, dxyz);
          if (r2 >= HR2 || r2 < 1e-12) { continue; }
          let r = sqrt(r2);
          let g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
          var sc = 0.0;
          if (SCORR_W > 0.0) {
            let t = poly6(r2) / SCORR_W;
            sc = -SCORR_K * t * t * t * t;
          }
          dl -= (lam[i] + lam[j] + sc) / rho0 * g * dxyz / r;
        }
      }
    }
  }
  let cl = length(dl);
  if (cl > S * 0.45) { dl *= S * 0.45 / cl; }
  let mom = (xi - qPrev[i].xyz) * JACOBI_MOMENTUM_BETA;
  var step = dl + mom;
  let sl = length(step);
  if (sl > S * 0.50) { step *= S * 0.50 / sl; }
  qPrev[i] = qq[i];
  dOut[i] = vec4f(projectBoxD(xi + step), 0.0);
}`;

export const kDeltaApply = HEAD + `
@group(0) @binding(1) var<storage, read_write> qq    : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive: array<u32>;
@group(0) @binding(3) var<storage, read>       dIn   : array<vec4f>;
@group(0) @binding(4) var<storage, read_write> qPrev : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  qPrev[i] = qq[i];
  qq[i] = vec4f(dIn[i].xyz, 0.0);
}`;

export const kIpbfFinalizeDamped = HEAD + `
@group(0) @binding(1) var<storage, read_write> pv      : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> velBuf : array<vec4f>;
@group(0) @binding(3) var<storage, read>       qq      : array<vec4f>;
@group(0) @binding(4) var<storage, read>       qv      : array<vec4f>;
@group(0) @binding(5) var<storage, read_write> alive   : array<u32>;
@group(0) @binding(6) var<storage, read>       obst    : array<vec4f>;
@group(0) @binding(7) var<storage, read>       softPos : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let inv = 1.0 / P.dt;
  var vel = (qq[i].xyz - pv[i].xyz) * inv;
  let softVel = (softPos[i].xyz - pv[i].xyz) * inv;
  let vel2 = dot(vel, vel);
  let softVel2 = dot(softVel, softVel);
  let positionDistance = distance(qq[i].xyz, softPos[i].xyz);
  if (positionDistance < IPBF_DAMP_BETA * HRAD && softVel2 < vel2 && vel2 > 1e-8) {
    let dampingWeight = 1.0 - positionDistance / (IPBF_DAMP_BETA * HRAD);
    let scale = sqrt(max(0.0, 1.0 - dampingWeight * (vel2 - softVel2) / vel2));
    vel *= scale;
  }
  let sp2 = dot(vel, vel);
  if (sp2 > MAXSPD * MAXSPD) { vel *= MAXSPD / sqrt(sp2); }
  for (var k = 0u; k < min(P.obstN, MAX_OBSTC); k++) {
    let o = obst[k];
    let rr = o.w + 2.5;
    let dxyz = qq[i].xyz - o.xyz;
    let d2 = dot(dxyz, dxyz);
    if (d2 < rr * rr && d2 > 1e-9) {
      let n = normalize(dxyz);
      let vn = dot(vel, n);
      if (vn < 0.0) { vel -= vn * n; }
      vel *= 0.96;
      if (P.tension > 0.5) {
        let vt = vel - n * dot(vel, n);
        vel -= vt * FLEX_MU;
      }
    }
  }
  var pos = confineBox(qq[i].xyz);
  if (pos.y < P.minY - 400.0 || pos.x < P.minX - 40.0 || pos.x > P.maxX + 40.0
   || pos.z < P.minZ - 40.0 || pos.z > P.maxZ + 40.0 || pos.y > P.maxY + 120.0) {
    alive[i] = 0u;
  }
  vel = settleVelocity(vel, pos);
  var bulk = pv[i].w;
  if (bulk < 0.05) { bulk = 1.0; }
  bulk = min(1.0, bulk + P.dt * 0.85);
  pv[i] = vec4f(pos, bulk);
  velBuf[i] = vec4f(vel, 0.0);
}`;

// ---- vitesse finale + cull ----
export const kFinalize = HEAD + `
@group(0) @binding(1) var<storage, read_write> pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> velBuf : array<vec4f>;
@group(0) @binding(3) var<storage, read>       qq     : array<vec4f>;
@group(0) @binding(4) var<storage, read>       qv     : array<vec4f>;
@group(0) @binding(5) var<storage, read_write> alive  : array<u32>;
@group(0) @binding(6) var<storage, read>       obst   : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let inv = 1.0 / P.dt;
  var vel = (qq[i].xyz - pv[i].xyz) * inv;
  let sp2 = dot(vel, vel);
  if (sp2 > MAXSPD * MAXSPD) { vel *= MAXSPD / sqrt(sp2); }
  for (var k = 0u; k < min(P.obstN, MAX_OBSTC); k++) {
    let o = obst[k];
    let rr = o.w + 2.5;
    let dxy = qq[i].xyz - o.xyz;
    let d2 = dot(dxy, dxy);
    if (d2 < rr * rr && d2 > 1e-9) {
      let n = normalize(dxy);
      let vn = dot(vel, n);
      if (vn < 0.0) { vel -= vn * n; }
      vel *= 0.96;
      if (P.tension > 0.5) {
        let vt = vel - n * dot(vel, n);
        vel -= vt * FLEX_MU;
      }
    }
  }
  var pos = confineBox(qq[i].xyz);
  if (pos.y < P.minY - 400.0 || pos.x < P.minX - 40.0 || pos.x > P.maxX + 40.0
   || pos.z < P.minZ - 40.0 || pos.z > P.maxZ + 40.0 || pos.y > P.maxY + 120.0) {
    alive[i] = 0u;
  }
  vel = settleVelocity(vel, pos);
  var bulk = pv[i].w;
  if (bulk < 0.05) { bulk = 1.0; }
  bulk = min(1.0, bulk + P.dt * 0.85);
  pv[i] = vec4f(pos, bulk);
  velBuf[i] = vec4f(vel, 0.0);
}`;

export const kVelSave = HEAD + `
@group(0) @binding(1) var<storage, read>       velBuf : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> velOld : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N) { return; }
  velOld[i] = velBuf[i];
}`;

// ---- curl (vecteur rotationnel) ----
export const kCurl = HEAD + `
@group(0) @binding(1) var<storage, read>       pv      : array<vec4f>;
@group(0) @binding(2) var<storage, read>       velBuf  : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive   : array<u32>;
@group(0) @binding(4) var<storage, read>       gstart  : array<u32>;
@group(0) @binding(5) var<storage, read>       sidx    : array<u32>;
@group(0) @binding(6) var<storage, read_write> curlV   : array<vec4f>;
@group(0) @binding(7) var<storage, read_write> counters: array<atomic<u32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
` + NBR_BODY.replace('POS_SRC', 'pv') + `
  let vi = velBuf[i].xyz;
  var cv = vec3f(0.0);
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
          let j = sidx[e];
          if (j == i) { continue; }
          let dxyz = xi - pv[j].xyz;
          let r2 = dot(dxyz, dxyz);
          if (r2 >= HR2 || r2 < 1e-12) { continue; }
          let r = sqrt(r2);
          let g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
          cv += cross(velBuf[j].xyz - vi, g * dxyz);
        }
      }
    }
  }
  curlV[i] = vec4f(cv, 0.0);
  atomicMax(&counters[3], bitcast<u32>(length(cv)));
}`;

// ---- XSPH + vorticité + cohésion ----
export const kVCCCalc = HEAD + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       velBuf : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive  : array<u32>;
@group(0) @binding(4) var<storage, read>       gstart : array<u32>;
@group(0) @binding(5) var<storage, read>       sidx   : array<u32>;
@group(0) @binding(6) var<storage, read>       velOld : array<vec4f>;
@group(0) @binding(7) var<storage, read>       curlV  : array<vec4f>;
@group(0) @binding(8) var<storage, read_write> accOut : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
` + NBR_BODY.replace('POS_SRC', 'pv') + `
  let vi = velBuf[i].xyz;
  var ax = vec3f(0.0);
  var wi = vec3f(0.0);
  if (P.vortEps > 0.0) { wi = curlV[i].xyz; }
  var grad = vec3f(0.0);
  // A rising basin sheet stretches away from its reservoir. Dampen extension
  // while pairs still overlap, then release them at the kernel boundary.
  let basin = P.basinSheet > 0.5;
  // The measured waterline is meaningful for a basin under downward gravity.
  let releaseReturningSheet = basin && P.surfaceValid > 0.5 && P.grav > 0.0 &&
      (P.mode & (MODE_GRAV_ZERO | MODE_GRAV_INVERT | MODE_GRAV_TILT | MODE_GRAV_SPHERE)) == 0u;
  let gravitySpeed = sqrt(max(P.grav * S, 1e-6));
  // Additional XSPH mixing in under-resolved jets. A coherent moving sheet has
  // small relative speeds; an isolated droplet has no neighbors to exchange with.
  let shearMix = min(0.80, 96.0 * P.dt) / XSPH;
  let extensionDamping = min(select(0.10, 0.22, basin), select(14.0, 40.0, basin) * P.dt);
  let restoringRate = P.dt * select(140.0, 480.0, basin);
  var coh = vec3f(0.0);
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
          let j = sidx[e];
          if (j == i) { continue; }
          let dxyz = xi - pv[j].xyz;
          let r2 = dot(dxyz, dxyz);
          if (r2 >= HR2) { continue; }
          let w = poly6(r2);
          let relativeVelocity = velOld[j].xyz - vi;
          var mixing = 1.0;
          if (basin) {
            // Ease half of the extra mixing between exposed falling neighbors so
            // the returning sheet is not held up by re-entering water. Midpoint
            // and mean velocity keep the weight identical for both endpoints.
            let mixExposed = smoothstep(0.25 * S, S, 0.5 * (xi.y + pv[j].y) - P.surfaceY);
            let mixFalling = smoothstep(0.5 * gravitySpeed, 1.25 * gravitySpeed, -0.5 * (vi.y + velOld[j].y));
            let mixRelease = select(0.0, 0.5 * mixExposed * mixFalling, releaseReturningSheet);
            mixing += shearMix * smoothstep(40.0, 180.0, length(relativeVelocity)) * (1.0 - mixRelease);
          }
          var mixedVelocity = relativeVelocity;
          if (basin) {
            // Pressure projection already resists compression. Keep the base
            // XSPH term, but ease the extra mixing along a closing pair so the
            // returning tip can merge. The tangential and stretching terms
            // retain their full damping; swapping i and j reverses the impulse.
            let approach = max(0.0, dot(relativeVelocity, dxyz)) / max(r2, 1e-8);
            let closingVelocity = approach * dxyz;
            mixedVelocity = relativeVelocity * mixing - closingVelocity * ((mixing - 1.0) * 0.25);
          }
          ax += mixedVelocity * w;
          if (r2 >= 1e-12) {
            let r = sqrt(r2);
            let gl = K_SPKY * (HRAD - r) * (HRAD - r) / r;
            // Branche uniforme : à très haute capacité, le LOD physique garde
            // XSPH/cohésion mais évite les lectures curl si le confinement est nul.
            if (P.vortEps > 0.0) {
              // η = ∇|ω| : différence des normes (scalaire), pas produit
              // composante à composante des vecteurs ω (ancienne version).
              let dwj = length(curlV[j].xyz) - length(wi);
              grad -= gl * dwj * dxyz;
            }
            if (P.cohK > 0.0) {
              let direction = dxyz / r;
              let separation = dot(vi - velOld[j].xyz, direction);
              // Resist local extension before a stretched pair leaves the kernel.
              // Tangential slip and rigid translation produce no damping. Both
              // endpoints use the same weight and equal, opposite impulses.
              let stretch = smoothstep(0.90 * S, 1.22 * S, r);
              let support = 1.0 - smoothstep(1.42 * S, HRAD, r);
              let response = 0.65 * P.cohK / (P.cohK + 3.0);
              // Release the extra sheet spring as an exposed ligament falls back.
              // The midpoint and mean velocity give both endpoints the same weight.
              // Near and below the waterline nothing is released during re-entry.
              let elevation = 0.5 * (xi.y + pv[j].y) - P.surfaceY;
              let exposed = smoothstep(0.25 * S, S, elevation);
              // An upright pair carries the stretched tip. Keep its restoring
              // force longer than a nearly horizontal pair in the spreading sheet.
              let descentSpeed = -0.5 * (vi.y + velOld[j].y) * (1.0 - 0.90 * abs(direction.y));
              let falling = smoothstep(0.5 * gravitySpeed, 1.25 * gravitySpeed, descentSpeed);
              let release = select(0.0, exposed * falling, releaseReturningSheet);
              let strainWeight = stretch * support * response * (1.0 - release);
              let damping = extensionDamping * max(0.0, separation);
              // Strengthen the recoil of stretched basin ligaments. Both ends
              // use the same distance, and support still fades to zero at HRAD.
              let rimStretch = smoothstep(1.12 * S, 1.55 * S, r);
              let recoil = 1.0 + select(0.0, 0.70 * rimStretch, basin);
              let tension = restoringRate * max(r - S, 0.0) * recoil;
              // Released falling pairs also drop their base cohesion; pairs at
              // and below the waterline keep it through re-entry.
              let cc = P.cohK * cohesionC(r, HRAD) * P.dt * (1.0 - release);
              coh -= (cc + strainWeight * (damping + tension)) * direction;
            }
            // Akinci 2012 : tension de surface (sans porte vitesse) — Flex.
            if (P.tension > 0.0) {
              let tc = P.tension * cohesionC(r, HRAD) * P.dt;
              coh -= tc * dxyz / r;
            }
          }
        }
      }
    }
  }
  var acc = XSPH / rhoTarget() * ax + coh;
  // vorticité : f = eps * h * (normalize(grad |w|) × w_i)
  let gln = length(grad);
  let wlen = length(wi);
  if (gln > 1e-9 && wlen > 1e-9 && P.vortEps > 0.0) {
    let vGate = smoothstep(50.0, 180.0, length(vi));
    acc += cross(grad / gln, wi) * P.vortEps * HRAD * vGate;
  }
  accOut[i] = vec4f(acc, 0.0);
}`;

export const kVCCApply = HEAD + `
@group(0) @binding(1) var<storage, read_write> velBuf: array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive : array<u32>;
@group(0) @binding(3) var<storage, read>       accIn : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  // Pas de second amortissement ici : kFinalize a déjà appliqué settleVelocity.
  // Le cumuler doublait la viscosité numérique (×0,49 par seconde en vol libre).
  var vel = velBuf[i].xyz + accIn[i].xyz;
  let sp2 = dot(vel, vel);
  if (sp2 > MAXSPD * MAXSPD) { vel *= MAXSPD / sqrt(sp2); }
  velBuf[i] = vec4f(vel, 0.0);
}`;

/** Yu & Turk 2013 : covariance des voisins → G (ellipsoïde). PBF et Flex ; P.tension étire plus (Flex). */
export const kAniso = HEAD + `
const AN_LAMBDA  : f32 = 0.90;
const AN_KR      : f32 = 4.20;
const AN_KN      : f32 = 1.00;
const AN_KS      : f32 = 1400.0;
const AN_STRETCH : f32 = 2.20;
const AN_MINEXT  : f32 = 0.65;
const AN_NEPS    : f32 = 10.0;
@group(0) @binding(1) var<storage, read>       pv       : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive    : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart   : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx     : array<u32>;
@group(0) @binding(5) var<storage, read_write> smoothPos: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> gOut     : array<vec4f>;
struct Eigen { a : mat3x3f, v : mat3x3f };
fn jacobi(aIn: mat3x3f) -> Eigen {
  var a = aIn;
  var v = mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);
  for (var sweep = 0; sweep < 6; sweep++) {
    for (var p = 0; p < 2; p++) {
      for (var q = p + 1; q < 3; q++) {
        let apq = a[q][p];
        if (abs(apq) < 1.0e-12) { continue; }
        let theta = (a[q][q] - a[p][p]) / (2.0 * apq);
        var t = sign(theta) / (abs(theta) + sqrt(theta * theta + 1.0));
        if (theta == 0.0) { t = 1.0; }
        let cth = 1.0 / sqrt(t * t + 1.0);
        let s = t * cth;
        var r = mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);
        r[p][p] = cth; r[q][q] = cth;
        r[q][p] = s;   r[p][q] = -s;
        a = transpose(r) * a * r;
        v = v * r;
      }
    }
  }
  var e : Eigen;
  e.a = a;
  e.v = v;
  return e;
}
fn storeG(i: u32, G: mat3x3f, n: f32) {
  gOut[i * 2u + 0u] = vec4f(G[0][0], G[1][0], G[2][0], G[1][1]);
  gOut[i * 2u + 1u] = vec4f(G[2][1], G[2][2], determinant(G), n);
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
` + NBR_BODY.replace('POS_SRC', 'pv') + `
  let r2max = HR2;
  let invR = 1.0 / HRAD;
  var sd = vec3f(0.0);
  var m2 = mat3x3f(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  var wsum = 0.0;
  var n = 0.0;
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
          let j = sidx[e];
          let d = pv[j].xyz - xi;
          let r2 = dot(d, d);
          if (r2 >= r2max) { continue; }
          let t = sqrt(max(r2, 0.0)) * invR;
          let w = 1.0 - t * t * t;
          sd += d * w;
          m2[0] += d * (d.x * w);
          m2[1] += d * (d.y * w);
          m2[2] += d * (d.z * w);
          wsum += w;
          n += 1.0;
        }
      }
    }
  }
  let Giso = mat3x3f(AN_KN / HRAD, 0.0, 0.0, 0.0, AN_KN / HRAD, 0.0, 0.0, 0.0, AN_KN / HRAD);
  if (wsum <= 1e-6 || n < AN_NEPS * 0.35) {
    smoothPos[i] = vec4f(xi, pv[i].w);
    storeG(i, Giso, n);
    return;
  }
  let dbar = sd / wsum;
  smoothPos[i] = vec4f(xi + dbar * AN_LAMBDA, pv[i].w);
  var cov = m2;
  cov[0] = cov[0] / wsum - dbar * dbar.x;
  cov[1] = cov[1] / wsum - dbar * dbar.y;
  cov[2] = cov[2] / wsum - dbar * dbar.z;
  let ev = jacobi(cov);
  let R = ev.v;
  let sig = vec3f(ev.a[0][0], ev.a[1][1], ev.a[2][2]);
  let s1 = max(sig.x, max(sig.y, sig.z));
  let taut = clamp(P.tension / 9.0, 0.0, 1.0);
  let kr = mix(3.60, AN_KR, taut);
  let stretch = mix(1.80, AN_STRETCH, taut);
  var ext = AN_KS * max(sig, vec3f(s1 / kr));
  ext = ext / max(1.0, max(ext.x, max(ext.y, ext.z)) / stretch);
  ext = max(ext, vec3f(AN_MINEXT));
  let inv = 1.0 / (HRAD * ext);
  let Gan = R * mat3x3f(inv.x, 0.0, 0.0, 0.0, inv.y, 0.0, 0.0, 0.0, inv.z) * transpose(R);
  let mixW = smoothstep(AN_NEPS * 0.4, AN_NEPS * 1.6, n);
  var G : mat3x3f;
  G[0] = mix(Giso[0], Gan[0], vec3f(mixW));
  G[1] = mix(Giso[1], Gan[1], vec3f(mixW));
  G[2] = mix(Giso[2], Gan[2], vec3f(mixW));
  storeG(i, G, n);
}`;

// ---- compaction ----
/** Converts the sparse alive mask into the u32 flags consumed by kGridScan. */
export const kAliveFlags = HEAD + `
@group(0) @binding(1) var<storage, read>       alive : array<u32>;
@group(0) @binding(2) var<storage, read_write> flags : array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  let n = min(P.N, min(CAPC, min(arrayLength(&alive), arrayLength(&flags))));
  if (i >= n) { return; }
  flags[i] = select(0u, 1u, alive[i] != 0u);
}`;

/** Publishes the total produced by the hierarchical alive prefix scan. */
export const kAliveFinalize = HEAD + `
@group(0) @binding(1) var<storage, read>       flags     : array<u32>;
@group(0) @binding(2) var<storage, read>       aliveDst : array<u32>;
@group(0) @binding(3) var<storage, read_write> counters : array<atomic<u32>>;
@compute @workgroup_size(1)
fn main() {
  let n = min(P.N, min(CAPC, min(arrayLength(&flags), arrayLength(&aliveDst))));
  var live = 0u;
  if (n > 0u) { live = aliveDst[n - 1u] + flags[n - 1u]; }
  atomicStore(&counters[5], live);
  atomicStore(&counters[0], min(live + P.emitN, CAPC));
}`;

export const kAliveScan = HEAD + `
@group(0) @binding(1) var<storage, read>       alive    : array<u32>;
@group(0) @binding(2) var<storage, read_write> aliveDst : array<u32>;
@group(0) @binding(3) var<storage, read_write> counters : array<atomic<u32>>;
var<workgroup> apart : array<u32, 256>;
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid : vec3u) {
  let tid = lid.x;
  let n   = min(P.N, min(CAPC, arrayLength(&alive)));
  let chunk = (n + 255u) / 256u;
  let beg = tid * chunk;
  let end = min(beg + chunk, n);
  var sum = 0u;
  for (var c = beg; c < end; c++) { sum += select(0u, 1u, alive[c] != 0u); }
  apart[tid] = sum;
  workgroupBarrier();
  for (var d = 1u; d < 256u; d <<= 1u) {
    var addend = 0u;
    if (tid >= d) { addend = apart[tid - d]; }
    workgroupBarrier();
    apart[tid] += addend;
    workgroupBarrier();
  }
  if (tid == 0u) {
    let live = apart[255];
    atomicStore(&counters[5], live);
    atomicStore(&counters[0], min(live + P.emitN, CAPC));
  }
  var off = 0u;
  if (tid > 0u) { off = apart[tid - 1u]; }
  var run = 0u;
  for (var c = beg; c < end; c++) {
    aliveDst[c] = off + run;
    run += select(0u, 1u, alive[c] != 0u);
  }
}`;

export const kCompactA = HEAD + `
@group(0) @binding(1) var<storage, read>       pv       : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive    : array<u32>;
@group(0) @binding(3) var<storage, read>       aliveDst : array<u32>;
@group(0) @binding(4) var<storage, read_write> tmp      : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N) { return; }
  if (alive[i] != 0u) { tmp[aliveDst[i]] = pv[i]; }
}`;

export const kCompactVelA = HEAD + `
@group(0) @binding(1) var<storage, read>       velBuf   : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive    : array<u32>;
@group(0) @binding(3) var<storage, read>       aliveDst : array<u32>;
@group(0) @binding(4) var<storage, read_write> tmp      : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N) { return; }
  if (alive[i] != 0u) { tmp[aliveDst[i]] = velBuf[i]; }
}`;

export const kCompactB = HEAD + `
@group(0) @binding(1) var<storage, read_write> pv       : array<vec4f>;
@group(0) @binding(2) var<storage, read>       tmp      : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> alive    : array<u32>;
@group(0) @binding(4) var<storage, read_write> counters : array<atomic<u32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  let capacity = min(CAPC, min(arrayLength(&pv), min(arrayLength(&tmp), arrayLength(&alive))));
  if (i >= capacity) { return; }
  let total = atomicLoad(&counters[5]);
  let finalTotal = atomicLoad(&counters[0]);
  if (i < total) {
    pv[i] = tmp[i];
    alive[i] = 1u;
  } else if (i < finalTotal) {
    let k = f32(i - total);
    let count = max(f32(finalTotal - total), 1.0);
    let h1 = hash21(vec2f(k * 12.9898 + P.emitSeed, 7.233));
    let h2 = hash21(vec2f(k * 78.233 + P.emitSeed, 3.001));
    // Circular laminar nozzle disk + vertical stream stratification for a continuous silky jet.
    var offXZ = vec2f((h1 - 0.5) * 6.0, (h2 - 0.5) * 6.0);
    let offLen = length(offXZ);
    if (offLen > 3.2) { offXZ *= 3.2 / offLen; }
    let streamFrac = (k + hash11(k * 3.71 + P.emitSeed)) / count;
    let streamDrop = streamFrac * (260.0 * max(P.dt, 0.004));
    pv[i] = vec4f(
      P.tapX + offXZ.x,
      P.tapY - streamDrop,
      P.tapZ + offXZ.y, 0.32);
    alive[i] = 1u;
  } else {
    alive[i] = 0u;
  }
}`;

export const kCompactVelB = HEAD + `
@group(0) @binding(1) var<storage, read_write> velBuf   : array<vec4f>;
@group(0) @binding(2) var<storage, read>       tmp      : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive    : array<u32>;
@group(0) @binding(4) var<storage, read_write> counters : array<atomic<u32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  let capacity = min(CAPC, min(arrayLength(&velBuf), arrayLength(&tmp)));
  if (i >= capacity) { return; }
  let total = atomicLoad(&counters[5]);
  let finalTotal = atomicLoad(&counters[0]);
  if (i < total) {
    velBuf[i] = tmp[i];
  } else if (i < finalTotal) {
    let k = f32(i - total);
    let h1 = hash21(vec2f(k * 12.9898 + P.emitSeed, 7.233));
    let h2 = hash21(vec2f(k * 78.233 + P.emitSeed, 3.001));
    let r2 = clamp(((h1 - 0.5) * (h1 - 0.5) + (h2 - 0.5) * (h2 - 0.5)) * 4.0, 0.0, 1.0);
    // Laminar Poiseuille core velocity with minimal radial scatter so the jet stays coherent.
    let vy = -260.0 * (1.08 - 0.24 * r2);
    velBuf[i] = vec4f((hash11(k + 31.7 + P.emitSeed) - 0.5) * 16.0, vy, (hash11(k + 77.3 + P.emitSeed) - 0.5) * 16.0, 0.0);
  } else {
    velBuf[i] = vec4f(vec3f(0.0), 0.0);
  }
}`;

// ---- pack rendu : [x,y,z,val] ----
export const kRenderPack = HEAD + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read_write> outBuf : array<vec4f>;
@group(0) @binding(4) var<storage, read_write> surfaceColumns : array<atomic<u32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  let capacity = min(CAPC, min(arrayLength(&outBuf), min(arrayLength(&pv), arrayLength(&alive))));
  if (i >= capacity) { return; }
  outBuf[i] = select(vec4f(0.0), vec4f(pv[i].xyz, clamp(pv[i].w, 0.28, 1.0)), alive[i] != 0u && i < P.N);
  if (alive[i] != 0u && i < P.N) {
    let uv = clamp((pv[i].xz - vec2f(P.minX, P.minZ))
      / max(vec2f(P.maxX - P.minX, P.maxZ - P.minZ), vec2f(1.0)), vec2f(0.0), vec2f(0.99999));
    let cell = vec2u(uv * ${WATER_LEVEL_GRID_3D}.0);
    let h = u32(clamp(pv[i].y - P.minY, 0.0, P.maxY - P.minY) * ${WATER_LEVEL_SCALE_3D}.0) + 1u;
    atomicMax(&surfaceColumns[cell.y * ${WATER_LEVEL_GRID_3D}u + cell.x], h);
  }
}`;

// ---- corps flottants 3D ----
// ---- accumulation flotte/particules (parallèle, atomique, somme bornée) ----
// bacc par corps = 8 i32 : cnt, vx,vy,vz, tx,ty,tz, pad ; virgule fixe 1/256, ≤2048
export const kBodyAccum = HEAD + BODY_SURFACE_COLUMNS_WGSL + SURFBOARD_GEOMETRY_WGSL + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       velBuf : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive  : array<u32>;
@group(0) @binding(4) var<storage, read>       bState : array<vec4f>;
@group(0) @binding(5) var<storage, read_write> bacc   : array<atomic<i32>>;
@group(0) @binding(6) var<storage, read_write> bodyColumns : array<atomic<u32>>;
const FXP : f32 = 256.0;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let p = pv[i].xyz;
  let v = velBuf[i].xyz;
  let cell = vec2u(bodyColumnUv(p.xz) * ${WATER_LEVEL_GRID_3D}.0);
  let h = u32(clamp(p.y - P.minY, 0.0, P.maxY - P.minY) * ${WATER_LEVEL_SCALE_3D}.0) + 1u;
  atomicMax(&bodyColumns[cell.y * ${WATER_LEVEL_GRID_3D}u + cell.x], h);
  for (var b = 0u; b < min(P.bodyN3, MAX_BODYC); b++) {
    let bd = bState[b * 4u];
    let r = max(abs(bd.w), 8.0);
    let dxyz = p - bd.xyz;
    // La collision vide le volume du corps. Une coque sphérique autour de sa
    // surface reste échantillonnée et mesure réellement la part immergée.
    let Racc = r + BODY_SAMPLE_PAD;
    let inner = r + BODY_CONTACT_MARGIN;
    let d2 = dot(dxyz, dxyz);
    var inShell = d2 >= inner * inner && d2 < Racc * Racc;
    if (bState[b * 4u + 1u].w < 0.0) {
      inShell = false;
      if (d2 < (r * SURFBOARD_EXTENTS.z + BODY_SAMPLE_PAD) * (r * SURFBOARD_EXTENTS.z + BODY_SAMPLE_PAD)) {
        let q = safeNormalizeQuat(bState[b * 4u + 3u]);
        let distance = surfboardSd(qRotate(vec4f(-q.xyz, q.w), dxyz), r);
        inShell = distance >= BODY_CONTACT_MARGIN && distance < BODY_SAMPLE_PAD;
      }
    }
    if (inShell) {
      let slot = atomicAdd(&bacc[b * 8u], 1i);
      if (slot < 2048) {
        atomicAdd(&bacc[b * 8u + 1u], i32(clamp(v.x, -2600.0, 2600.0) * FXP));
        atomicAdd(&bacc[b * 8u + 2u], i32(clamp(v.y, -2600.0, 2600.0) * FXP));
        atomicAdd(&bacc[b * 8u + 3u], i32(clamp(v.z, -2600.0, 2600.0) * FXP));
        if (bd.w > 0.0) {
          let bv = bState[b * 4u + 1u].xyz;
          let tau = cross(dxyz, v - bv);
          atomicAdd(&bacc[b * 8u + 4u], i32(clamp(tau.x, -8000.0, 8000.0) * FXP));
          atomicAdd(&bacc[b * 8u + 5u], i32(clamp(tau.y, -8000.0, 8000.0) * FXP));
          atomicAdd(&bacc[b * 8u + 6u], i32(clamp(tau.z, -8000.0, 8000.0) * FXP));
        }
      }
    }
  }
}`;

// bState[b*4]=[x,y,z,signed r], [vx,vy,vz,signed ratio], [wx,wy,wz,yaw], quat.
// Positive radius identifies the duck, negative ratio the surfboard.
export const kBodyInt = HEAD + DUCK_PROXY_GEOMETRY_WGSL + DUCK_PROXY_VOLUME_WGSL + SURFBOARD_GEOMETRY_WGSL + VOLUMETRIC_BUOYANCY_WGSL + `
@group(0) @binding(1) var<storage, read>       bAcc   : array<vec4u>;
@group(0) @binding(2) var<storage, read_write> bState : array<vec4f>;
@group(0) @binding(3) var<storage, read>       bCtl   : array<vec4f>;
const FXP : f32 = 256.0;
fn bodyExtent(q: vec4f, direction: vec3f, radius: f32, duck: bool, board: bool) -> f32 {
  if (!duck && !board) { return radius; }
  let local = qRotate(vec4f(-q.xyz, q.w), direction);
  if (board) { return length(local * SURFBOARD_EXTENTS) * radius; }
  return duckProxyExtent(local, radius);
}
@compute @workgroup_size(1)
fn main() {
  for (var b = 0u; b < ${MAX_BODIES_3}u; b++) {
    if (b >= P.bodyN3) { break; }
    let ctl = bCtl[b];
    var bd = bState[b * 4u];
    var bm = bState[b * 4u + 1u];
    var bo = bState[b * 4u + 2u];
    var bq = safeNormalizeQuat(bState[b * 4u + 3u]);
    let r = max(abs(bd.w), 8.0);
    let ratio = max(abs(bm.w), 0.08);
    let board = bm.w < 0.0;
    let duck = bd.w > 0.0;
    let initialVelocity = bm.xyz;
    if (ctl.w > 0.5) {
      bm = vec4f(clamp((ctl.xyz - bd.xyz) * 10.0, vec3f(-2600.0), vec3f(2600.0)), bm.w);
    } else {
      bm.y -= P.grav * BODY_G * P.dt;
    }
    let a = bAcc[b * 2u];
    let tw = bAcc[b * 2u + 1u];
    let cnt = a.x;
    var sub = 0.0;
    var flow = vec3f(0.0);
    if (cnt > 0u) {
      let fc = f32(min(cnt, 2048u));
      flow = vec3f(
        f32(bitcast<i32>(a.y)) / FXP / fc,
        f32(bitcast<i32>(a.z)) / FXP / fc,
        f32(bitcast<i32>(a.w)) / FXP / fc);
    }
    if (duck && cnt > 0u) {
      let fc = f32(cnt);
      let fv = flow * (f32(min(cnt, 2048u)) / fc);
      let inner = r + BODY_CONTACT_MARGIN;
      let outer = r + BODY_SAMPLE_PAD;
      let shellVolume = 4.1887902 * max(outer * outer * outer - inner * inner * inner, 1.0);
      sub = min(fc * S3VOL / shellVolume, 1.0);
      if (sub > 0.08) {
        let drXZ = 1.0 - exp(-2.4 * sub * P.dt);
        let flowY = clamp(fv.y, bm.y - 320.0, bm.y + 320.0);
        let drY = 1.0 - exp(-1.2 * sub * P.dt);
        bm = vec4f(
          bm.x + (fv.x - bm.x) * drXZ,
          bm.y + (flowY - bm.y) * drY,
          bm.z + (fv.z - bm.z) * drXZ,
          bm.w);
      }
      let tau = vec3f(
        f32(bitcast<i32>(tw.x)) / FXP / fc,
        f32(bitcast<i32>(tw.y)) / FXP / fc,
        f32(bitcast<i32>(tw.z)) / FXP / fc);
      let inertia = max(0.4 * r * r, 80.0);
      let angularAccel = clamp(tau / inertia, vec3f(-18.0), vec3f(18.0));
      bo = vec4f(bo.xyz + angularAccel * (0.42 * P.dt), bo.w);
    }
    if (bd.w > 0.0 && P.surfaceValid > 0.5 && cnt > 0u) {
      // Volume de l'union immergée, rapporté au volume sphérique de référence
      // de la masse. La coque particulaire ne sert plus de volume déplacé.
      let localUp = qRotate(vec4f(-bq.xyz, bq.w), vec3f(0.0, 1.0, 0.0));
      sub = duckProxyDisplacement((P.surfaceY - bd.y) / r, localUp);
    }
    if (!duck && ctl.w < 0.5) {
      let hydro = bodyHydrodynamics(bd.xyz, bq, initialVelocity, bo.xyz, flow, r, ratio, board);
      sub = hydro.sub;
      bm = vec4f(bm.xyz + hydro.linear * P.dt, bm.w);
      bo = vec4f(bo.xyz + hydro.angular * P.dt, bo.w);
    }
    if (duck && ctl.w < 0.5) {
      bm.y += P.grav * BODY_G * (sub / ratio) * P.dt;
      if (sub > 0.10) {
        let dxz = exp(-2.2 * sub * P.dt);
        let dy = exp(-7.0 * sub * P.dt);
        bm = vec4f(bm.x * dxz, bm.y * dy, bm.z * dxz, bm.w);
      }
      if (bd.w > 0.0 && sub > 0.05) {
        let up = qRotate(bq, vec3f(0.0, 1.0, 0.0));
        let righting = cross(up, vec3f(0.0, 1.0, 0.0));
        bo = vec4f(bo.xyz + righting * (5.5 * sub * P.dt), bo.w);
      }
    }
    let angularDamping = 0.35 + select(0.0, sub * 2.4, duck);
    bo = vec4f(bo.xyz * exp(-angularDamping * P.dt), bo.w);
    if (ctl.w < 0.5) {
      let speedXZ = length(bm.xz);
      let follow = smoothstep(4.0, 70.0, speedXZ);
      // atan2(0,0) is undefined; IEEE NaN * 0 stays NaN and poisons wy forever.
      if (!board && follow > 0.0 && speedXZ > 1e-3) {
        let want = atan2(bm.x, bm.z);
        let forward = qRotate(bq, vec3f(0.0, 0.0, 1.0));
        let heading = atan2(forward.x, forward.z);
        var d = want - heading;
        d = atan2(sin(d), cos(d));
        bo.y += d * (3.0 * follow * P.dt);
      }
    }
    let omegaLength = length(bo.xyz);
    if (omegaLength > 8.0) { bo = vec4f(bo.xyz * (8.0 / omegaLength), bo.w); }
    bq = integrateQuatWorld(bq, bo.xyz, P.dt);
    let forward = qRotate(bq, vec3f(0.0, 0.0, 1.0));
    bo.w = atan2(forward.x, forward.z);
    bd = vec4f(bd.xyz + bm.xyz * P.dt, bd.w);
    var rest = 0.3;
    let ex0 = bodyExtent(bq, vec3f(-1.0, 0.0, 0.0), r, duck, board);
    let ex1 = bodyExtent(bq, vec3f(1.0, 0.0, 0.0), r, duck, board);
    let ez0 = bodyExtent(bq, vec3f(0.0, 0.0, -1.0), r, duck, board);
    let ez1 = bodyExtent(bq, vec3f(0.0, 0.0, 1.0), r, duck, board);
    let ey0 = bodyExtent(bq, vec3f(0.0, -1.0, 0.0), r, duck, board);
    let ey1 = bodyExtent(bq, vec3f(0.0, 1.0, 0.0), r, duck, board);
    if (bd.x - ex0 < P.minX) { bd.x = P.minX + ex0; bm.x = abs(bm.x) * rest; bo.z *= 0.4; }
    if (bd.x + ex1 > P.maxX) { bd.x = P.maxX - ex1; bm.x = -abs(bm.x) * rest; bo.z *= 0.4; }
    if (bd.z - ez0 < P.minZ) { bd.z = P.minZ + ez0; bm.z = abs(bm.z) * rest; bo.x *= 0.4; }
    if (bd.z + ez1 > P.maxZ) { bd.z = P.maxZ - ez1; bm.z = -abs(bm.z) * rest; bo.x *= 0.4; }
    if (bd.y + ey1 > P.maxY) { bd.y = P.maxY - ey1; bm.y = -abs(bm.y) * rest; }
    if (P.floorOn > 0.5 && bd.y - ey0 < P.minY) {
      bd.y = P.minY + ey0; bm.y = abs(bm.y) * rest;
      let mu = select(0.12, FLEX_MU, P.tension > 0.5);
      bm.x *= (1.0 - mu); bm.z *= (1.0 - mu);
      bo.y *= (1.0 - mu * 0.6);
      if (!board) {
        bo.x = mix(bo.x, -bm.z / r, 0.25);
        bo.z = mix(bo.z, bm.x / r, 0.25);
      } else {
        bo = vec4f(bo.xyz * 0.6, bo.w);
      }
    }
    bState[b * 4u] = bd;
    bState[b * 4u + 1u] = bm;
    bState[b * 4u + 2u] = bo;
    bState[b * 4u + 3u] = bq;
  }
  // Solides entre eux (Macklin 2014, n ≤ 8).
  for (var b = 0u; b < ${MAX_BODIES_3}u; b++) {
    if (b >= P.bodyN3) { break; }
    var bd = bState[b * 4u];
    var bm = bState[b * 4u + 1u];
    let r = max(abs(bd.w), 8.0);
    for (var c = b + 1u; c < ${MAX_BODIES_3}u; c++) {
      if (c >= P.bodyN3) { break; }
      var cd = bState[c * 4u];
      var cm = bState[c * 4u + 1u];
      let rc = max(abs(cd.w), 8.0);
      let d = cd.xyz - bd.xyz;
      let dist = length(d);
      let separationAxis = d / max(dist, 1e-6);
      let minD = bodyExtent(safeNormalizeQuat(bState[b * 4u + 3u]), separationAxis, r, bd.w > 0.0, bm.w < 0.0)
        + bodyExtent(safeNormalizeQuat(bState[c * 4u + 3u]), -separationAxis, rc, cd.w > 0.0, cm.w < 0.0) + 2.0;
      if (dist < minD && dist > 1e-3) {
        let n = d / dist;
        let pen = minD - dist;
        bd = vec4f(bd.xyz - n * pen * 0.5, bd.w);
        cd = vec4f(cd.xyz + n * pen * 0.5, cd.w);
        let vn = dot(cm.xyz - bm.xyz, n);
        if (vn < 0.0) {
          let j = vn * 0.52;
          bm = vec4f(bm.xyz + n * j, bm.w);
          cm = vec4f(cm.xyz - n * j, cm.w);
        }
        if (P.tension > 0.5) {
          let vrel = cm.xyz - bm.xyz;
          let vt = vrel - n * dot(vrel, n);
          bm = vec4f(bm.xyz + vt * 0.18, bm.w);
          cm = vec4f(cm.xyz - vt * 0.18, cm.w);
        }
        bState[c * 4u] = cd;
        bState[c * 4u + 1u] = cm;
      }
    }
    bState[b * 4u] = bd;
    bState[b * 4u + 1u] = bm;
  }
}`;

// ---- répulsion particules par les corps + Coulomb Flex ----
export const kBodyPush = HEAD + DUCK_PROXY_GEOMETRY_WGSL + SURFBOARD_GEOMETRY_WGSL + `
@group(0) @binding(1) var<storage, read_write> pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> velBuf : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive  : array<u32>;
@group(0) @binding(4) var<storage, read>       bState : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  var pos = pv[i].xyz;
  var vel = velBuf[i].xyz;
  for (var b = 0u; b < ${MAX_BODIES_3}u; b++) {
    if (b >= P.bodyN3) { break; }
    let bd = bState[b * 4u];
    let rr = max(abs(bd.w), 8.0) + 3.0;
    let dxyz = pos - bd.xyz;
    let d2 = dot(dxyz, dxyz);
    var touched = false;
    var n = vec3f(0.0, 1.0, 0.0);
    if (bState[b * 4u + 1u].w < 0.0) {
      if (d2 < rr * rr * 2.56) {
        let q = safeNormalizeQuat(bState[b * 4u + 3u]);
        let local = qRotate(vec4f(-q.xyz, q.w), dxyz);
        let axes = SURFBOARD_EXTENTS * (rr - 3.0) + vec3f(3.0);
        let radial = length(local / axes);
        if (radial < 1.0) {
          let contact = select(vec3f(0.0, axes.y, 0.0), local / max(radial, 1e-6), radial > 1e-6);
          pos = bd.xyz + qRotate(q, contact);
          n = qRotate(q, normalize(contact / (axes * axes)));
          touched = true;
        }
      }
    } else if (bd.w > 0.0 && d2 < rr * rr * 2.56) {
      let q = safeNormalizeQuat(bState[b * 4u + 3u]);
      let local = qRotate(vec4f(-q.xyz, q.w), dxyz);
      let contact = duckProxyProject(local, rr - 3.0, 3.0);
      if (contact.touched) {
        pos = bd.xyz + qRotate(q, contact.position);
        n = qRotate(q, contact.normal);
        touched = true;
      }
    } else if (bd.w <= 0.0 && d2 < rr * rr && d2 > 1e-9) {
      n = dxyz / sqrt(d2);
      pos = bd.xyz + n * rr;
      touched = true;
    }
    if (touched) {
      let bv = bState[b * 4u + 1u].xyz;
      let om = bState[b * 4u + 2u].xyz;
      let vsurf = bv + cross(om, pos - bd.xyz);
      var vrel = vel - vsurf;
      let vn = dot(vrel, n);
      var vt = vrel - n * vn;
      let mu = select(0.10, FLEX_MU, P.tension > 0.5);
      vt *= (1.0 - mu);
      vel = vsurf + n * max(vn, 0.0) * 0.22 + vt;
      vel = mix(vel, bv, vec3f(0.18));
      let spd = length(bv);
      if (spd > 28.0) {
        vel += n * min(spd, 420.0) * P.dt * 4.5;
      }
      if (bv.y < -55.0 && pos.y > bd.y - rr * 0.15) {
        vel.y += min(-bv.y, 300.0) * P.dt * 6.5;
      }
    }
  }
  pos = confineBox(pos);
  pv[i] = vec4f(pos, pv[i].w);
  velBuf[i] = vec4f(vel, 0.0);
}`;

export const kBodyPack = HEAD + `
@group(0) @binding(1) var<storage, read>       bState : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> outB   : array<vec4f>;
@compute @workgroup_size(8)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let b = gid.x;
  if (b >= ${MAX_BODIES_3}u) { return; }
  if (b < min(P.bodyN3, MAX_BODYC)) {
    outB[b * 4u] = bState[b * 4u];
    outB[b * 4u + 1u] = bState[b * 4u + 1u];
    outB[b * 4u + 2u] = bState[b * 4u + 2u];
    outB[b * 4u + 3u] = bState[b * 4u + 3u];
  } else {
    outB[b * 4u] = vec4f(vec3f(0.0), -1.0);
    outB[b * 4u + 1u] = vec4f(0.0);
    outB[b * 4u + 2u] = vec4f(0.0);
    outB[b * 4u + 3u] = vec4f(0.0, 0.0, 0.0, 1.0);
  }
}`;

export const kSolidPredict = HEAD + `
@group(0) @binding(1) var<storage, read_write> solid : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> svel  : array<vec4f>;
@group(0) @binding(3) var<storage, read>       bState: array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= MAX_SOLID) { return; }
  var p = solid[i];
  if (p.w < 0.5) { return; }
  let b = min(u32(p.w - 0.5), MAX_BODYC - 1u);
  let bd = bState[b * 4u];
  let bm = bState[b * 4u + 1u].xyz;
  let omega = bState[b * 4u + 2u].xyz;
  let rigidVelocity = bm + cross(omega, p.xyz - bd.xyz);
  let v = rigidVelocity;
  p = vec4f(confineBox(p.xyz + v * P.dt), p.w);
  svel[i] = vec4f(v, 0.0);
  solid[i] = p;
}`;

export const kSolidCollide = HEAD + `
@group(0) @binding(1) var<storage, read_write> solid : array<vec4f>;
@group(0) @binding(2) var<storage, read>       pv    : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive : array<u32>;
@group(0) @binding(4) var<storage, read>       gstart: array<u32>;
@group(0) @binding(5) var<storage, read>       sidx  : array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= MAX_SOLID) { return; }
  var p = solid[i];
  if (p.w < 0.5) { return; }
  let xi = p.xyz;
  let cb = cellId(xi);
  let ci = i32(cb);
  let gx = i32(P.gw); let gy = i32(P.gh);
  let czi = ci / (gx * gy);
  let cyi = (ci - czi * gx * gy) / gx;
  let cxi = ci - czi * gx * gy - cyi * gx;
  let rs = 8.0;
  var push = vec3f(0.0);
  var nHit = 0.0;
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
          let j = sidx[e];
          if (j >= P.N || alive[j] == 0u) { continue; }
          let d = xi - pv[j].xyz;
          let d2 = dot(d, d);
          if (d2 < rs * rs && d2 > 1e-8) {
            let dist = sqrt(d2);
            push += (d / dist) * (rs - dist);
            nHit += 1.0;
          }
        }
      }
    }
  }
  if (nHit > 0.5) { p = vec4f(xi + push / nHit * 0.45, p.w); }
  solid[i] = p;
}`;

export const kShapeMatch = HEAD + `
@group(0) @binding(1) var<storage, read_write> solid : array<vec4f>;
@group(0) @binding(2) var<storage, read>       rest  : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> bState: array<vec4f>;
struct Eigen { a : mat3x3f, v : mat3x3f };
fn jacobiSM(aIn: mat3x3f) -> Eigen {
  var a = aIn;
  var v = mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);
  for (var sweep = 0; sweep < 6; sweep++) {
    for (var p = 0; p < 2; p++) {
      for (var q = p + 1; q < 3; q++) {
        let apq = a[q][p];
        if (abs(apq) < 1.0e-12) { continue; }
        let theta = (a[q][q] - a[p][p]) / (2.0 * apq);
        var t = sign(theta) / (abs(theta) + sqrt(theta * theta + 1.0));
        if (theta == 0.0) { t = 1.0; }
        let cth = 1.0 / sqrt(t * t + 1.0);
        let s = t * cth;
        var r = mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);
        r[p][p] = cth; r[q][q] = cth;
        r[q][p] = s;   r[p][q] = -s;
        a = transpose(r) * a * r;
        v = v * r;
      }
    }
  }
  var e : Eigen;
  e.a = a; e.v = v;
  return e;
}
@compute @workgroup_size(1)
fn main() {
  for (var b = 0u; b < ${MAX_BODIES_3}u; b++) {
    if (b >= P.bodyN3) { break; }
    let base = b * SOLID_PER;
    var com = vec3f(0.0);
    var n = 0.0;
    for (var k = 0u; k < SOLID_PER; k++) {
      let p = solid[base + k];
      if (p.w < 0.5) { continue; }
      com += p.xyz; n += 1.0;
    }
    if (n < 4.0) { continue; }
    com /= n;
    var A = mat3x3f(vec3f(0.0), vec3f(0.0), vec3f(0.0));
    for (var k = 0u; k < SOLID_PER; k++) {
      let p = solid[base + k];
      if (p.w < 0.5) { continue; }
      let q = rest[base + k].xyz;
      let d = p.xyz - com;
      A[0] += d * q.x;
      A[1] += d * q.y;
      A[2] += d * q.z;
    }
    let ATA = transpose(A) * A;
    let ev = jacobiSM(ATA);
    let sig = vec3f(ev.a[0][0], ev.a[1][1], ev.a[2][2]);
    var invs = vec3f(
      1.0 / sqrt(max(sig.x, 1e-8)),
      1.0 / sqrt(max(sig.y, 1e-8)),
      1.0 / sqrt(max(sig.z, 1e-8)));
    let V = ev.v;
    var invS = V * mat3x3f(vec3f(invs.x, 0.0, 0.0), vec3f(0.0, invs.y, 0.0), vec3f(0.0, 0.0, invs.z)) * transpose(V);
    var R = A * invS;
    // La décomposition polaire doit produire une rotation propre, jamais une
    // réflexion lorsque le cluster est momentanément aplati ou inversé.
    if (determinant(R) < 0.0) {
      if (sig.x <= sig.y && sig.x <= sig.z) { invs.x = -invs.x; }
      else if (sig.y <= sig.z) { invs.y = -invs.y; }
      else { invs.z = -invs.z; }
      invS = V * mat3x3f(vec3f(invs.x, 0.0, 0.0), vec3f(0.0, invs.y, 0.0), vec3f(0.0, 0.0, invs.z)) * transpose(V);
      R = A * invS;
    }
    var bd = bState[b * 4u];
    for (var k = 0u; k < SOLID_PER; k++) {
      var p = solid[base + k];
      if (p.w < 0.5) { continue; }
      let centered = p.xyz + bd.xyz - com;
      let goal = bd.xyz + R * rest[base + k].xyz;
      let kS = select(SHAPE_K, P.shapeK, P.shapeK > 0.01);
      p = vec4f(mix(centered, goal, clamp(kS, 0.15, 1.0)), p.w);
      solid[base + k] = p;
    }
    var bo = bState[b * 4u + 2u];
    bo.w = atan2(R[2].x, R[2].z);
    bState[b * 4u + 2u] = bo;
    let previousQ = safeNormalizeQuat(bState[b * 4u + 3u]);
    var nextQ = safeNormalizeQuat(quatFromR(R));
    if (dot(previousQ, nextQ) < 0.0) { nextQ = -nextQ; }
    bState[b * 4u + 3u] = nextQ;
  }
}`;

export const kSolidPush = HEAD + `
@group(0) @binding(1) var<storage, read_write> pv    : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> velBuf: array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive : array<u32>;
@group(0) @binding(4) var<storage, read>       solid : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  var pos = pv[i].xyz;
  var vel = velBuf[i].xyz;
  let rs = 8.0;
  let nS = min(P.bodyN3 * SOLID_PER, MAX_SOLID);
  for (var s = 0u; s < nS; s++) {
    let sp = solid[s];
    if (sp.w < 0.5) { continue; }
    let d = pos - sp.xyz;
    let d2 = dot(d, d);
    if (d2 < rs * rs && d2 > 1e-8) {
      let dist = sqrt(d2);
      let n = d / dist;
      pos += n * (rs - dist);
      vel -= n * min(dot(vel, n), 0.0) * 0.55;
    }
  }
  pv[i] = vec4f(confineBox(pos), pv[i].w);
  velBuf[i] = vec4f(vel, 0.0);
}`;

export const kRockAccum = HEAD + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       velBuf : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive  : array<u32>;
@group(0) @binding(4) var<storage, read>       obst   : array<vec4f>;
@group(0) @binding(5) var<storage, read_write> racc   : array<atomic<i32>>;
const FXP : f32 = 256.0;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let p = pv[i].xyz;
  let v = velBuf[i].xyz;
  for (var k = 0u; k < min(P.obstN, MAX_OBSTC); k++) {
    let o = obst[k];
    let r = max(o.w, 6.0);
    let dxyz = p - o.xyz;
    let Racc = r + S;
    if (dot(dxyz, dxyz) < Racc * Racc) {
      let slot = atomicAdd(&racc[k * 8u], 1i);
      if (slot < 2048) {
        atomicAdd(&racc[k * 8u + 1u], i32(clamp(v.x, -2600.0, 2600.0) * FXP));
        atomicAdd(&racc[k * 8u + 2u], i32(clamp(v.y, -2600.0, 2600.0) * FXP));
        atomicAdd(&racc[k * 8u + 3u], i32(clamp(v.z, -2600.0, 2600.0) * FXP));
      }
    }
  }
}`;

export const kRockInt = HEAD + SURFBOARD_GEOMETRY_WGSL + `
@group(0) @binding(1) var<storage, read>       rAcc   : array<vec4u>;
@group(0) @binding(2) var<storage, read_write> obst   : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> rVel   : array<vec4f>;
@group(0) @binding(4) var<storage, read>       rCtl   : array<vec4f>;
@group(0) @binding(5) var<storage, read>       bState : array<vec4f>;
const FXP : f32 = 256.0;
@compute @workgroup_size(1)
fn main() {
  for (var k = 0u; k < ${MAX_ROCKS}u; k++) {
    if (k >= P.obstN) { break; }
    var o = obst[k];
    if (o.w < 1.0) { continue; }
    let r = max(o.w, 6.0);
    let ctl = rCtl[k];
    var vel = rVel[k].xyz;
    if (ctl.w > 0.5) {
      o = vec4f(ctl.xyz, o.w);
      vel = vec3f(0.0);
    } else {
      vel.y -= P.grav * 1.35 * P.dt;
      let a = rAcc[k * 2u];
      let cnt = a.x;
      if (cnt > 0u) {
        let fc = f32(cnt);
        let fv = vec3f(
          f32(bitcast<i32>(a.y)) / FXP / fc,
          f32(bitcast<i32>(a.z)) / FXP / fc,
          f32(bitcast<i32>(a.w)) / FXP / fc);
        let vol = 4.1887902 * r * r * r;
        let sub = min(fc * S3VOL / max(vol, 1.0), 1.15);
        let dr = min(1.0, 2.4 * sub * P.dt);
        vel += (fv - vel) * dr;
        vel.y += P.grav * 1.35 * (sub / 2.15) * P.dt;
        if (P.tension > 0.5) {
          let vrel = fv - vel;
          let n = select(vec3f(0.0, 1.0, 0.0), normalize(fv), length(fv) > 8.0);
          let vt = vrel - n * dot(vrel, n);
          vel += vt * FLEX_MU * 0.55;
        }
      }
      o = vec4f(o.xyz + vel * P.dt, o.w);
      var rest = 0.22;
      if (o.x - r < P.minX) { o.x = P.minX + r; vel.x = abs(vel.x) * rest; }
      if (o.x + r > P.maxX) { o.x = P.maxX - r; vel.x = -abs(vel.x) * rest; }
      if (o.z - r < P.minZ) { o.z = P.minZ + r; vel.z = abs(vel.z) * rest; }
      if (o.z + r > P.maxZ) { o.z = P.maxZ - r; vel.z = -abs(vel.z) * rest; }
      if (o.y + r > P.maxY) { o.y = P.maxY - r; vel.y = -abs(vel.y) * rest; }
      let sit = P.minY + r * 0.55;
      if (P.floorOn > 0.5 && o.y < sit) {
        o.y = sit;
        vel.y = abs(vel.y) * rest;
        let mu = select(0.18, FLEX_MU, P.tension > 0.5);
        vel.x *= (1.0 - mu);
        vel.z *= (1.0 - mu);
      }
    }
    obst[k] = o;
    rVel[k] = vec4f(vel, 0.0);
  }
  for (var k = 0u; k < ${MAX_ROCKS}u; k++) {
    if (k >= P.obstN) { break; }
    var o = obst[k];
    var vel = rVel[k].xyz;
    let r = max(o.w, 6.0);
    if (rCtl[k].w > 0.5) { continue; }
    for (var c = k + 1u; c < ${MAX_ROCKS}u; c++) {
      if (c >= P.obstN) { break; }
      var oc = obst[c];
      var vc = rVel[c].xyz;
      let rc = max(oc.w, 6.0);
      let d = oc.xyz - o.xyz;
      let dist = length(d);
      let minD = r + rc + 1.5;
      if (dist < minD && dist > 1e-3) {
        let n = d / dist;
        let pen = minD - dist;
        o = vec4f(o.xyz - n * pen * 0.5, o.w);
        oc = vec4f(oc.xyz + n * pen * 0.5, oc.w);
        let vn = dot(vc - vel, n);
        if (vn < 0.0) {
          let j = vn * 0.52;
          vel += n * j;
          vc -= n * j;
        }
        if (P.tension > 0.5) {
          let vt = (vc - vel) - n * dot(vc - vel, n);
          vel += vt * 0.16;
          vc -= vt * 0.16;
        }
        obst[c] = oc;
        rVel[c] = vec4f(vc, 0.0);
      }
    }
    for (var b = 0u; b < min(P.bodyN3, MAX_BODYC); b++) {
      let bd = bState[b * 4u];
      var br = max(abs(bd.w), 8.0);
      let d = o.xyz - bd.xyz;
      let dist = length(d);
      if (bState[b * 4u + 1u].w < 0.0 && dist > 1e-3) {
        let q = safeNormalizeQuat(bState[b * 4u + 3u]);
        let local = qRotate(vec4f(-q.xyz, q.w), d / dist);
        br *= length(local * SURFBOARD_EXTENTS);
      }
      let minD = r + br + 2.0;
      if (dist < minD && dist > 1e-3) {
        let n = d / dist;
        o = vec4f(o.xyz + n * (minD - dist), o.w);
        let bm = bState[b * 4u + 1u].xyz;
        let vn = dot(vel - bm, n);
        if (vn < 0.0) { vel -= n * vn * 0.62; }
      }
    }
    obst[k] = o;
    rVel[k] = vec4f(vel, 0.0);
  }
}`;

export const kWwCluster = HEAD + `struct WwP { scale : f32, dt : f32, cap : u32, seed : f32 };` + `
@group(0) @binding(1) var<storage, read>       solid  : array<vec4f>;
@group(0) @binding(2) var<storage, read>       svel   : array<vec4f>;
@group(0) @binding(3) var<storage, read>       rest   : array<vec4f>;
@group(0) @binding(4) var<storage, read>       bState : array<vec4f>;
@group(0) @binding(5) var<storage, read_write> ww     : array<vec4f>;
@group(0) @binding(6) var<storage, read_write> counters: array<atomic<u32>>;
@group(0) @binding(7) var<uniform> WP : WwP;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= MAX_SOLID || WP.scale < 0.01) { return; }
  let p = solid[i];
  if (p.w < 0.5) { return; }
  let b = min(u32(p.w - 0.5), MAX_BODYC - 1u);
  let bd = bState[b * 4u];
  let bv = bState[b * 4u + 1u].xyz;
  let qv = bState[b * 4u + 3u];
  // The ball's waterline emitter owns its spray, including in Flex.
  if (bd.w < 0.0 && bState[b * 4u + 1u].w >= 0.0) { return; }
  let goal = bd.xyz + qRotate(qv, rest[i].xyz);
  let strain = length(p.xyz - goal);
  let v = mix(svel[i].xyz, bv, vec3f(0.45));
  let spd = length(v);
  if (spd < 16.0 && strain < 2.8) { return; }
  let I_spd = clamp(spd / 280.0, 0.0, 1.0);
  let I_j = clamp(strain / 14.0, 0.0, 1.0);
  let I = 0.40 * I_spd + 0.60 * I_j;
  if (I < 0.12) { return; }
  let h = hash21(vec2f(f32(i) * 0.31 + WP.seed, WP.seed * 0.17));
  if (h > I * WP.dt * WP.scale * 24.0) { return; }
  let spawned = atomicAdd(&counters[8], 1u);
  if (spawned >= MAX_WW_SPAWN) { return; }
  let slot = atomicAdd(&counters[9], 1u) % min(WP.cap, CAPWW);
  if (ww[slot * 2u].w > 0.02) { return; }
  let jitter = vec3f(h - 0.5, hash11(f32(i) + 9.1) - 0.5, hash11(f32(i) + WP.seed) - 0.5) * 5.0;
  ww[slot * 2u] = vec4f(p.xyz + jitter, 0.42 + I * 0.7);
  ww[slot * 2u + 1u] = vec4f(v * 0.7 + jitter * 8.0, 1.0);
}
`;

// ---- rendu : billboards + sphère analytique (Green 2008), 2 triangles ----

export const kFillIndirect = HEAD + `
@group(0) @binding(1) var<storage, read_write>  counters : array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> ind      : array<u32>;
@compute @workgroup_size(1)
fn main() {
  let t = min(atomicLoad(&counters[0]), CAPC);
  ind[0] = ${CORNERS_PER_PARTICLE}u;
  ind[1] = t;
  ind[2] = 0u;
  ind[3] = 0u;
}`;

/**
 * LOD de rendu SSFR piloté par la surface. kAniso a déjà calculé le nombre
 * de voisins dans gdata[2*i+1].w : on réutilise ce signal et on ne touche
 * jamais aux buffers de simulation. Le bit fort marque les particules de
 * surface ; les autres représentent `interiorStride()` particules de volume.
 */
export const kRenderSelect = HEAD + `
const RENDER_SURFACE_BIT : u32 = 0x80000000u;
const RENDER_WEIGHT4_BIT : u32 = 0x40000000u;
const RENDER_SURFACE_NEIGHBORS : f32 = 20.0;
@group(0) @binding(1) var<storage, read>       alive  : array<u32>;
@group(0) @binding(2) var<storage, read>       gdata  : array<vec4f>;
@group(0) @binding(3) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(4) var<storage, read_write> indices: array<u32>;
@group(0) @binding(5) var<storage, read_write> counts : array<atomic<u32>>;
fn interiorStride() -> u32 { return select(8u, 32u, P.N > 80000u); }
fn renderHash(i : u32) -> u32 {
  var x = i * 1664525u + 1013904223u;
  x = x ^ (x >> 16u);
  return x;
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= min(P.N, CAPC) || alive[i] == 0u) { return; }
  let p = pv[i].xyz;
  // Les collisions placent la première couche à MARGIN=4. Une bande de 8
  // garde cette peau sans embarquer la seconde couche (espacement 16).
  let wallBand = 8.0;
  let wallSurface = p.x - P.minX <= wallBand || P.maxX - p.x <= wallBand
    || p.y - P.minY <= wallBand
    || p.z - P.minZ <= wallBand || P.maxZ - p.z <= wallBand;
  let freeSurface = gdata[i * 2u + 1u].w <= RENDER_SURFACE_NEIGHBORS;
  let sampledWall = !freeSurface && wallSurface && (renderHash(i) % 8u == 0u);
  let surface = freeSurface || sampledWall;
  let keep = surface || (!wallSurface && (renderHash(i) % interiorStride() == 0u));
  if (!keep) { return; }
  let dst = atomicAdd(&counts[0], 1u);
  if (dst >= CAPC) { return; }
  indices[dst] = i
    | select(0u, RENDER_SURFACE_BIT, surface)
    | select(0u, RENDER_WEIGHT4_BIT, sampledWall);
  if (surface) { atomicAdd(&counts[1], 1u); }
}`;

export const kFillRenderIndirect = HEAD + `
@group(0) @binding(1) var<storage, read_write> counts : array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> ind    : array<u32>;
fn interiorStride() -> u32 { return select(8u, 32u, P.N > 80000u); }
@compute @workgroup_size(1)
fn main() {
  let selected = min(atomicLoad(&counts[0]), CAPC);
  atomicStore(&counts[2], interiorStride());
  ind[0] = ${CORNERS_PER_PARTICLE}u;
  ind[1] = selected;
  ind[2] = 0u;
  ind[3] = 0u;
}`;


/** 0: above the basin waterline, 1: shallow entry that drags air down, 2: deep. */
const WW_SURFACE = `
fn wwBasinSurface() -> bool {
  return P.surfaceValid > 0.5 &&
      (P.mode & (MODE_GRAV_ZERO | MODE_GRAV_INVERT | MODE_GRAV_TILT | MODE_GRAV_SPHERE)) == 0u;
}
fn wwSurfaceEntry(centerY : f32, radius : f32) -> f32 {
  if (!wwBasinSurface()) { return 0.0; }
  let depth = P.surfaceY - centerY;
  if (depth < 0.3 * radius) { return 0.0; }
  return select(1.0, 2.0, depth > 2.5 * radius);
}
`;

export const kWwEmit3 = HEAD + WW_P + BUBBLE_WGSL + WW_SURFACE + `
@group(0) @binding(1) var<storage, read>       pv      : array<vec4f>;
@group(0) @binding(2) var<storage, read>       velBuf  : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive   : array<u32>;
@group(0) @binding(4) var<storage, read>       gstart  : array<u32>;
@group(0) @binding(5) var<storage, read>       sidx    : array<u32>;
@group(0) @binding(6) var<storage, read>       curlV   : array<vec4f>;
@group(0) @binding(7) var<storage, read_write> ww      : array<vec4f>;
@group(0) @binding(8) var<storage, read_write> counters: array<atomic<u32>>;
@group(0) @binding(9) var<uniform> WP : WwP;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u || WP.scale < 0.01) { return; }
  let vi = velBuf[i].xyz;
  let spd = length(vi);
  if (spd < 48.0) { return; }
` + NBR_BODY.replace('POS_SRC', 'pv') + `
  var n = 0u;
  var vRel = 0.0;
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
          let j = sidx[e];
          if (j == i) { continue; }
          let dxyz = xi - pv[j].xyz;
          let r2 = dot(dxyz, dxyz);
          if (r2 >= HR2 || r2 < 1e-12) { continue; }
          n++;
          vRel += max(-dot(vi - velBuf[j].xyz, normalize(dxyz)), 0.0);
        }
      }
    }
  }
  let I_k = clamp(spd * spd / 9.0e5, 0.0, 1.0);
  let I_ta = clamp(1.0 - f32(n) / 16.0, 0.0, 1.0) * clamp(vRel / (160.0 + spd), 0.0, 1.0);
  let I_wc = clamp(length(curlV[i].xyz) / 85.0, 0.0, 1.0) * step(5.0, f32(n)) * step(f32(n), 24.0);
  let dTap = length(xi.xz - vec2f(P.tapX, P.tapZ));
  let emitting = f32((P.mode & MODE_TAP_APERTURE) != 0u);
  let tapPlunge = emitting * (1.0 - smoothstep(6.0, 32.0, dTap)) * clamp((-vi.y - 45.0) / 180.0, 0.0, 1.0) * step(6.0, f32(n));
  let I_tap = emitting * (1.0 - smoothstep(8.0, 28.0, dTap)) * step(P.maxY - 55.0, xi.y) * 0.58 + tapPlunge * 0.72;
  let I = 0.34 * I_ta + 0.34 * I_wc + 0.28 * I_k + I_tap;
  if (I < 0.14) { return; }
  let h = hash21(vec2f(f32(i) * 0.017 + WP.seed, WP.seed * 0.31));
  if (h > I * WP.dt * WP.scale * 24.0) { return; }
  let spawned = atomicAdd(&counters[8], 1u);
  if (spawned >= MAX_WW_SPAWN) { return; }
  let slot = atomicAdd(&counters[9], 1u) % min(WP.cap, CAPWW);
  if (ww[slot * 2u].w > 0.02) { return; }
  var typ = 2.0;
  // Air is entrained where water plunges into the pool, not inside a falling
  // stream or a sheet above the basin waterline.
  let aboveBasin = wwBasinSurface() && xi.y > P.surfaceY + S;
  if (!aboveBasin && (tapPlunge > 0.25 || n > 14u || I_ta > 0.45 || (I_ta > 0.30 && vi.y < -35.0))) { typ = 3.0; }
  else if (n < 5u || I_k > 0.55) { typ = 1.0; }
  let jitter = vec3f(h - 0.5, hash21(vec2f(WP.seed, f32(i))) - 0.5, hash11(f32(i) + WP.seed) - 0.5) * 7.5;
  if (typ > 2.5) {
    // A plunging jet breaks air into smaller bubbles than a trapped pocket.
    let sizeU = hash21(vec2f(f32(i) * 0.113 + WP.seed, 3.7));
    typ = bubbleEncode(BUBBLE_TYPE_UNDERWATER, bubbleSampleRadius(sizeU, BUBBLE_R_MIN, select(BUBBLE_R_MAX, 3.0, tapPlunge > 0.25)));
  }
  let life0 = select(0.55 + I * 0.85, 1.2, typ > 2.5);
  ww[slot * 2u] = vec4f(xi + jitter, life0);
  ww[slot * 2u + 1u] = vec4f(vi * 0.78 + jitter * 6.0, typ);
}
`;


export const kWwBody3 = HEAD + SURFBOARD_GEOMETRY_WGSL + WW_P + BUBBLE_WGSL + BODY_WATER_HEIGHT_WGSL + WW_SURFACE + `
@group(0) @binding(1) var<storage, read>       bState : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> ww     : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> counters: array<atomic<u32>>;
@group(0) @binding(4) var<uniform> WP : WwP;
@group(0) @binding(5) var<storage, read> bodyColumns: array<u32>;
// The ellipse radius points toward the tips on a long board. Its outward
// normal follows the rail, including when the water plane or hull is tilted.
fn rimOutward(dir: vec3f, extents: vec3f, q: vec4f, slope: vec2f, board: bool) -> vec2f {
  var side = qRotate(q, dir * extents).xz;
  if (board) {
    let gradient = qRotate(q, dir / extents);
    side = gradient.xz + gradient.y * slope;
  }
  return side / max(length(side), 1e-6);
}

// Emit only the strip the descending hull swept through the water plane this
// step. In ellipsoid coordinates the contact front is at acos(-depth/extent).
// Each new strip ends in a self-link, so it cannot close across the dry rail.
fn emitBoardFront(bd: vec4f, q: vec4f, extents: vec3f, normal: vec3f, slope: vec2f,
                  level: f32, firstAngle: f32, lastAngle: f32, extent: f32, depth: f32,
                  velocity: vec3f, omega: vec3f, impact: f32, tilt: f32, seed: f32) {
  let end = min(lastAngle, 1.52);
  if (end <= firstAngle + 0.001) { return; }
  let flat = tilt < 0.13;
  var across = vec3f(1, 0, 0);
  if (!flat) { across = normalize(vec3f(-normal.x, 0, -normal.z)); }
  let edge = vec3f(-across.z, 0, across.x);
  let rails = select(1u, 2u, flat);
  let count = u32(ceil((end - firstAngle) * 6.0)) + 1u;
  let total = 2u * rails * count;
  let cap = min(WP.cap, CAPWW);
  if (cap < total || atomicAdd(&counters[8], total) + total > MAX_WW_SPAWN) { return; }
  let base = atomicAdd(&counters[9], total) % cap;
  for (var k = 0u; k < total; k++) {
    let rec = ((base + k) % cap) * 2u;
    if (ww[rec].w > 0.02 && ww[rec+1u].w < 0.0) { return; }
  }
  for (var strip = 0u; strip < 2u * rails; strip++) {
    let side = select(across, -across, strip >= 2u);
    let start = select(-normal, normalize(side - vec3f(0, 0.45, 0)), flat);
    for (var k = 0u; k < count; k++) {
      let theta = mix(firstAngle, end, f32(k) / f32(count-1u));
      let wing = select(-1.0, 1.0, (strip & 1u) != 0u);
      let unit = start * cos(theta) + wing * edge * sin(theta);
      let arm = qRotate(q, unit * extents);
      let direction = qRotate(q, (side * cos(theta) + wing * edge * sin(theta)) / extents).xz;
      let outward = direction / max(length(direction), 1e-6);
      let pointVelocity = velocity + cross(omega, arm);
      let speed = clamp(-pointVelocity.y + dot(slope, pointVelocity.xz), 0.0, 440.0);
      let grain = hash11(seed + f32(strip * count + k) * 13.71);
      let launch = vec3f(outward.x, 0.0, outward.y) * speed * (0.50 + 0.12 * grain)
                 + vec3f(velocity.x * 0.62, speed * (0.22 + 0.13 * cos(theta) + 0.08 * grain), velocity.z * 0.62);
      let xz = bd.xz + arm.xz;
      let y = level + dot(slope, arm.xz);
      let age = clamp((depth + extent * cos(theta)) / impact, 0.0, WP.dt);
      let pos = vec3f(xz.x, y + 1.0, xz.y) + (launch - pointVelocity * vec3f(1,0,1)) * age;
      let slot = (base + strip * count + k) % cap;
      let next = select((slot + 1u) % cap, slot, k+1u == count);
      ww[slot * 2u] = vec4f(pos, 0.49 + 0.06 * grain - age);
      ww[slot * 2u + 1u] = vec4f(launch, crownTag(next, y, grain));
    }
  }
}

// Bubbles per second shed by a rail that keeps sinking at a steep tilt.
const RAIL_BUBBLE_RATE : f32 = 1500.0;

// Air entrained below a plunging board rail. Samples the low arc along the
// rail (or across the nose on a pitched entry) and starts each bubble below
// the lowest support point, so bubbles start deeper as the rail sinks.
fn emitRailBubbles(count : u32, seedBase : f32, bd : vec4f, q : vec4f, normal : vec3f, extents : vec3f,
                   lowArm : vec3f, waterNormal : vec3f, v : vec3f, omega : vec3f, carry : f32, underFace : bool) {
  let cap = min(WP.cap, CAPWW);
  let edge = cross(normal, vec3f(0, 1, 0));
  let edgeDir = edge / max(length(edge), 1e-6);
  for (var k = 0u; k < count; k++) {
    let seed = seedBase + 13.71 * f32(k);
    let offset = 0.7 * ((f32(k) + hash11(seed)) / f32(count) - 0.5);
    var surface = edgeDir * offset - normal * sqrt(1.0 - offset*offset);
    // Keep about one third of the trapped air below the hull. The rest
    // fragments near the two rails as the film is squeezed sideways.
    let escaping = underFace && k % 3u != 0u;
    let side = select(-1.0, 1.0, k % 2u == 0u);
    if (underFace) {
      let phi = 6.2831853 * hash11(seed + 3.2);
      let radial = 0.48 * sqrt(hash11(seed + 1.5));
      var footprint = radial * vec2f(cos(phi), sin(phi));
      if (escaping) {
        let aft = 1.1 * (hash11(seed + 1.5) - 0.5);
        let rail = sqrt(1.0 - aft*aft);
        footprint = vec2f(side * rail * mix(0.75, 0.94, hash11(seed + 3.2)), aft);
      }
      surface = vec3f(footprint.x, -sign(normal.y) * sqrt(1.0 - dot(footprint, footprint)), footprint.y);
    }
    let arm = qRotate(q, surface * extents);
    let radius = bubbleSampleRadius(hash11(seed + 11.3), 0.65, 1.8);
    let motion = v + cross(omega, arm);
    let plunge = max(0.0, -dot(motion, waterNormal));
    let filmTravel = select(0.0, min(0.035 * plunge, 2.0 * extents.y), underFace && !escaping);
    let gap = select(3.0, 0.8, escaping) + select(4.0, 2.0, escaping) * hash11(seed + 7.9);
    let clearance = radius + gap + filmTravel;
    // Stay below the lowest support plane even on a steep entry.
    let pos = bd.xyz + arm - waterNormal * (dot(arm - lowArm, waterNormal) + clearance);
    if (any(pos < vec3f(P.minX, P.minY, P.minZ) + radius) ||
        any(pos > vec3f(P.maxX, P.maxY, P.maxZ) - radius)) { continue; }
    if (atomicAdd(&counters[8], 1u) >= MAX_WW_SPAWN) { break; }
    let slot = atomicAdd(&counters[9], 1u) % cap;
    if (ww[slot * 2u].w > 0.02 && ww[slot * 2u + 1u].w < 0.0) { continue; }
    var launch = carry * motion;
    if (escaping) {
      let railward = qRotate(q, vec3f(side, 0, 0));
      launch += (railward - waterNormal * dot(railward, waterNormal)) * min(0.8 * plunge, 190.0);
    }
    ww[slot * 2u] = vec4f(pos, 1.2);
    ww[slot * 2u + 1u] = vec4f(launch, bubbleEncode(BUBBLE_TYPE_UNDERWATER, radius));
  }
}

@compute @workgroup_size(8)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let b = gid.x;
  if (b >= min(P.bodyN3, MAX_BODYC) || WP.scale < 0.01) { return; }
  let bd = bState[b * 4u];
  let bm = bState[b * 4u + 1u];
  if (abs(bd.w) < 0.5) { return; }
  let v = bm.xyz;
  let spd = length(v);
  let board = bd.w < 0.0 && bm.w < 0.0;
  let omega = bState[b * 4u + 2u].xyz;
  let tipSpeed = select(0.0, abs(bd.w) * SURFBOARD_EXTENTS.z * length(omega), board);
  if (spd + tipSpeed < 42.0) { return; }
  let I = clamp(spd / 260.0, 0.0, 1.0);
  let h = hash21(vec2f(f32(b) * 1.7 + WP.seed, WP.seed * 0.41));
  let r = max(abs(bd.w), 8.0);
  if (bd.w < 0.0) {
    if (!wwBasinSurface()) { return; }
    let q = safeNormalizeQuat(bState[b * 4u + 3u]);
    let extents = r * select(vec3f(1.0), SURFBOARD_EXTENTS, board);
    let forward = qRotate(q, vec3f(0, 0, 1)).xz;
    var along = vec2f(0, 1);
    if (board && length(forward) > 1e-3) { along = normalize(forward); }
    let span = extents.xz + select(BODY_CONTACT_MARGIN, S, board);
    let plane = bodyRimPlane(bd.xz, along, span);
    var slope = plane.xy;
    var waterY = plane.z;
    if (waterY < -1e5) { waterY = bodyWaterHeight(bd.xz); slope = vec2f(0); }

    // Transform the water plane to the unit sphere: its circular section maps
    // back to the actual waterline ellipse, even when the board lands rail-first.
    let localPlane = qRotate(vec4f(-q.xyz, q.w), vec3f(-slope.x, 1, -slope.y)) * extents;
    let planeExtent = length(localPlane);
    let depth = waterY - bd.y;
    let normal = localPlane / planeExtent;
    let lowArm = qRotate(q, -normal * extents);
    let entryVelocity = v + select(vec3f(0), cross(omega, lowArm), board);
    let impact = max(0.0, -entryVelocity.y + dot(slope, entryVelocity.xz));
    let penetration = depth + planeExtent;
    // A thin board can pass through the whole waterline between samples.
    let entering = impact > 60.0 && penetration > 0.0 && penetration <= impact * WP.dt;
    let waterNormal = normalize(vec3f(-slope.x, 1.0, -slope.y));
    let tilt = length(cross(qRotate(q, vec3f(0, 1, 0)), waterNormal));
    if (board && impact > 60.0 && penetration > 0.0) {
      let firstAngle = acos(clamp((impact * WP.dt - depth) / planeExtent, -1.0, 1.0));
      let lastAngle = acos(clamp(-depth / planeExtent, -1.0, 1.0));
      emitBoardFront(bd, q, extents, normal, slope, waterY, firstAngle, lastAngle, planeExtent, depth, v, omega, impact, tilt, h);
    }
    // Approximate fragments of the thin air film as the underside wets.
    let filmDepth = 0.6 * extents.y;
    if (board && tilt <= 0.09 && impact > 60.0 && penetration >= filmDepth
        && penetration - impact * WP.dt < filmDepth) {
      let amount = smoothstep(60.0, 230.0, impact);
      let count = u32(round(clamp(7.0 * amount * WP.scale, 0.0, 12.0)));
      emitRailBubbles(count, h * 293.0, bd, q, normal, extents, lowArm, waterNormal, v, omega, 0.22, true);
    }
    if (abs(depth) >= planeExtent && !entering) { return; }
    let d = select(depth / planeExtent, min(depth / planeExtent, -0.35), entering);
    let tangent = normalize(cross(normal, select(vec3f(1,0,0), vec3f(0,0,1), abs(normal.x) > 0.9)));
    let bitangent = cross(normal, tangent);
    let sectionRadius = sqrt(max(0.0, 1.0 - d*d));
    let strength = clamp(max(impact, length(v.xz) * 0.45) / 220.0, 0.0, 1.0);
    // Deposit by distance travelled so adjacent patches overlap even as the
    // board slows. Crossings along the dominant axis work in either direction.
    let glide = length(v.xz);
    if (board && !entering && glide > 38.0) {
      let axis = select(vec2f(0, sign(v.z)), vec2f(sign(v.x), 0), abs(v.x) > abs(v.z));
      let axisSpeed = dot(v.xz, axis);
      let spacing = 5.0 / clamp(WP.scale, 0.01, 2.0);
      let distance = dot(bd.xz, axis);
      // Resolve both endpoints on the same side of an exact grid crossing
      // when the f32 timestep is a fraction wider than one deposit interval.
      let phase = distance / spacing + 1e-5;
      let mark = floor(phase);
      let crossings = u32(mark - floor(phase - axisSpeed * WP.dt / spacing));
      let aft = qRotate(vec4f(-q.xyz, q.w), vec3f(-v.x, 0.0, -v.z)) * extents;
      let stern = atan2(dot(aft, bitangent), dot(aft, tangent));
      for (var k = 0u; k < 2u * min(crossings, 4u); k++) {
        let backtrack = max(0.0, distance - (mark - f32(k / 2u)) * spacing) / axisSpeed;
        let jitter = hash11(WP.seed + 27.1 * f32(k));
        let angle = stern + select(-1.0, 1.0, (k & 1u) == 1u) * (0.84 + 0.20 * jitter);
        let dir = cos(angle) * tangent + sin(angle) * bitangent;
        let arm = qRotate(q, (normal * d + dir * sectionRadius) * extents);
        let outward = rimOutward(dir, extents, q, slope, true);
        if (atomicAdd(&counters[8], 1u) >= MAX_WW_SPAWN) { break; }
        let slot = atomicAdd(&counters[9], 1u) % min(WP.cap, CAPWW);
        if (ww[slot * 2u].w > 0.02) { continue; }
        let xz = bd.xz - v.xz * backtrack + arm.xz + outward * 2.0;
        let drift = v.xz * 0.10 + outward * (4.0 + 0.12 * glide);
        ww[slot * 2u] = vec4f(xz.x, waterY + dot(slope, xz - bd.xz) + 1.0, xz.y, 0.83 + 0.37 * jitter);
        ww[slot * 2u + 1u] = vec4f(drift.x, 0.0, drift.y, BOARD_WAKE);
      }
    }
    // After the first contact, a tilted rail that keeps sinking keeps
    // entraining air, at a rate set by its tilt and its sinking speed.
    if (board && !entering && tilt > 0.09 && penetration > 0.0) {
      let expected = RAIL_BUBBLE_RATE * smoothstep(0.09, 0.55, tilt) * smoothstep(25.0, 200.0, impact)
                   * WP.dt * clamp(WP.scale, 0.0, 2.0);
      let count = u32(min(floor(expected + hash11(h * 71.3 + 5.0)), 12.0));
      if (count > 0u) {
        emitRailBubbles(count, h * 517.0, bd, q, normal, extents, lowArm, waterNormal, v, omega, 0.6, false);
      }
    }
    if (board && impact > 60.0) {
      // The first contact of a tilted rail releases a small burst of air.
      if (entering && tilt > 0.09) {
        let amount = smoothstep(0.09, 0.55, tilt) * smoothstep(60.0, 260.0, impact);
        let bubbles = u32(round(clamp((2.0 + 5.0 * amount) * WP.scale, 0.0, 9.0)));
        emitRailBubbles(bubbles, h * 293.0, bd, q, normal, extents, lowArm, waterNormal, v, omega, 0.22, false);
      }
      return;
    }
    // A descending rim crosses this level once. Reserve an entire closed loop
    // so pool pressure cannot leave half a crown at birth. A negative tag
    // points to the next rim vertex, including the closing edge across wrap.
    if (impact > 60.0) {
      if (!entering) { return; }
      let count = 32u;
      let cap = min(WP.cap, CAPWW);
      if (cap < count || atomicAdd(&counters[8], count) + count > MAX_WW_SPAWN) { return; }
      let base = atomicAdd(&counters[9], count) % cap;
      for (var k = 0u; k < count; k++) {
        let rec = ((base + k) % cap) * 2u;
        if (ww[rec].w > 0.02) { return; }
      }
      for (var k = 0u; k < count; k++) {
        let grain = hash11(f32(k) * 13.71 + h * 293.0);
        let u = (f32(k) + 0.58 * (grain - 0.5)) / f32(count);
        let angle = 6.2831853 * (u + h);
        let dir = cos(angle) * tangent + sin(angle) * bitangent;
        let arm = qRotate(q, (normal * d + dir * sectionRadius) * extents);
        let radial = rimOutward(dir, extents, q, slope, board);
        let speed = clamp(impact, 60.0, 440.0);
        // Periodic noise keeps neighbouring parts of the rim together across
        // the closing seam. Each impact has a different set of broad lobes.
        let cell = fract(u + h) * 7.0;
        let knot = floor(cell);
        let seed = h * 351.1;
        let lobe = mix(hash11(seed + knot * 9.71), hash11(seed + ((knot+1.0) % 7.0) * 9.71),
                       smoothstep(0.0, 1.0, fract(cell)));
        let pointVelocity = v + cross(omega, arm);
        let front = dot(pointVelocity.xz, radial) / max(spd, 1.0);
        let finger = clamp(0.55 * lobe + 0.45 * grain + 0.27 * front, 0.0, 1.0);
        let thickness = clamp(0.81 * grain + 0.45 * lobe + 0.16 * front - 0.12, 0.0, 1.0);
        let spread = 0.84 * (0.66 + 0.60 * lobe + 0.20 * grain + 0.18 * front);
        let lateral = radial * speed * spread + v.xz * 0.62;
        let xz = bd.xz + arm.xz + radial;
        let pos = vec3f(xz.x, waterY + dot(slope, xz - bd.xz) + 1.5, xz.y);
        let slot = (base + k) % cap;
        let next = (base + ((k + 1u) % count)) % cap;
        ww[slot * 2u] = vec4f(pos, 0.466 + 0.080 * lobe + 0.023 * grain);
        ww[slot * 2u + 1u] = vec4f(lateral.x, speed * (0.35 + 0.52 * finger * finger), lateral.y, crownTag(next, pos.y - 1.5, thickness));
      }
      return;
    }
    if (h > strength * WP.dt * WP.scale * 90.0) { return; }
    for (var k = 0u; k < 8u; k++) {
      let jitter = hash11(WP.seed + f32(k)*17.3);
      let theta = 6.2831853 * (f32(k)/8.0 + h + jitter*0.04);
      let sectionDir = cos(theta) * tangent + sin(theta) * bitangent;
      let unit = normal * d + sectionDir * sectionRadius;
      let arm = qRotate(q, unit * extents);
      let radial = rimOutward(sectionDir, extents, q, slope, board);
      let pointVelocity = v + cross(omega, arm);
      let drive = max(0.0, -pointVelocity.y + dot(slope, pointVelocity.xz))
               + 0.45 * max(0.0, dot(radial, pointVelocity.xz));
      if (drive < 32.0) { continue; }
      if (atomicAdd(&counters[8], 1u) >= MAX_WW_SPAWN) { break; }
      let slot = atomicAdd(&counters[9], 1u) % min(WP.cap, CAPWW);
      if (ww[slot * 2u].w > 0.02) { continue; }
      let rimSpeed = impact * clamp(-d / max(sectionRadius, 0.2), 0.0, 1.8);
      let outward = radial * (rimSpeed + drive * (0.42 + 0.2*jitter)) + pointVelocity.xz*0.25;
      let xz = bd.xz + arm.xz + radial * (1.0 + jitter);
      ww[slot * 2u] = vec4f(xz.x, bd.y + arm.y + 1.0, xz.y, 0.44 + strength*0.22);
      ww[slot * 2u + 1u] = vec4f(outward.x, drive*(0.16 + 0.12*jitter), outward.y, IMPACT_SPRAY);
    }
    return;
  }
  if (h > I * WP.dt * WP.scale * 28.0) { return; }
  let spawned = atomicAdd(&counters[8], 1u);
  if (spawned >= MAX_WW_SPAWN) { return; }
  let slot = atomicAdd(&counters[9], 1u) % min(WP.cap, CAPWW);
  if (ww[slot * 2u].w > 0.02) { return; }
  let n = select(vec3f(0.0, 1.0, 0.0), v / spd, spd > 1.0);
  let jitter = vec3f(h - 0.5, hash11(f32(b) + 4.2) - 0.5, hash11(WP.seed + f32(b)) - 0.5) * 8.0;
  let entry = wwSurfaceEntry(bd.y, r);
  if (entry > 1.5) { return; }
  if (entry > 0.5) {
    // Air dragged down behind an entering body is released from its wake.
    let size = bubbleSampleRadius(hash11(f32(b) * 3.1 + WP.seed), 1.5, BUBBLE_R_MAX);
    ww[slot * 2u] = vec4f(bd.xyz - n * (r * 0.85) + jitter, 1.2);
    ww[slot * 2u + 1u] = vec4f(v * 0.35 + jitter * 3.0, bubbleEncode(BUBBLE_TYPE_UNDERWATER, size));
    return;
  }
  ww[slot * 2u] = vec4f(bd.xyz + n * (r * 0.92) + jitter, 0.48 + I * 0.7);
  ww[slot * 2u + 1u] = vec4f(v * 0.78 + jitter * 9.0, 1.0);
}
`;

export const kWwRock3 = HEAD + WW_P + BUBBLE_WGSL + WW_SURFACE + `
@group(0) @binding(1) var<storage, read>       obst : array<vec4f>;
@group(0) @binding(2) var<storage, read>       rVel : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> ww   : array<vec4f>;
@group(0) @binding(4) var<storage, read_write> counters: array<atomic<u32>>;
@group(0) @binding(5) var<uniform> WP : WwP;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let k = gid.x;
  if (k >= min(P.obstN, MAX_OBSTC) || WP.scale < 0.01) { return; }
  let o = obst[k];
  if (o.w < 1.0) { return; }
  let v = rVel[k].xyz;
  let spd = length(v);
  if (spd < 32.0) { return; }
  let I = clamp(spd / 200.0, 0.0, 1.0);
  let h = hash21(vec2f(f32(k) * 2.9 + WP.seed, WP.seed * 0.23));
  if (h > I * WP.dt * WP.scale * 16.0) { return; }
  let spawned = atomicAdd(&counters[8], 1u);
  if (spawned >= MAX_WW_SPAWN) { return; }
  let slot = atomicAdd(&counters[9], 1u) % min(WP.cap, CAPWW);
  if (ww[slot * 2u].w > 0.02) { return; }
  let jitter = vec3f(h - 0.5, hash11(f32(k) + 5.1) - 0.5, hash11(WP.seed + f32(k)) - 0.5) * 7.0;
  let entry = wwSurfaceEntry(o.y, o.w);
  if (entry > 1.5) { return; }
  if (entry > 0.5) {
    let n = v / spd;
    let size = bubbleSampleRadius(hash11(f32(k) * 2.3 + WP.seed), 1.5, BUBBLE_R_MAX);
    ww[slot * 2u] = vec4f(o.xyz - n * (o.w * 0.85) + jitter, 1.2);
    ww[slot * 2u + 1u] = vec4f(v * 0.35 + jitter * 3.0, bubbleEncode(BUBBLE_TYPE_UNDERWATER, size));
    return;
  }
  ww[slot * 2u] = vec4f(o.xyz + jitter, 0.40 + I * 0.6);
  ww[slot * 2u + 1u] = vec4f(v * 0.7 + jitter * 8.0, 1.0);
}
`;

export const kWwStep3 = HEAD + WW_P + BUBBLE_WGSL + WW_SURFACE + `
fn wwGravity(xi : vec3f) -> vec3f {
  var gravity = vec3f(0.0, -1.0, 0.0);
  if ((P.mode & MODE_GRAV_SPHERE) != 0u) {
    let offset = 0.5 * vec3f(P.minX+P.maxX, P.minY+P.maxY, P.minZ+P.maxZ) - xi;
    gravity = 0.85 * offset / max(length(offset), 6.0);
  } else if ((P.mode & MODE_GRAV_ZERO) != 0u) { gravity = vec3f(0.0); }
  else if ((P.mode & MODE_GRAV_INVERT) != 0u) { gravity.y = 1.0; }
  else if ((P.mode & MODE_GRAV_TILT) != 0u) { gravity = vec3f(0.55, -0.84, 0.0); }
  return gravity;
}
@group(0) @binding(1) var<storage, read>       pv      : array<vec4f>;
// Velocity of the step's real displacement (saved before cohesion/XSPH are
// added for the next step). At rest it is zero, unlike velBuf near the surface.
@group(0) @binding(2) var<storage, read>       flowVel : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive   : array<u32>;
@group(0) @binding(4) var<storage, read>       gstart  : array<u32>;
@group(0) @binding(5) var<storage, read>       sidx    : array<u32>;
@group(0) @binding(6) var<storage, read_write> ww      : array<vec4f>;
@group(0) @binding(7) var<storage, read_write> counters: array<atomic<u32>>;
@group(0) @binding(8) var<uniform> WP : WwP;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= min(WP.cap, CAPWW)) { return; }
  var rec = ww[i * 2u];
  if (rec.w <= 0.0) { return; }
  var vel = ww[i * 2u + 1u].xyz;
  var typ = ww[i * 2u + 1u].w;
  let xi = rec.xyz;
  let cb = cellId(xi);
  let ci = i32(cb);
  let gx = i32(P.gw); let gy = i32(P.gh);
  let czi = ci / (gx * gy);
  let cyi = (ci - czi * gx * gy) / gx;
  let cxi = ci - czi * gx * gy - cyi * gx;
  let gravity = wwGravity(xi);
  let gRatio = length(gravity);
  // Buoyancy points against gravity; without gravity there is no rise.
  let hasUp = gRatio > 1e-3;
  let up = select(vec3f(0.0, 1.0, 0.0), -gravity / max(gRatio, 1e-4), hasUp);
  var n = 0u;
  var vF = vec3f(0.0);
  // Highest liquid neighbour centre along up (with standard gravity, its y).
  var localTop = -1e6;
  // Same, lowered by a spherical cap of radius BUBBLE_SURFACE_CAP over the
  // neighbour's horizontal offset, so a higher neighbour on a nearby slope does
  // not lift the surface estimate at the bubble.
  var capTop = -1e6;
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
          let j = sidx[e];
          let dxyz = xi - pv[j].xyz;
          if (dot(dxyz, dxyz) >= HR2) { continue; }
          n++;
          vF += flowVel[j].xyz;
          let rise = dot(pv[j].xyz, up);
          localTop = max(localTop, rise);
          let across2 = max(dot(dxyz, dxyz) - dot(dxyz, up) * dot(dxyz, up), 0.0);
          capTop = max(capTop, rise - bubbleSurfaceCapDrop(across2));
        }
      }
    }
  }
  if (n > 0u) { vF /= f32(n); }
  // Local free surface along up. Below about HRAD of liquid the highest
  // neighbour is not the surface, but it is then well above the bubble.
  let surfUp = bubbleLocalSurface(capTop, S);
  let heightUp = dot(xi, up);
  let e1 = normalize(cross(up, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(up.x) > 0.9)));
  let e2 = cross(up, e1);
  let bubbleHash = hash11(f32(i) * 0.731 + 1.9);
  var life = rec.w;
  var popRadius = 0.0;
  // Ihmsen 2012 : le type naît à l'émission. On ne change que les
  // transitions nettes, pour que l'écume reste collée à la crête.
  if (typ == BOARD_WAKE) {
    if (!wwBasinSurface()) { life = 0.0; }
  } else if (typ < 0.0) {
    // Thinning rim sectors detach at staggered ages, retaining their momentum.
    if (life <= 0.38) { typ = crownDropTag(typ); }
  } else if (typ == IMPACT_SPRAY || isCrownDrop(typ)) {
    if (vel.y <= 0.0 && n > 1u) { typ = IMPACT_FOAM; }
  } else if (typ < 1.5) {
    if (n > 8u) { typ = 2.0; }
  } else if (typ < 2.5) {
    let surfaceBubble = bubbleIsSurface(typ);
    if (n > 22u) {
      // Pulled back under: plain foam becomes a bubble, a floating bubble keeps its size.
      let size = select(bubbleSampleRadius(bubbleHash, BUBBLE_R_MIN, BUBBLE_R_MAX), bubbleRadius(typ), surfaceBubble);
      typ = bubbleEncode(BUBBLE_TYPE_UNDERWATER, size);
      life = max(life, 1.0);
    } else if (surfaceBubble && (n < 2u || life <= WP.dt + 0.02)) {
      popRadius = bubbleRadius(typ);
    } else if (n < 2u) {
      typ = select(1.0, IMPACT_SPRAY, typ == IMPACT_FOAM);
    }
  } else if (n == 0u || (wwBasinSurface() && xi.y > P.surfaceY + 2.0 * S)) {
    popRadius = bubbleRadius(typ);
  } else if (select(n < 8u, n <= 22u && bubbleReachesSurface(heightUp, bubbleRadius(typ), surfUp), hasUp)) {
    // At the free surface (its top reaches the local surface; without gravity,
    // at the liquid's edge) the bubble floats as a dome until its film drains.
    // Tap-water films last from a fraction of a second to about two seconds,
    // longer for small bubbles.
    let size = bubbleRadius(typ);
    typ = bubbleEncode(BUBBLE_TYPE_SURFACE, size);
    life = (0.15 + 1.6 * bubbleHash * bubbleHash) * (1.0 + 1.5 * exp(-size));
  }
  if (popRadius > 0.0) {
    // The cap bursts and the cavity collapse throws a jet drop upward. Small
    // bubbles throw faster, higher drops; the record itself becomes the top drop.
    let gSim = P.grav * max(gRatio, 0.05);
    let vJet = sqrt(2.0 * gSim * bubbleJetHeight(popRadius));
    vel = vF * 0.5 + up * vJet * (0.75 + 0.5 * bubbleHash);
    typ = 1.0;
    life = 0.5;
    let extra = select(1u, 2u, popRadius < 2.5);
    for (var k = 0u; k < extra; k++) {
      if (atomicAdd(&counters[8], 1u) >= MAX_WW_SPAWN) { break; }
      let slot = atomicAdd(&counters[9], 1u) % min(WP.cap, CAPWW);
      if (slot == i || ww[slot * 2u].w > 0.02) { continue; }
      let a = 6.2831853 * fract(bubbleHash * 7.13 + f32(k) * 0.37);
      let side = cos(a) * e1 + sin(a) * e2;
      let dropVel = vF * 0.5 + up * vJet * (0.45 - 0.12 * f32(k)) + side * (0.25 * vJet + 5.0 * popRadius);
      ww[slot * 2u] = vec4f(xi + side * popRadius * 0.6, 0.35);
      ww[slot * 2u + 1u] = vec4f(dropVel, 1.0);
    }
  } else if (typ < 1.5) {
    vel += gravity * P.grav * WP.dt;
    if (isCrownDrop(typ)) {
      vel *= exp(-1.8 * WP.dt / crownDropRadius(typ));
    } else {
      vel *= 0.992;
    }
  } else if (bubbleIsSurface(typ)) {
    // A floating bubble drifts with the surface flow and buoyancy holds its
    // centre at the local surface. Without gravity nothing holds it.
    vel = vF + up * select(0.0, bubbleFloatLift(heightUp, surfUp), hasUp);
  } else if (typ == BOARD_WAKE) {
    let level = select(P.surfaceY, min(localTop + 0.5 * S, P.surfaceY + S), n > 0u);
    let drift = mix(vel.xz, vF.xz, 1.0 - exp(-2.8 * WP.dt));
    vel = vec3f(drift.x, clamp((level + 1.0 - xi.y) * 9.0, -80.0, 80.0), drift.y);
  } else if (typ == IMPACT_FOAM) {
    let drift = mix(vF.xz, vel.xz, exp(-6.0 * WP.dt));
    vel = vec3f(drift.x, vF.y, drift.y);
  } else if (typ < 2.5) {
    vel = mix(vel, vF, 0.82);
    vel *= 0.992;
  } else {
    // The bubble moves with the water plus a slip velocity that relaxes toward
    // its terminal rise. Bubbles above about 2 mm zigzag, then spiral, with a
    // wavelength of about ten diameters (Strouhal number 0.1).
    let size = bubbleRadius(typ);
    let timeScale = bubbleTimeScale(P.grav);
    let riseReal = bubbleRiseSpeedReal(2.0 * size, gRatio);
    let riseSim = riseReal * 1000.0 * timeScale;
    let phase = 6.2831853 * (0.1 / (2.0 * size) * dot(xi, up) + bubbleHash);
    let theta = 6.2831853 * fract(bubbleHash * 3.7);
    let a1 = cos(theta) * e1 + sin(theta) * e2;
    let a2 = cos(theta) * e2 - sin(theta) * e1;
    let spiral = smoothstep(3.0, 5.0, 2.0 * size);
    let lateral = bubbleWobbleAmplitude(size) * riseSim * (sin(phase) * a1 + spiral * cos(phase) * a2);
    let riseTarget = up * riseSim + lateral;
    // Added-mass relaxation time v/(2g), in simulated seconds.
    let tau = clamp(riseReal / (19.62 * max(gRatio, 0.05)) / timeScale, 0.005, 0.5);
    let slip = vel - vF;
    vel = vF + riseTarget + (slip - riseTarget) * exp(-WP.dt / tau);
  }
  let sp = length(vel);
  if (sp > 1800.0) { vel *= 1800.0 / sp; }
  var next = xi + vel * WP.dt;
  if (typ > 2.5 || bubbleIsSurface(typ)) {
    // Bubbles, underwater or floating, stay inside the tank walls and floor.
    let size = bubbleRadius(typ);
    next = clamp(next, vec3f(P.minX, P.minY, P.minZ) + size, vec3f(P.maxX, P.maxY, P.maxZ) - size);
  }
  // Underwater bubbles dissolve, the smallest within a few seconds; floating
  // ones are timed by their film.
  var decay = 0.03 + 0.25 * exp(-2.0 * (bubbleRadius(typ) - BUBBLE_R_MIN));
  if (typ < 1.5) { decay = 1.8; } else if (bubbleIsSurface(typ)) { decay = 1.0; } else if (typ < 2.5) { decay = 0.12; }
  if (typ < 0.0) { decay = 1.0; }
  if (typ == IMPACT_FOAM) { decay = 0.9; }
  if (typ == BOARD_WAKE) { decay = 0.64; }
  rec = vec4f(next, life - WP.dt * decay);
  if (rec.y < P.minY - 40.0 || rec.y > P.maxY + 80.0) { rec.w = 0.0; }
  ww[i * 2u] = rec;
  ww[i * 2u + 1u] = vec4f(vel, typ);
  if (rec.w > 0.02) { atomicAdd(&counters[10], 1u); }
}
`;
