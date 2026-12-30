// ---------- Foam the wave leaves on the sand and on the rock (30 December; drawn only, simulated time) ----------
// The foam field (09-foam.wgsl) lives on the water: where the swash withdraws, its foam went with it at once. It now stays on
// what it lay on, and thins there with the same lace. Idea of three-waterworks by voyager-so (docs/COAST.md, MIT or
// Apache-2.0, read 30 December; no code taken). One float a place, after the films of 13 and 16 in wetMap: the thickness left,
// in the field's unit. While shallow water stands on a place it holds what floats over it; once bare, it drains.
const LAID_U = 256u; // along the slope of the beach
const LAID_V = 32u;  // across it
const LAID_BASE = ROCK_FILM_BASE + LAID_ROCK_CELLS; // in a scene with a rock, one place for each of its film
const LAID_ROCK_CELLS = select(0u, ROCK_FILM.x * ROCK_FILM.y * ROCK_FILM.z, ROCKY);
const LAID_SHALLOW = 0.03; // m of water through which foam afloat can come to rest on what is below
const LAID_WASH = 0.12;    // s: how fast a place takes the foam of the water over it
const LAID_LIFE = 1.3;     // of the time foam lasts afloat (visual choice: the sand drinks its water, but nothing breaks it)
// The thickness at p after `dt`; `up` is 1 on the flat and 0 on a wall, which holds little.
fn laidAfter(was: f32, p: vec3f, covered: bool, up: f32) -> f32 {
  let dt = F.diffuse.x;
  let dims = vec2f(textureDimensions(foamFieldIn));
  if (dims.x < 2.0) { return 0.0; }
  if (covered) {
    let uv = clamp((p.xz - F.tankMin.xz) / (F.tankMax.xz - F.tankMin.xz), vec2f(0.0), vec2f(0.9999));
    let field = textureLoad(foamFieldIn, vec2i(uv * dims), 0);
    if (field.z >= 0.0) {
      let afloat = select(0.0, max(field.x, 0.0) * smoothstep(0.05, 0.5, up), field.z - p.y < LAID_SHALLOW);
      return mix(afloat, was, exp(-dt / LAID_WASH));
    }
  }
  let left = was * exp(-dt / (foamDecaySeconds() * LAID_LIFE * mix(0.25, 1.0, up)));
  return select(0.0, left, left > 1e-3);
}
fn updateLaidSand(index: u32) {
  if (index >= LAID_U * LAID_V || !beachOn()) { return; }
  let uv = (vec2f(f32(index % LAID_U), f32(index / LAID_U)) + 0.5) / vec2f(f32(LAID_U), f32(LAID_V));
  let half = F.obstacles[1].xyz;
  let rot = F.obstacles[2];
  let up = quatRotate(rot, vec3f(0.0, 1.0, 0.0));
  let z = mix(F.tankMin.z, F.tankMax.z, uv.y);
  let p = F.obstacles[0].xyz + quatRotate(rot, vec3f((2.0 * uv.x - 1.0) * half.x, half.y, z - F.obstacles[0].z));
  let over = p + up * 0.7 * F.volumeMin.w;
  let at = LAID_BASE + index;
  wetMap[at] = laidAfter(wetMap[at], p, all(over >= F.tankMin.xyz) && all(over <= F.tankMax.xyz) && density(over) > ROCK_WETS, up.y);
}
fn laidOnSand(uv: vec2f) -> f32 {
  let size = vec2f(f32(LAID_U), f32(LAID_V));
  let xy = clamp(uv * size - 0.5, vec2f(0.0), size - 1.0);
  let x = u32(xy.x); let x1 = min(x + 1u, LAID_U - 1u);
  let a = LAID_BASE + u32(xy.y) * LAID_U;
  let b = LAID_BASE + min(u32(xy.y) + 1u, LAID_V - 1u) * LAID_U;
  return mix(mix(wetMapRead[a + x], wetMapRead[a + x1], fract(xy.x)), mix(wetMapRead[b + x], wetMapRead[b + x1], fract(xy.x)), fract(xy.y));
}
// L'île: the tops of its upright boxes, seen from above, TOP_SIDE places each way over the tank. The foam left on them, then,
// TOP_PLACES further, how damp their sand is.
const TOP_SIDE = 128u;
const TOP_PLACES = TOP_SIDE * TOP_SIDE;
const TOP_DRY_SECONDS = 7.0; // s, the sand of « Plage » (updateBeachFilm)
fn topsOn() -> bool { return (u32(F.calmLevel.w) & 8u) != 0u; }
// Height of the highest box at a place, metres, or -1 beside them all.
fn topAt(xz: vec2f) -> f32 {
  var top = -1.0;
  for (var i = 0u; i < obstacleTotal(); i++) {
    let centre = F.obstacles[3u * i].xyz;
    let half = F.obstacles[3u * i + 1u].xyz;
    if (all(abs(obstacleLocal(i, vec3f(xz.x, centre.y, xz.y)).xz) < half.xz)) { top = max(top, centre.y + half.y); }
  }
  return top;
}
fn updateLaidTop(index: u32) {
  if (index >= TOP_PLACES) { return; }
  let uv = (vec2f(f32(index % TOP_SIDE), f32(index / TOP_SIDE)) + 0.5) / f32(TOP_SIDE);
  let xz = mix(F.tankMin.xz, F.tankMax.xz, uv);
  let top = topAt(xz);
  let at = LAID_BASE + index;
  if (top < 0.0) { wetMap[at] = 0.0; wetMap[at + TOP_PLACES] = 0.0; return; }
  let p = vec3f(xz.x, top, xz.y);
  let covered = density(p + vec3f(0.0, 0.7 * F.volumeMin.w, 0.0)) > ROCK_WETS;
  wetMap[at] = laidAfter(wetMap[at], p, covered, 1.0);
  wetMap[at + TOP_PLACES] = select(wetMap[at + TOP_PLACES] * exp(-F.diffuse.x / TOP_DRY_SECONDS), 1.0, covered);
}
fn topMap(first: u32, xz: vec2f) -> f32 {
  let side = f32(TOP_SIDE);
  let g = clamp((xz - F.tankMin.xz) / (F.tankMax.xz - F.tankMin.xz) * side - 0.5, vec2f(0.0), vec2f(side - 1.0));
  let x = u32(g.x); let x1 = min(x + 1u, TOP_SIDE - 1u);
  let a = first + u32(g.y) * TOP_SIDE;
  let b = first + min(u32(g.y) + 1u, TOP_SIDE - 1u) * TOP_SIDE;
  return mix(mix(wetMapRead[a + x], wetMapRead[a + x1], fract(g.x)), mix(wetMapRead[b + x], wetMapRead[b + x1], fract(g.x)), fract(g.y));
}
// How damp a box is at p, normal n; a side is as damp as the top beside it, which its water ran off.
fn topFilm(p: vec3f, n: vec3f) -> f32 { return topMap(LAID_BASE + TOP_PLACES, p.xz - n.xz * 0.003); }
// What lies at a place seen dry: xyz = the normal there, w = thickness, 0 off the sand and the rock.
fn laidFoam(p: vec3f) -> vec4f {
  if (any(p < F.tankMin.xyz) || any(p > F.tankMax.xyz)) { return vec4f(0.0); }
  if (ROCKY) {
    let away = rockDistance(p);
    if (away > 0.004 || away < -0.0012) { return vec4f(0.0); } // not the rock, or its cut at a pane
    let n = rockSlope(p);
    return vec4f(n, laidOnRock(p) * smoothstep(0.1, 0.55, n.y));
  }
  if (topsOn()) {
    if (abs(p.y - topAt(p.xz)) > 0.002) { return vec4f(0.0); }
    return vec4f(0.0, 1.0, 0.0, topMap(LAID_BASE, p.xz));
  }
  if (!beachOn()) { return vec4f(0.0); }
  let q = obstacleLocal(0u, p);
  let half = F.obstacles[1].xyz;
  if (abs(q.y - half.y) > 0.002 || abs(q.x) > half.x) { return vec4f(0.0); }
  let uv = vec2f(0.5 + 0.5 * q.x / half.x, (p.z - F.tankMin.z) / (F.tankMax.z - F.tankMin.z));
  return vec4f(quatRotate(F.obstacles[2], vec3f(0.0, 1.0, 0.0)), laidOnSand(uv));
}
// The swash climbs the sand behind a tumbling edge that takes in air: the white fringe of a wave on a beach, and the line it
// leaves at its highest. Too thin for the solver to churn it, it is made here (visual choice). 1 on that edge, else 0.
const SWASH_FOAM = 0.9;  // thickness it tends to
const SWASH_RATE = 14.0; // 1/s
fn swashEdge(xz: vec2f, h: f32, flow: vec2f) -> f32 {
  let speed = length(flow);
  if (speed < 0.1 || flow.x < 0.0) { return 0.0; }
  let q = obstacleLocal(0u, vec3f(xz.x, h, xz.y));
  let ahead = xz + flow / speed * 0.02;
  if (q.y - F.obstacles[1].y > 0.03 || ahead.x > F.tankMax.x || surfaceAt(ahead) >= 0.0) { return 0.0; }
  return smoothstep(0.1, 0.4, speed);
}
