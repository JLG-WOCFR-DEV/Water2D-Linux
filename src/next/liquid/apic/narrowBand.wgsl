// P9 experiment, Ferstl et al., Narrow Band FLIP, Eurographics/Wiley 2016, doi:10.1111/cgf.12825
// https://doi.org/10.1111/cgf.12825 (accessed 2026-10-19). R=3, r=1.5 for the quadratic APIC support.
// Pure, closed-volume water only. Integer scans allocate markers in a fixed order. No floating-point atomics.
struct NBParams { dims: vec4u, lo: vec4f, hi: vec4f, sim: vec4f, gravity: vec4f, solver: vec4f, flags: vec4u, shapes: vec4f }
struct NBBody { posRadius: vec4f, velocity: vec4f, props: vec4f, grabTarget: vec4f, colour: vec4f }
struct NBMotion { acceleration: vec4f, center: vec4f, step: vec4f, rotation: vec4f }
struct NBImpulse { centerRadius: vec4f, delta: vec4f }
struct NBImpulses { items: array<NBImpulse, 16> }
struct NBControl {
  targetVolume: f32, offset: f32, volume: f32, area: f32,
  free: u32, need: u32, markers: u32, budget: u32,
  coreWeight: u32, pad0: u32, pad1: u32, pad2: u32,
}
@group(0) @binding(0) var<uniform> N: NBParams;
// Binding 1 and PackedParticle/loadParticle/storeParticle come from particleLayout.wgsl.
@group(0) @binding(2) var<storage, read> velocity: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> distance: array<f32>;
@group(0) @binding(4) var<storage, read_write> advectedVelocity: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> advectedDistance: array<f32>;
@group(0) @binding(6) var<storage, read_write> markerCount: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read_write> freeFlags: array<u32>;
@group(0) @binding(8) var<storage, read_write> scanSource: array<u32>;
@group(0) @binding(9) var<storage, read_write> scanPrefix: array<u32>;
@group(0) @binding(10) var<storage, read_write> blockSums: array<u32>;
@group(0) @binding(11) var<storage, read_write> blockPrefix: array<u32>;
@group(0) @binding(12) var<storage, read_write> freeIndices: array<u32>;
@group(0) @binding(13) var<storage, read_write> control: NBControl;
@group(0) @binding(14) var<storage, read> nbBodies: array<NBBody>;
@group(0) @binding(15) var<uniform> nbMotion: NBMotion;
@group(0) @binding(16) var<uniform> nbImpulses: NBImpulses;
@group(0) @binding(18) var<storage, read_write> displayParticles: array<PackedParticle>;
@group(0) @binding(19) var<storage, read> types: array<u32>;
@group(0) @binding(20) var<storage, read_write> volumePartials: array<vec2f>;
@group(0) @binding(22) var<storage, read_write> displayControl: NBControl;
const BAND = 3.0;
const COUPLING = 1.5;
fn nbCoord(i: u32, d: vec3u) -> vec3i { return vec3i(i32(i % d.x), i32(i / d.x % d.y), i32(i / (d.x * d.y))); }
fn nbIndex(c: vec3i, d: vec3u) -> u32 { return u32(c.x) + d.x * (u32(c.y) + d.y * u32(c.z)); }
fn nbAxis(a: u32) -> vec3f { var e = vec3f(0.0); e[a] = 1.0; return e; }
fn nbCells() -> u32 { return N.dims.x * N.dims.y * N.dims.z; }
fn nbFaces() -> vec3u { return N.dims.xyz + 1u; }
fn sampleComponent(point: vec3f, a: u32) -> f32 {
  let x = point - 0.5 + 0.5 * nbAxis(a); let base = vec3i(floor(x)); let f = fract(x); var sum = 0.0;
  for (var k = 0u; k < 8u; k++) {
    let offset = vec3i(i32(k & 1u), i32((k >> 1u) & 1u), i32(k >> 2u));
    let w = select(1.0 - f, f, offset != vec3i(0));
    let c = clamp(base + offset, vec3i(0), vec3i(nbFaces()) - 1);
    sum += w.x * w.y * w.z * velocity[nbIndex(c, nbFaces())][a];
  }
  return sum;
}
fn sampleVelocity(point: vec3f) -> vec3f { return vec3f(sampleComponent(point, 0u), sampleComponent(point, 1u), sampleComponent(point, 2u)); }
fn sampleDistance(point: vec3f) -> f32 {
  let x = clamp(point, N.lo.xyz + 0.5, N.hi.xyz - 0.5) - 0.5; let base = vec3i(floor(x)); let f = fract(x); var sum = 0.0;
  for (var k = 0u; k < 8u; k++) {
    let o = vec3i(i32(k & 1u), i32((k >> 1u) & 1u), i32(k >> 2u)); let w = select(1.0 - f, f, o != vec3i(0));
    sum += w.x * w.y * w.z * distance[nbIndex(clamp(base + o, vec3i(0), vec3i(N.dims.xyz) - 1), N.dims.xyz)];
  }
  return sum;
}
fn sampleAdvectedDistance(point: vec3f) -> f32 {
  let x = clamp(point, N.lo.xyz + 0.5, N.hi.xyz - 0.5) - 0.5; let base = vec3i(floor(x)); let f = fract(x); var sum = 0.0;
  for (var k = 0u; k < 8u; k++) {
    let o = vec3i(i32(k & 1u), i32((k >> 1u) & 1u), i32(k >> 2u)); let w = select(1.0 - f, f, o != vec3i(0));
    sum += w.x * w.y * w.z * advectedDistance[nbIndex(clamp(base + o, vec3i(0), vec3i(N.dims.xyz) - 1), N.dims.xyz)];
  }
  return sum;
}
fn bodyDistanceBound(point: vec3f) -> f32 {
  var result = 1e9;
  for (var i = 0u; i < N.flags.z; i++) {
    let b = nbBodies[i]; if (b.velocity.w < 0.5) { continue; }
    let bound = select(1.0, 1.8, b.props.w >= 1.0);
    result = min(result, length(point - b.posRadius.xyz) - bound * b.posRadius.w);
  }
  return result;
}
fn advectAt(i: u32, kick: bool, reframe: bool) {
  if (i == 0u) { control.offset = 0.0; }
  if (i < nbCells()) {
    let point = vec3f(nbCoord(i, N.dims.xyz)) + 0.5;
    advectedDistance[i] = sampleDistance(point - N.sim.x * sampleVelocity(point));
  }
  let d = nbFaces(); if (i >= d.x * d.y * d.z) { return; }
  let node = vec3f(nbCoord(i, d)); var v = vec3f(0.0);
  for (var a = 0u; a < 3u; a++) {
    let point = node + 0.5 - 0.5 * nbAxis(a);
    v[a] = sampleComponent(point - N.sim.x * sampleVelocity(point), a);
    if (reframe) {
      let r = point - nbMotion.center.xyz;
      v[a] -= nbMotion.center.w * cross(vec3f(0.0, 1.0, 0.0), r)[a];
    }
    if (kick) { for (var j = 0u; j < N.flags.y; j++) {
      let impulse = nbImpulses.items[j]; let q = length(point - impulse.centerRadius.xyz) / max(impulse.centerRadius.w, 1e-3);
      if (q < 1.0) { let w = 1.0 - q * q; v[a] += impulse.delta[a] * w * w; }
    } }
  }
  advectedVelocity[i] = vec4f(v, 0.0);
}
@compute @workgroup_size(64) fn advect(@builtin(global_invocation_id) id: vec3u) { advectAt(id.x, false, false); }
@compute @workgroup_size(64) fn advectKick(@builtin(global_invocation_id) id: vec3u) { advectAt(id.x, true, false); }
@compute @workgroup_size(64) fn advectFrame(@builtin(global_invocation_id) id: vec3u) { advectAt(id.x, false, true); }
@compute @workgroup_size(64) fn advectBoth(@builtin(global_invocation_id) id: vec3u) { advectAt(id.x, true, true); }
@compute @workgroup_size(1) fn initialize() { control = NBControl(f32(N.dims.w) / N.sim.z, 0.0, 0.0, 0.0, 0u, 0u, N.dims.w, 0u, 0u, 0u, 0u, 0u); }
@compute @workgroup_size(64) fn retireAndCount(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= N.dims.w) { return; } let p = particles[id.x];
  var isLive = p.pos.w >= 0.0 && p.pos.y >= N.lo.y;
  if (isLive && sampleAdvectedDistance(p.pos.xyz) < -BAND && bodyDistanceBound(p.pos.xyz) > BAND + 1.0) { particles[id.x].pos.w = -1.0; isLive = false; }
  freeFlags[id.x] = u32(!isLive);
  if (isLive) { atomicAdd(&markerCount[nbIndex(vec3i(floor(p.pos.xyz)), N.dims.xyz)], 1u); }
}
@compute @workgroup_size(64) fn countNeeds(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= nbCells()) { return; } let c = nbCoord(id.x, N.dims.xyz); let point = vec3f(c) + 0.5;
  let phi = advectedDistance[id.x]; let body = bodyDistanceBound(point); var need = 0u;
  let inside = all(point > N.lo.xyz) && all(point < N.hi.xyz) && types[id.x] != 3u;
  if (inside && phi < -COUPLING && (phi >= -BAND - 0.5 || (body >= COUPLING && body <= BAND + 1.0))) {
    need = 8u - min(8u, atomicLoad(&markerCount[id.x]));
  }
  scanSource[id.x] = need;
}
var<workgroup> leaves: array<u32, 256>;
var<workgroup> totals: array<u32, 2048>;
var<workgroup> totalValue: u32;
@compute @workgroup_size(256) fn scanBlocks(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  var value = 0u; if (id.x < arrayLength(&scanSource)) { value = scanSource[id.x]; } leaves[lane] = value; workgroupBarrier();
  for (var stride = 1u; stride < 256u; stride *= 2u) {
    let j = (lane + 1u) * stride * 2u - 1u; if (j < 256u) { leaves[j] += leaves[j - stride]; } workgroupBarrier();
  }
  if (lane == 0u) { blockSums[group.x] = leaves[255]; leaves[255] = 0u; } workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride /= 2u) {
    let j = (lane + 1u) * stride * 2u - 1u;
    if (j < 256u) { let a = leaves[j - stride]; leaves[j - stride] = leaves[j]; leaves[j] += a; } workgroupBarrier();
  }
  if (id.x < arrayLength(&scanSource)) { scanPrefix[id.x] = leaves[lane]; }
}
fn scanBlockTotals(lane: u32) -> u32 {
  for (var i = lane; i < 2048u; i += 256u) { var v = 0u; if (i < arrayLength(&blockSums)) { v = blockSums[i]; } totals[i] = v; } workgroupBarrier();
  for (var stride = 1u; stride < 2048u; stride *= 2u) {
    for (var i = lane; i < 2048u / (2u * stride); i += 256u) { let j = (i + 1u) * stride * 2u - 1u; totals[j] += totals[j - stride]; } workgroupBarrier();
  }
  if (lane == 0u) { totalValue = totals[2047]; totals[2047] = 0u; } workgroupBarrier();
  for (var stride = 1024u; stride > 0u; stride /= 2u) {
    for (var i = lane; i < 2048u / (2u * stride); i += 256u) { let j = (i + 1u) * stride * 2u - 1u; let a = totals[j - stride]; totals[j - stride] = totals[j]; totals[j] += a; } workgroupBarrier();
  }
  for (var i = lane; i < arrayLength(&blockSums); i += 256u) { blockPrefix[i] = totals[i]; }
  return workgroupUniformLoad(&totalValue);
}
@compute @workgroup_size(256) fn freeTotals(@builtin(local_invocation_index) lane: u32) { let sum = scanBlockTotals(lane); if (lane == 0u) { control.free = sum; } }
@compute @workgroup_size(256) fn needTotals(@builtin(local_invocation_index) lane: u32) {
  let sum = scanBlockTotals(lane); if (lane == 0u) { control.need = sum; control.markers = N.dims.w - control.free + min(sum, control.free); control.budget += u32(sum > control.free); }
}
@compute @workgroup_size(256) fn coreTotals(@builtin(local_invocation_index) lane: u32) { let sum = scanBlockTotals(lane); if (lane == 0u) { control.coreWeight = sum; } }
@compute @workgroup_size(64) fn scatterFree(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < arrayLength(&freeFlags) && freeFlags[id.x] != 0u) { freeIndices[scanPrefix[id.x] + blockPrefix[id.x / 256u]] = id.x; }
}
fn seedAt(point: vec3f) -> Particle {
  let v = sampleVelocity(point); var rows = array<vec3f, 3>(vec3f(0.0), vec3f(0.0), vec3f(0.0));
  for (var a = 0u; a < 3u; a++) { for (var b = 0u; b < 3u; b++) { rows[a][b] = sampleComponent(point + 0.5 * nbAxis(b), a) - sampleComponent(point - 0.5 * nbAxis(b), a); } }
  return Particle(vec4f(point, 1.0), vec4f(v, 0.0), vec4f(rows[0], 0.0), vec4f(rows[1], 0.0), vec4f(rows[2], 0.0));
}
fn cellPoint(c: vec3i, j: u32) -> vec3f {
  let fraction = 0.25 + 0.5 * vec3f(f32(j & 1u), f32((j >> 1u) & 1u), f32((j >> 2u) & 1u));
  let lo = max(vec3f(c), N.lo.xyz + 1e-4); let hi = min(vec3f(c) + 1.0, N.hi.xyz - 1e-4);
  return mix(lo, hi, fraction);
}
@compute @workgroup_size(64) fn seedBand(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= nbCells()) { return; } let start = scanPrefix[id.x] + blockPrefix[id.x / 256u]; let c = nbCoord(id.x, N.dims.xyz);
  for (var j = 0u; j < scanSource[id.x]; j++) { let rank = start + j; if (rank < control.free) { storeParticle(freeIndices[rank], seedAt(cellPoint(c, j))); } }
}
@compute @workgroup_size(64) fn resetCounts(@builtin(global_invocation_id) id: vec3u) { if (id.x < arrayLength(&markerCount)) { atomicStore(&markerCount[id.x], 0u); } }
@compute @workgroup_size(64) fn markCore(@builtin(global_invocation_id) id: vec3u) {
  let d = nbFaces(); if (id.x >= d.x * d.y * d.z) { return; } let n = vec3f(nbCoord(id.x, d)); var flags = 0u;
  for (var a = 0u; a < 3u; a++) { let point = n + 0.5 - 0.5 * nbAxis(a); if (sampleDistance(point) < -COUPLING && bodyDistanceBound(point) > COUPLING + 1.0) { flags |= 1u << (a + 3u); } }
  advectedVelocity[id.x].w = f32(flags);
}
fn cellVolume(c: vec3i) -> f32 { let extent = max(vec3f(0.0), min(vec3f(c) + 1.0, N.hi.xyz) - max(vec3f(c), N.lo.xyz)); return extent.x * extent.y * extent.z; }
var<workgroup> volumes: array<vec2f, 256>;
@compute @workgroup_size(256) fn partialVolume(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  var value = vec2f(0.0);
  if (id.x < nbCells() && types[id.x] != 3u) { let phi = distance[id.x] + control.offset; let weight = cellVolume(nbCoord(id.x, N.dims.xyz)); value = weight * vec2f(clamp(0.5 - phi, 0.0, 1.0), f32(abs(phi) < 0.5)); }
  volumes[lane] = value; workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride /= 2u) { if (lane < stride) { volumes[lane] += volumes[lane + stride]; } workgroupBarrier(); }
  if (lane == 0u) { volumePartials[group.x] = volumes[0]; }
}
@compute @workgroup_size(256) fn correctVolume(@builtin(local_invocation_index) lane: u32) {
  let n = arrayLength(&volumePartials); let chunk = (n + 255u) / 256u; var sum = vec2f(0.0);
  for (var i = lane * chunk; i < min(n, (lane + 1u) * chunk); i++) { sum += volumePartials[i]; } volumes[lane] = sum; workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride /= 2u) { if (lane < stride) { volumes[lane] += volumes[lane + stride]; } workgroupBarrier(); }
  if (lane == 0u) { control.volume = volumes[0].x; control.area = volumes[0].y; control.offset = clamp(control.offset + (volumes[0].x - control.targetVolume) / max(volumes[0].y, 1.0), -0.25, 0.25); }
}
@compute @workgroup_size(64) fn applyVolume(@builtin(global_invocation_id) id: vec3u) { if (id.x < nbCells()) { distance[id.x] += control.offset; } }
@compute @workgroup_size(1) fn copyDisplayControl() { displayControl = control; displayControl.need = 0u; }
@compute @workgroup_size(64) fn displayFlags(@builtin(global_invocation_id) id: vec3u) { if (id.x < N.dims.w) { let p = particles[id.x]; freeFlags[id.x] = u32(p.pos.w < 0.0 || p.pos.y < N.lo.y); } }
@compute @workgroup_size(1) fn displayPopulation() { control.markers = N.dims.w - control.free; control.need = 0u; }
@compute @workgroup_size(64) fn coreWeights(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= nbCells()) { return; } let c = nbCoord(id.x, N.dims.xyz); var weight = 0u;
  if (distance[id.x] < -BAND && bodyDistanceBound(vec3f(c) + 0.5) > BAND + 1.0 && types[id.x] != 3u) { weight = u32(round(cellVolume(c) * 4096.0)); }
  scanSource[id.x] = weight;
}
fn coreBoundary(prefix: u32) -> u32 {
  let count = N.dims.w - control.markers; if (prefix >= control.coreWeight) { return count; }
  return u32(floor(f32(count) * (f32(prefix) / max(f32(control.coreWeight), 1.0))));
}
@compute @workgroup_size(64) fn displayCore(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= nbCells() || scanSource[id.x] == 0u || control.coreWeight == 0u) { return; }
  let prefix = scanPrefix[id.x] + blockPrefix[id.x / 256u]; let start = coreBoundary(prefix); let end = coreBoundary(prefix + scanSource[id.x]); let c = nbCoord(id.x, N.dims.xyz);
  for (var j = start; j < end; j++) { let point = cellPoint(c, j - start); displayParticles[j] = PackedParticle(vec4f(point, 1.0), sampleVelocity(point), 0.0, array<f32, 8>()); }
}
@compute @workgroup_size(64) fn displayBand(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= N.dims.w || freeFlags[id.x] != 0u) { return; }
  let rank = id.x - (scanPrefix[id.x] + blockPrefix[id.x / 256u]);
  displayParticles[N.dims.w - control.markers + rank] = particles[id.x];
}
@compute @workgroup_size(64) fn seedCore(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= nbCells() || scanSource[id.x] == 0u || control.coreWeight == 0u) { return; }
  let prefix = scanPrefix[id.x] + blockPrefix[id.x / 256u]; let start = coreBoundary(prefix); let end = coreBoundary(prefix + scanSource[id.x]); let c = nbCoord(id.x, N.dims.xyz);
  for (var j = start; j < end; j++) { storeParticle(freeIndices[j], seedAt(cellPoint(c, j - start))); }
}
