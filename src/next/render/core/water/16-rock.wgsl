// ---------- the rock of a scene (La crique): one solid of any shape, read from a lattice of distances ----------
// The solver and the picture read the same lattice (liquid/apic/rockField.ts), so that the water meets the stone that is
// drawn. It stands in the slot of the materials: a scene with a rock holds one liquid. Compiled only where there is one.
const ROCKY = false;
const PAINTED = false; // a smooth bar along z and a slope of sand instead of stone (Le canal d'essai)
const PAINTED_TO = 0.25; // m along the tank: the bar on this side, the sand beyond (flumeScene.ts)
const ROCK_ID = 8u; // after the fixed boxes (MAX_OBSTACLES)
// Metres to the rock at p, tank frame, negative inside.
fn rockDistance(p: vec3f) -> f32 {
  let nodes = vec3f(textureDimensions(materials));
  return textureSampleLevel(materials, clampSampler, ((p - F.rock.xyz) / F.rock.w + 0.5) / nodes, 0.0).x;
}
fn rockSlope(p: vec3f) -> vec3f {
  let h = 0.6 * F.rock.w;
  let e = vec2f(h, -h);
  let g = e.xyy * rockDistance(p + e.xyy) + e.yyx * rockDistance(p + e.yyx) + e.yxy * rockDistance(p + e.yxy) + e.xxx * rockDistance(p + e.xxx);
  return normalize(g + vec3f(0.0, 1e-9, 0.0));
}
fn rockHit(origin: vec3f, direction: vec3f) -> f32 {
  if (!ROCKY) { return 1e9; }
  let span = boxHit(origin, direction, F.tankMin.xyz, F.tankMax.xyz);
  if (span.y <= max(span.x, 0.0)) { return 1e9; }
  let first = max(span.x, 0.0);
  var t = first;
  for (var i = 0; i < 72; i++) {
    let d = rockDistance(origin + direction * t);
    if (d < 2e-4) { return max(t, 1e-5); }
    t += max(0.92 * d, 4e-4);
    if (t >= span.y) { break; }
  }
  return 1e9;
}
fn insideRock(p: vec3f, margin: f32) -> bool {
  if (!ROCKY) { return false; }
  return rockDistance(p) <= margin;
}
// The film the water leaves on the stone: a lattice over the tank, kept in wetMap, 1 where water touches the rock now, then
// drying. Only the cells the surface crosses, and their neighbours, are ever read.
const ROCK_FILM = vec3u(96u, 36u, 64u);
const ROCK_FILM_BASE = DROP_BASE + 8u * DROP_CELLS;
const ROCK_DRY_SECONDS = 14.0; // s, e-folding time (visual choice)
const ROCK_WETS = 0.1; // density: a trickle too thin for the drawn surface wets the stone all the same
fn updateRockFilm(index: u32) {
  if (!ROCKY || index >= ROCK_FILM.x * ROCK_FILM.y * ROCK_FILM.z) { return; }
  let cell = vec3u(index % ROCK_FILM.x, (index / ROCK_FILM.x) % ROCK_FILM.y, index / (ROCK_FILM.x * ROCK_FILM.y));
  let size = (F.tankMax.xyz - F.tankMin.xyz) / vec3f(ROCK_FILM - 1u);
  let p = F.tankMin.xyz + vec3f(cell) * size;
  let d = rockDistance(p);
  if (abs(d) > 2.0 * max(size.x, max(size.y, size.z))) { return; }
  let n = rockSlope(p);
  let q = clamp(p + n * (0.75 * F.volumeMin.w - d), F.tankMin.xyz + 0.3 * F.volumeMin.w, F.tankMax.xyz);
  let at = ROCK_FILM_BASE + index;
  let water = density(q);
  wetMap[at] = select(wetMap[at] * exp(-F.diffuse.x / ROCK_DRY_SECONDS), 1.0, water > ROCK_WETS);
  wetMap[LAID_BASE + index] = laidAfter(wetMap[LAID_BASE + index], q, water > F.volumeDims.w, clamp(n.y, 0.0, 1.0));
}
fn rockLattice(first: u32, p: vec3f) -> f32 {
  let g = clamp((p - F.tankMin.xyz) / (F.tankMax.xyz - F.tankMin.xyz), vec3f(0.0), vec3f(1.0)) * vec3f(ROCK_FILM - 1u);
  let b = min(vec3u(g), ROCK_FILM - 2u);
  let f = g - vec3f(b);
  var film = 0.0;
  for (var c = 0u; c < 8u; c++) {
    let o = vec3u(c & 1u, (c >> 1u) & 1u, c >> 2u);
    let share = mix(1.0 - f, f, vec3f(o));
    let n = b + o;
    film += share.x * share.y * share.z * wetMapRead[first + n.x + ROCK_FILM.x * (n.y + ROCK_FILM.y * n.z)];
  }
  return film;
}
fn rockFilm(p: vec3f) -> f32 {
  return rockLattice(ROCK_FILM_BASE, p) * smoothstep(-0.014, -0.003, rockDistance(p)); // on a cut at a pane: a damp rim, no further
}
fn laidOnRock(p: vec3f) -> f32 { return rockLattice(LAID_BASE, p); }
// How much of the sky the stone around leaves to a point: three steps along the normal (Quilez, "Normals for an SDF" and
// "Ambient occlusion", https://iquilezles.org/articles/).
fn rockOpenness(p: vec3f, n: vec3f) -> f32 {
  var shut = 0.0;
  for (var i = 1; i <= 3; i++) { let reach = 0.013 * f32(i * i); shut += (reach - max(rockDistance(p + n * reach), 0.0)) / reach; }
  return clamp(1.0 - 0.3 * shut, 0.15, 1.0);
}
fn rockShadow(p: vec3f, light: vec3f) -> f32 {
  if (!ROCKY) { return 1.0; }
  var seen = 1.0;
  var t = 0.006;
  for (var i = 0; i < 28; i++) {
    let q = p + light * t;
    if (any(q < F.tankMin.xyz) || any(q > F.tankMax.xyz)) { break; }
    let d = rockDistance(q);
    seen = min(seen, d / (0.07 * t));
    if (seen <= 0.0) { return 0.0; }
    t += clamp(d, 0.004, 0.05);
  }
  return smoothstep(0.0, 1.0, seen);
}
// The bar of the test flume: glossy orange, a white ring round its middle; its flat end behind the pane is matt, with the
// same ring.
fn shadeBar(p: vec3f, n: vec3f, direction: vec3f, cut: bool, inWater: bool) -> vec3f {
  let film = select(rockFilm(p), 1.0, inWater);
  let across = select(abs(p.z) - 0.007, abs(rockDistance(p) + 0.017) - 0.005, cut);
  let ring = 1.0 - smoothstep(-0.0004, 0.0004, across);
  let albedo = mix(vec3f(0.86, 0.2, 0.03), vec3f(0.86, 0.85, 0.82), ring) * mix(1.0, 0.85, film);
  let rough = select(mix(0.34, 0.12, film), 0.7, cut);
  let v = -direction;
  let nv = clamp(dot(n, v), 1e-3, 1.0);
  let specular = envBrdf(vec3f(select(0.04, 0.02, inWater)), rough, nv);
  var lit = albedo * ambientLight(n) + glossyRadiance(reflect(direction, n), rough * rough) * specular * select(1.0, 0.25, inWater);
  let l = lightDirection();
  if (F.sunLight.w > 0.5) {
    let seen = rockShadow(p + n * 0.002, l) * bodyShadow(p, l);
    lit += F.sunLight.rgb * 0.9 * seen * (albedo * max(dot(n, l), 0.0) + 0.04 * PI * ggxLobe(n, v, l, rough * rough));
  }
  if (inWater && emittersOn()) { lit += albedo * emittersOnSurface(p, n); } else { lit += albedo * waterLightsDiffuse(p, n, inWater); }
  if (lightOn() && inWater) { lit += albedo * laserOnSurface(p, n); }
  return lit * select(vec3f(1.0), causticTint(p), inWater);
}
// The slope at the end of the flume: the sand of « Plage » (shadeObstacle), dark where the wave has just been.
fn shadeSlope(p: vec3f, n: vec3f, inWater: bool) -> vec3f {
  let damp = select(rockFilm(p), 1.0, inWater);
  let albedo = vec3f(0.78, 0.66, 0.47) * (0.85 + 0.3 * valueNoise(p * 900.0)) * mix(1.0, 0.62, damp);
  return albedo * diffuseLight(n) * select(vec3f(1.0), causticTint(p), inWater);
}
fn shadeRock(p: vec3f, direction: vec3f, waterBefore: bool) -> vec3f {
  var n = rockSlope(p);
  // Cut by a pane: the stone is seen flat behind the glass, as the sand is.
  let cut = rockDistance(p) < -0.0012;
  // Nothing comes between the cut and its pane: it is dry, whatever the water at the same height. Read on the pane itself, that
  // answer came and went in bands, and drew shadows on the side of the flume's slope.
  let inWater = waterBefore && !cut;
  if (cut) { n = paneNormal(p); if (dot(n, direction) > 0.0) { n = -n; } }
  if (PAINTED) {
    if (p.x > PAINTED_TO) { return shadeSlope(p, n, inWater); }
    return shadeBar(p, n, direction, cut, inWater);
  }
  let flat = n;
  let coarse = fbm(p * vec3f(34.0, 60.0, 34.0));
  let fine = valueNoise(p * 420.0);
  let film = select(rockFilm(p), 1.0, inWater);
  if (!cut) {
    let bump = noiseSlope(p, 95.0) * 0.0021 + noiseSlope(p + 3.7, 260.0) * 0.0007;
    n = normalize(n - (bump - dot(bump, n) * n));
  }
  // Dark basalt, browner in its beds, a paler crust on the faces turned to the sky that the sea never reaches.
  var albedo = mix(vec3f(0.088, 0.094, 0.102), vec3f(0.185, 0.178, 0.168), smoothstep(0.35, 0.72, coarse)) * (0.78 + 0.44 * fine);
  let crust = smoothstep(0.35, 0.85, flat.y) * smoothstep(0.45, 0.62, valueNoise(p * 52.0)) * (1.0 - film);
  albedo = mix(albedo, vec3f(0.31, 0.3, 0.26), 0.4 * crust);
  albedo *= mix(1.0, 0.48, film);
  let rough = mix(0.72, 0.24, film);
  // On the cut, the beds of the stone show, and there is nothing above it to shade it.
  let open = select(rockOpenness(p, flat), 1.0, cut);
  if (cut) { albedo *= 0.75 + 0.7 * smoothstep(0.3, 0.7, valueNoise(vec3f(p.x * 7.0, (p.y + 0.3 * p.x - 0.16 * p.z) * 110.0, p.z * 7.0))); }
  let v = -direction;
  let nv = clamp(dot(n, v), 1e-3, 1.0);
  let specular = envBrdf(vec3f(select(0.04, 0.02, inWater)), rough, nv);
  var lit = albedo * ambientLight(n) * open + glossyRadiance(reflect(direction, n), rough * rough) * specular * open * select(1.0, 0.25, inWater);
  let l = lightDirection();
  if (F.sunLight.w > 0.5) {
    let seen = rockShadow(p + flat * 0.002, l) * bodyShadow(p, l);
    lit += F.sunLight.rgb * 0.9 * seen * (albedo * max(dot(n, l), 0.0) + 0.04 * PI * ggxLobe(n, v, l, rough * rough));
  }
  if (inWater && emittersOn()) { lit += albedo * emittersOnSurface(p, n); } else { lit += albedo * waterLightsDiffuse(p, n, inWater); }
  if (lightOn() && inWater) { lit += albedo * laserOnSurface(p, n); }
  return lit * select(vec3f(1.0), causticTint(p), inWater);
}
