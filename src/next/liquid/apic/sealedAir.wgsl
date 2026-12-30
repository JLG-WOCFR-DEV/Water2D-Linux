// Air shut in by water. The solver holds every air cell at atmospheric pressure: true of the air under the open sky,
// wrong of a pocket the sky cannot reach. A full pipe cannot pull if each hollow that opens in it lets the column go, as
// though somebody had drilled the pipe there. Here the air spreads from the open sky through the air cells, line by line
// along each axis; a pocket it does not reach keeps its volume. It enters the pressure solve with the liquid, as a fluid
// LIGHT times lighter, so that it carries a pressure and weighs next to nothing: an empty pipe does not pull.
// A hollow of a cell or so is no pocket but a gap between particles: it is filled as in deep water.
struct Params {
  dims: vec4u, // cells; w = the axis swept
  lo: vec4f,   // the tank's inside, cells
  hi: vec4f,
}
const LIGHT = 0.02;       // density of the pocket's air over the water's; the real 0.0012 slows the solve for nothing
const POCKET_DEPTH = 1.0; // cells from the water: a hollow nowhere deeper is filled
const GAP = 1u;
const POCKET = 2u;
@group(0) @binding(0) var<uniform> S: Params;
@group(0) @binding(1) var<storage, read_write> phi: array<f32>;       // distance to the surface, < 0 in liquid
@group(0) @binding(2) var<storage, read_write> cellType: array<u32>;  // 0 air, 1 fluid, 3 inside a body or a fixed box
@group(0) @binding(3) var<storage, read_write> open: array<u32>;      // 1 where the outside air reaches
@group(0) @binding(4) var<storage, read_write> matter: array<vec4f>;  // x density, z mass (as resolveMaterials), y shut in, w phi
@group(0) @binding(5) var<storage, read_write> faceVel: array<vec4f>; // w: which components are known
@group(0) @binding(6) var<storage, read_write> airVel: array<vec4f>;  // the last projected velocities; w: the bits before
@group(0) @binding(7) var<storage, read_write> pressure: array<f32>;

fn index(c: vec3u) -> u32 { return c.x + S.dims.x * (c.y + S.dims.y * c.z); }
fn cellAt(i: u32) -> vec3u { return vec3u(i % S.dims.x, (i / S.dims.x) % S.dims.y, i / (S.dims.x * S.dims.y)); }
fn cellCount() -> u32 { return S.dims.x * S.dims.y * S.dims.z; }
fn isAir(c: vec3u) -> bool {
  let x = vec3f(c) + 0.5;
  if (x.x < S.lo.x || x.z < S.lo.z || x.y < S.lo.y || x.x > S.hi.x || x.z > S.hi.z) { return false; }
  return cellType[index(c)] != 3u && phi[index(c)] >= 0.0;
}
// Nothing solid between this cell and the sky: air under open water rises and escapes, faster than this grid can carry a
// bubble, so a hollow there closes as it does in every other scene. Only a pocket under a roof stays.
fn underSky(c: vec3u) -> bool {
  for (var y = c.y + 1u; y < S.dims.y; y++) {
    if (cellType[index(vec3u(c.x, y, c.z))] == 3u) { return false; }
  }
  return true;
}
@compute @workgroup_size(64)
fn sky(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= cellCount()) { return; }
  let c = cellAt(id.x);
  open[id.x] = u32(isAir(c) && underSky(c));
}
// One line of cells per invocation, there and back: the air runs along it until something stops it.
@compute @workgroup_size(8, 8)
fn spread(@builtin(global_invocation_id) id: vec3u) {
  let a = S.dims.w;
  let u = (a + 1u) % 3u;
  let v = (a + 2u) % 3u;
  if (id.x >= S.dims[u] || id.y >= S.dims[v]) { return; }
  let count = S.dims[a];
  var c = vec3u(0u);
  c[u] = id.x;
  c[v] = id.y;
  for (var way = 0u; way < 2u; way++) {
    var reached = false;
    for (var k = 0u; k < count; k++) {
      c[a] = select(k, count - 1u - k, way == 1u);
      if (!isAir(c)) { reached = false; continue; }
      let i = index(c);
      reached = reached || open[i] == 1u;
      if (reached) { open[i] = 1u; }
    }
  }
}
@compute @workgroup_size(64)
fn find(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= cellCount()) { return; }
  let c = cellAt(id.x);
  var kind = 0u;
  if (isAir(c) && open[id.x] == 0u) {
    kind = GAP;
    for (var k = 0u; k < 27u; k++) {
      let near = vec3i(c) + vec3i(vec3u(k % 3u, (k / 3u) % 3u, k / 9u)) - 1;
      if (any(near < vec3i(0)) || any(near >= vec3i(S.dims.xyz))) { continue; }
      if (isAir(vec3u(near)) && phi[index(vec3u(near))] >= POCKET_DEPTH) { kind = POCKET; }
    }
  }
  matter[id.x] = vec4f(select(1.0, LIGHT, kind == POCKET), f32(kind), 1.0, phi[id.x]);
}
@compute @workgroup_size(64)
fn shut(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < cellCount() && matter[id.x].y > 0.0) { phi[id.x] = -0.05; }
}
fn faceAt(i: u32) -> vec3u {
  let d = S.dims.xyz + 1u;
  return vec3u(i % d.x, (i / d.x) % d.y, i / (d.x * d.y));
}
fn faceCount() -> u32 { return (S.dims.x + 1u) * (S.dims.y + 1u) * (S.dims.z + 1u); }
fn inPocket(c: vec3i) -> bool {
  if (any(c < vec3i(0)) || any(c >= vec3i(S.dims.xyz))) { return false; }
  return u32(matter[index(vec3u(c))].y) == POCKET;
}
fn besidePocket(n: vec3u, a: u32) -> bool {
  var other = vec3i(n);
  other[a] -= 1;
  return inPocket(vec3i(n)) || inPocket(other);
}
// A face no particle reaches carries the velocity its air had.
@compute @workgroup_size(64)
fn carry(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= faceCount()) { return; }
  let n = faceAt(id.x);
  var f = faceVel[id.x];
  let bits = u32(f.w);
  for (var a = 0u; a < 3u; a++) {
    if ((bits & (1u << a)) == 0u && besidePocket(n, a)) { f[a] = airVel[id.x][a]; }
  }
  faceVel[id.x] = f;
  airVel[id.x].w = f32(bits);
}
// The pressure found, the pocket is air again: the particles read the water's velocities only.
@compute @workgroup_size(64)
fn keep(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= faceCount()) { return; }
  let n = faceAt(id.x);
  var f = faceVel[id.x];
  let before = u32(airVel[id.x].w);
  airVel[id.x] = f;
  var bits = u32(f.w);
  for (var a = 0u; a < 3u; a++) {
    var other = vec3i(n);
    other[a] -= 1;
    if ((before & (1u << a)) == 0u && inPocket(vec3i(n)) && inPocket(other)) { f[a] = 0.0; bits &= ~(1u << a); }
  }
  faceVel[id.x] = vec4f(f.xyz, f32(bits));
}
@compute @workgroup_size(64)
fn release(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= cellCount() || u32(matter[id.x].y) != POCKET) { return; }
  phi[id.x] = matter[id.x].w;
  cellType[id.x] = 0u;
  pressure[id.x] = 0.0;
}
