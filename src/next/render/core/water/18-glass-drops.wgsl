// ---------- The drops on the inside of the panes (29 December; drawn only, simulated time) ----------
// Where the water leaves a pane it leaves a film, which breaks into beads. Before, those were a pattern: fixed, and fading
// where they stood. Each is now a drop with a volume of its own. Two that touch become one; one heavy enough for the glass
// to let go runs down, takes the beads in its way, and goes back to the water. The glass holds them less and less as its film
// drains, so all of them end up in the tank. The solver never lent this water: its particles have already fallen back, and
// what hangs here (a few millilitres) is still counted in the tank.
// One cell holds one drop: xy = where, in cells of the pane; z = volume, as the cube of its radius in mm; w = speed, m/s.
// Without a drop (z = 0): w = -1 where water stands against the glass, above 0 the wet trail of a drop gone by (x = where,
// y = its radius, mm). `aimDrops` decides alone where each drop goes, less than a cell away; `gatherDrops` then has each
// cell collect whatever comes to it. Nothing is lost between the two.
const DROP_U = 256u;
const DROP_V = 160u;
const DROP_CELLS = 4u * DROP_U * DROP_V;
const DROP_CELL = 0.0045;       // m, or larger on a pane of more than 1.15 m by 0.72 m
const DROP_HOLD_MM = 1.9;       // a bead smaller than this stays on fresh glass, for a gravity of 9.81 m/s^2
const DROP_RELEASE_SECONDS = 14.0; // e-folding time of that hold once the water has left
const DROP_RUN = 0.0104;        // m/s per mm^2 beyond the hold: a drop of 3 mm runs at 6 cm/s
const DROP_FASTEST = 0.3;       // m/s
const TRAIL_SECONDS = 1.6;
const DROP_REACH = 2.4;         // between two beads of a film still wet, in sums of their radii: they draw together
const DROP_DRAW = 0.012;        // m/s, at most
fn paneSize(pane: u32) -> vec2f {
  let size = F.tankMax.xyz - F.tankMin.xyz;
  return vec2f(select(size.x, size.z, pane < 2u), size.y);
}
fn dropCellSize(size: vec2f) -> f32 { return max(DROP_CELL, max(size.x / f32(DROP_U), size.y / f32(DROP_V))); }
fn dropGrid(size: vec2f) -> vec2i { return min(vec2i(ceil(size / dropCellSize(size))), vec2i(i32(DROP_U), i32(DROP_V))); }
fn dropSlot(half: u32, pane: u32, c: vec2i) -> u32 {
  return DROP_BASE + 4u * (half * DROP_CELLS + pane * DROP_U * DROP_V + u32(c.y) * DROP_U + u32(c.x));
}
fn dropAt(half: u32, pane: u32, c: vec2i) -> vec4f {
  let k = dropSlot(half, pane, c);
  return vec4f(wetMap[k], wetMap[k + 1u], wetMap[k + 2u], wetMap[k + 3u]);
}
fn keepDrop(half: u32, pane: u32, c: vec2i, drop: vec4f) {
  let k = dropSlot(half, pane, c);
  wetMap[k] = drop.x; wetMap[k + 1u] = drop.y; wetMap[k + 2u] = drop.z; wetMap[k + 3u] = drop.w;
}
fn dropRadiusMm(volume: f32) -> f32 { return pow(max(volume, 0.0), 1.0 / 3.0); }
// Gravity along the pane (across, up), in units of 9.81 m/s^2.
fn paneGravity(pane: u32) -> vec2f { return vec2f(select(F.gravity.x, F.gravity.z, pane < 2u), F.gravity.y) / 9.81; }
@compute @workgroup_size(8, 8)
fn aimDrops(@builtin(global_invocation_id) id: vec3u) {
  let pane = id.y / DROP_V;
  let c = vec2i(i32(id.x), i32(id.y % DROP_V));
  if (pane > 3u || id.x >= DROP_U) { return; }
  let size = paneSize(pane);
  let grid = dropGrid(size);
  if (!wetGlassOn() || any(c >= grid)) { keepDrop(1u, pane, c, vec4f(0.0)); return; }
  let cell = dropCellSize(size);
  let dt = min(F.diffuse.x, 0.1);
  let uv = min((vec2f(c) + 0.5) * cell / size, vec2f(1.0));
  let was = dropAt(0u, pane, c);
  // Water against the glass takes back whatever drop hung there.
  if (wet(glassPoint(pane, uv) + paneInward(pane) * 0.5 * F.volumeMin.w)) { keepDrop(1u, pane, c, vec4f(0.0, 0.0, 0.0, -1.0)); return; }
  if (was.z <= 0.0 && was.w < 0.0) { // it has just left: beads of all sizes, mostly small, never twice the same
    let h = glassHash(vec2f(c) + vec2f(f32(pane) * 97.0, fract(F.diffuse.y * 0.618) * 61.0));
    let radius = mix(0.65, 1.7, h.y * h.y) * cell / DROP_CELL;
    keepDrop(1u, pane, c, select(vec4f(0.0), vec4f(vec2f(c) + 0.15 + 0.7 * h.zw, radius * radius * radius, 0.0), h.x < 0.8));
    return;
  }
  if (was.z <= 0.0) { keepDrop(1u, pane, c, vec4f(was.xyz, max(was.w - dt / TRAIL_SECONDS, 0.0))); return; }
  let radius = dropRadiusMm(was.z);
  let site = glassHash(vec2f(c) + f32(pane) * 31.0);
  let texel = vec2u(clamp(uv * vec2f(f32(GLASS_U), f32(GLASS_V)), vec2f(0.0), vec2f(f32(GLASS_U - 1u), f32(GLASS_V - 1u))));
  let film = wetMap[GLASS_BASE + pane * GLASS_U * GLASS_V + texel.y * GLASS_U + texel.x];
  let release = pow(max(film, 1e-6), GLASS_DRY_SECONDS / DROP_RELEASE_SECONDS); // from the time since the water left
  let hold = DROP_HOLD_MM * (0.7 + 0.6 * site.x) * release;
  let pull = paneGravity(pane);
  let weight = length(pull);
  let runs = min(DROP_RUN * max(radius * radius * weight - hold * hold, 0.0), DROP_FASTEST);
  var speed = mix(was.w, runs, 1.0 - exp(-dt / 0.12));
  let down = pull / max(weight, 1e-6);
  let aside = vec2f(-down.y, down.x) * (site.y - 0.5) * 0.45; // the glass is never perfectly clean: it runs a little askew
  let step = (down + aside) * speed * dt / cell;
  var to = was.xy + step * min(1.0, 0.9 / max(length(step), 1e-6)); // at most a cell away
  // Drops that touch: the smaller one goes into the largest beside it. While the film between them is wet, it is drawn there.
  var largest = was.z;
  var drawn = 0.0;
  var toward = vec2f(0.0);
  var touches = false;
  let me = c.x + c.y * i32(DROP_U);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let n = c + vec2i(i, j);
      if ((i == 0 && j == 0) || any(n < vec2i(0)) || any(n >= grid)) { continue; }
      let other = dropAt(0u, pane, n);
      if (other.z < largest || (other.z == largest && n.x + n.y * i32(DROP_U) < me) || other.z <= 0.0) { continue; }
      let gap = length(other.xy - was.xy) * cell * 1000.0 / (radius + dropRadiusMm(other.z));
      if (gap <= 0.95) { largest = other.z; to = other.xy; speed = other.w; touches = true; }
      else if (!touches && gap < DROP_REACH && other.z > drawn) { drawn = other.z; toward = normalize(other.xy - was.xy); }
    }
  }
  if (!touches && speed < DROP_DRAW) { to += toward * min(DROP_DRAW * release * release * dt / cell, 0.5); }
  let edge = size / cell;
  if (to.y <= 0.0 || to.y >= edge.y) { keepDrop(1u, pane, c, vec4f(0.0)); return; } // the foot of the pane, or its rim
  to.x = clamp(to.x, 0.02, edge.x - 0.02);
  keepDrop(1u, pane, c, vec4f(to, was.z, speed));
}
@compute @workgroup_size(8, 8)
fn gatherDrops(@builtin(global_invocation_id) id: vec3u) {
  let pane = id.y / DROP_V;
  let c = vec2i(i32(id.x), i32(id.y % DROP_V));
  if (pane > 3u || id.x >= DROP_U) { return; }
  let grid = dropGrid(paneSize(pane));
  let mine = dropAt(1u, pane, c);
  if (any(c >= grid) || (mine.z <= 0.0 && mine.w < 0.0)) { keepDrop(0u, pane, c, mine); return; } // given back to the water
  var sum = vec4f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let n = c + vec2i(i, j);
      if (any(n < vec2i(0)) || any(n >= grid)) { continue; }
      let drop = dropAt(1u, pane, n);
      if (drop.z > 0.0 && all(vec2i(floor(drop.xy)) == c)) { sum += vec4f(drop.xy * drop.z, drop.z, drop.w * drop.z); }
    }
  }
  if (sum.z > 0.0) { keepDrop(0u, pane, c, vec4f(sum.xy / sum.z, sum.z, sum.w / sum.z)); return; }
  if (mine.z > 0.0) { keepDrop(0u, pane, c, vec4f(mine.x, dropRadiusMm(mine.z), 0.0, smoothstep(0.004, 0.02, mine.w))); return; }
  keepDrop(0u, pane, c, mine);
}

// What a drop does to a ray crossing the pane: xy = tilt of the water surface the ray leaves through (pane units, across and
// up; 0 off any drop), z = how strongly its rim darkens it (total internal reflection), w = coverage.
struct GlassBeads { tilt: vec2f, rim: f32, cover: f32 }
fn drawnDropAt(pane: u32, c: vec2i) -> vec4f {
  let k = dropSlot(0u, pane, c);
  return vec4f(wetMapRead[k], wetMapRead[k + 1u], wetMapRead[k + 2u], wetMapRead[k + 3u]);
}
fn glassBeads(pane: u32, uv: vec2f, size: vec2f) -> GlassBeads {
  var out = GlassBeads(vec2f(0.0), 0.0, 0.0);
  if (glassFilm(pane, uv) < 0.001) { return out; } // no water here for two minutes
  let cell = dropCellSize(size);
  let grid = dropGrid(size);
  let at = uv * size / cell;
  let c = vec2i(floor(at));
  let pull = paneGravity(pane);
  let down = select(vec2f(0.0, -1.0), normalize(pull), length(pull) > 1e-3);
  var nearest = 1.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let n = c + vec2i(i, j);
      if (any(n < vec2i(0)) || any(n >= grid)) { continue; }
      let drop = drawnDropAt(pane, n);
      if (drop.z <= 0.0) { continue; }
      let r = min(dropRadiusMm(drop.z) * 0.001 / cell, 0.95); // cells
      let rel = (at - drop.xy) / r;
      // Round while it hangs, a tear with its tail behind it when it runs.
      let behind = -dot(rel, down);
      let across = rel + behind * down;
      let run = clamp(drop.w / 0.06, 0.0, 1.0);
      let tail = max(behind, 0.0);
      let along = select(behind, behind / (1.0 + 0.9 * run), behind > 0.0);
      let d = across * (1.0 + 0.45 * run * tail) - along * down;
      let l = dot(d, d);
      if (l < nearest) { nearest = l; out = GlassBeads(d, smoothstep(0.78, 1.0, l), 1.0); }
    }
  }
  if (out.cover > 0.0 || any(c < vec2i(0)) || any(c >= grid)) { return out; }
  // The trail: a flat ribbon of water, a faint lens across its width, thinning out. A drop leaves a cell where it enters the
  // next: from there to where the cell above was left, the ribbon is one line. Under a running drop it has yet to come.
  let here = drawnDropAt(pane, c);
  let passing = here.z > 0.0;
  let fresh = select(here.w, smoothstep(0.004, 0.02, here.w), passing);
  if (fresh <= 0.0 || (passing && dot(at - here.xy, down) > 0.0)) { return out; }
  let up = select(1, -1, down.y > 0.0);
  var start = here.x;
  for (var i = -1; i <= 1; i++) {
    let n = c + vec2i(i, up);
    if (any(n < vec2i(0)) || any(n >= grid)) { continue; }
    let before = drawnDropAt(pane, n);
    if (before.z <= 0.0 && before.w > 0.0 && abs(before.x - here.x) < 0.8) { start = before.x; }
  }
  let along = select(1.0 - fract(at.y), fract(at.y), up > 0);
  let radius = select(here.y, dropRadiusMm(here.z), passing);
  let width = 0.42 * radius * 0.001 / cell * sqrt(fresh);
  let dx = (at.x - mix(here.x, start, along)) / max(width, 1e-4);
  if (abs(dx) < 1.0) { out.tilt = vec2f(dx * 0.3 * fresh, 0.0); out.cover = 0.5 * fresh * (1.0 - dx * dx); }
  return out;
}
