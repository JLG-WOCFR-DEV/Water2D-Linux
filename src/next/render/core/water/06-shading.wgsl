// ---------- shading ----------
fn tiles(p: vec3f) -> vec3f {
  let cell = fract(p.xz / F.floorTiles.x);
  let border = F.floorTiles.y;
  let tile = step(border, cell.x) * step(border, cell.y) * step(cell.x, 1.0 - border) * step(cell.y, 1.0 - border);
  let grout = select(vec3f(F.floorColour.w), F.floorColour.rgb * (1.0 - F.floorTiles.z), F.floorColour.w < 0.0);
  return mix(grout, F.floorColour.rgb, tile);
}
// R2 caustics on the tank floor, by differential area (Evan Wallace, WebGL Water): a grid over the water surface, its
// vertices refracted along the sun (Snell, 1 / 1.333) and rasterised where they meet the floor, each fragment carrying
// the area its triangle had under a flat surface over the area it covers now. The surface is the rendered one (the
// density iso-level and its normal) tilted by the R1 ripples at their true slopes: millimetre ripples focus within
// centimetres, so the floor 18 cm down sees sharp filaments. r = light relative to a flat surface, g = coverage, b = the
// metres of water over the floor where the light came in, times the coverage.
@group(0) @binding(34) var causticMap: texture_2d<f32>;
struct CausticVertex { @builtin(position) clip: vec4f, @location(0) flat: vec2f, @location(1) bent: vec2f, @location(2) valid: f32, @location(3) depth: f32 }
fn floorClip(xz: vec2f) -> vec4f {
  let uv = (xz - F.tankMin.xz) / (F.tankMax.xz - F.tankMin.xz);
  return vec4f(2.0 * uv.x - 1.0, 1.0 - 2.0 * uv.y, 0.0, 1.0);
}
@vertex
fn causticVs(@builtin(vertex_index) index: u32) -> CausticVertex {
  // Two triangles per grid quad; the grid has CAUSTIC_STRIDE ripple texels per vertex.
  let columns = u32(ceil(R.grid.x / CAUSTIC_STRIDE));
  let quad = index / 6u; let corner = array<vec2u, 6>(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1))[index % 6u];
  let cell = vec2u(quad % (columns - 1u), quad / (columns - 1u)) + corner;
  let xz = clamp(F.tankMin.xz + vec2f(cell) * CAUSTIC_STRIDE * R.domain.z, F.tankMin.xz, F.tankMax.xz);
  // A vertex with no refracted ray stays in place and voids its triangles (a far vertex would smear them across the floor).
  let away = CausticVertex(floorClip(xz), xz, xz, 0.0, 0.0);
  let incoming = -lightDirection();
  if (incoming.y > -1e-3) { return away; }
  if (vessel() && !insideVessel(vec3f(xz.x, 0.0, xz.y))) { return away; }
  let level = columnHeight(xz.x, xz.y);
  if (level <= F.tankMin.y + F.volumeMin.w) { return away; }
  let p = vec3f(xz.x, level, xz.y);
  // Within a cell and a half of the glass the volume's surface bends towards the wall (thinner particle density there),
  // which would draw a bright line along every pane: the surface is taken level there.
  var wall = min(min(xz.x - F.tankMin.x, F.tankMax.x - xz.x), min(xz.y - F.tankMin.z, F.tankMax.z - xz.y));
  if (vessel()) { wall = bowlRadius() - distance(xz, bowlCentre().xz); }
  var n = normalize(mix(vec3f(0.0, 1.0, 0.0), waterNormal(p), smoothstep(0.5 * F.volumeMin.w, 1.5 * F.volumeMin.w, wall)));
  if (R.grid.w > 0.5) { n = levelNormal(p, n); let slope = rippleSlope(p, n); n = normalize(n + vec3f(-slope.x, 0.0, -slope.y)); }
  let straight = refract(incoming, vec3f(0.0, 1.0, 0.0), 1.0 / WATER_IOR);
  let depth = level - F.tankMin.y;
  let flatHit = xz + straight.xz * (depth / -straight.y);
  let bent = refract(incoming, n, 1.0 / WATER_IOR);
  let hit = xz + bent.xz * (depth / max(-bent.y, 1e-3));
  // Steep or breaking water spreads its triangles over the whole floor (and costs its whole fill); its light is left
  // out, the vertex kept where a flat surface would send it.
  if (n.y <= 0.5 || bent.y > -1e-3 || distance(hit, flatHit) > CAUSTIC_REACH_METRES) { return CausticVertex(floorClip(flatHit), flatHit, flatHit, 0.0, depth); }
  return CausticVertex(floorClip(hit), flatHit, hit, 1.0, depth);
}
const CAUSTIC_STRIDE = 2.0;
const CAUSTIC_REACH_METRES = 0.015;
@fragment
fn causticFs(v: CausticVertex) -> @location(0) vec4f {
  let before = abs(dpdx(v.flat).x * dpdy(v.flat).y - dpdx(v.flat).y * dpdy(v.flat).x);
  let after = abs(dpdx(v.bent).x * dpdy(v.bent).y - dpdx(v.bent).y * dpdy(v.bent).x);
  if (v.valid < 0.999) { discard; }
  return vec4f(min(before / max(after, 1e-14), CAUSTIC_MAX), 1.0, v.depth, 0.0);
}
const CAUSTIC_MAX = 12.0;
// Light on floor point p relative to a flat surface, mixed by the caustic strength (the panorama's light, without a
// sun). Floor not reached through the top surface (along the far wall, where the sun comes in through the glass) is
// lit as under flat water.
fn causticTap(uv: vec2f) -> f32 {
  let size = vec2f(textureDimensions(causticMap)); let o = 0.6 / size;
  let last = F.sunMap.xy - 0.5 / size; let at = uv * F.sunMap.xy; // the floor's part of the map
  let c = 0.25 * (textureSampleLevel(causticMap, clampSampler, min(at + vec2f(o.x, o.y), last), 0.0) + textureSampleLevel(causticMap, clampSampler, min(at + vec2f(-o.x, o.y), last), 0.0)
    + textureSampleLevel(causticMap, clampSampler, min(at + vec2f(o.x, -o.y), last), 0.0) + textureSampleLevel(causticMap, clampSampler, min(at - o, last), 0.0));
  return c.r + max(1.0 - c.g, 0.0);
}
fn caustic(p: vec3f) -> f32 { return mix(1.0, causticLight(p), F.floorTiles.w); }
// The sun's light alone on floor point p relative to a flat surface (full strength: the focusing is physical). Four
// bilinear taps 0.6 texel off centre (a tent about two texels wide): focused triangles smaller than a texel otherwise
// leave a speckle.
fn causticLight(p: vec3f) -> f32 {
  if (F.floorTiles.w <= 0.0) { return 1.0; }
  let uv = (p.xz - F.tankMin.xz) / (F.tankMax.xz - F.tankMin.xz);
  return causticTap(uv);
}
// Chromatic dispersion on sharp caustic filaments (prism-like R/G/B separation along the sun direction; neutral on flat water).
// The map is the floor's. Above it, the light that reaches p is the light on its way to the floor further along the ray, and
// it has not finished gathering: a lens that multiplies the light by c over the depth D multiplies it by 1 / (1 + d / D (1 / c - 1))
// at the depth d (first order). Against rays traced one by one, 0.85 to 1.00 of correlation at every depth; the floor's value
// straight under p, read until 30 December, had none from mid-depth up.
fn causticRGB(p: vec3f) -> vec3f {
  if (F.floorTiles.w <= 0.0) { return vec3f(1.0); }
  let rise = max(p.y - F.tankMin.y, 0.0);
  let down = -sunToward(true);
  let uv = (p.xz + down.xz * (rise / max(-down.y, 0.25)) - F.tankMin.xz) / (F.tankMax.xz - F.tankMin.xz);
  let above = rise > 1e-3;
  if (above && (any(uv <= vec2f(0.0)) || any(uv >= vec2f(1.0)))) { return vec3f(1.0); } // came in through a pane
  let sunXZ = lightDirection().xz;
  let sunLen = length(sunXZ);
  let dir = select(vec2f(0.707, 0.707), sunXZ / max(sunLen, 1e-4), sunLen > 1e-3);
  let disp = dir * (0.95 / (vec2f(textureDimensions(causticMap)) * F.sunMap.xy));
  let g = causticTap(uv);
  let r = causticTap(uv + disp);
  let b = causticTap(uv - disp);
  let chroma = clamp(abs(r - b) * 0.7, 0.0, 1.0);
  let onFloor = mix(vec3f(g), vec3f(r, g, b), 0.45 + 0.35 * chroma);
  if (!above) { return onFloor; }
  let way = textureSampleLevel(causticMap, clampSampler, min(uv * F.sunMap.xy, F.sunMap.xy - 0.5 / vec2f(textureDimensions(causticMap))), 0.0);
  if (way.g < 0.02) { return vec3f(1.0); }
  let gone = clamp(1.0 - rise * way.g / max(way.b, 1e-5), 0.0, 1.0);
  return 1.0 / (1.0 + gone * (1.0 / max(onFloor, vec3f(0.02)) - 1.0));
}
fn causticTint(p: vec3f) -> vec3f { return mix(vec3f(1.0), causticRGB(p), F.floorTiles.w); }
// Towards the sun, tank frame; under water, where it stands seen through a flat surface.
fn sunToward(inWater: bool) -> vec3f {
  let l = lightDirection();
  return select(l, -refract(-l, vec3f(0.0, 1.0, 0.0), 1.0 / WATER_IOR), inWater && l.y > 1e-3);
}
// Light on a fixed solid at p, normal n: `diffuse` on it, then `sun` for its highlight, coming from `toward`. As on the floor
// (floorLight), only what comes from above is gathered by the water and stopped by the objects: with a sun, the sun; without
// one, the share of the room's light its slope receives from there. `open`: what the solid itself leaves of the two.
struct SolidLight { diffuse: vec3f, sun: vec3f, toward: vec3f }
fn solidLight(p: vec3f, n: vec3f, inWater: bool, openSky: f32, openSun: f32) -> SolidLight {
  let toward = sunToward(inWater);
  let facing = max(dot(n, toward), 0.0);
  let shadow = select(1.0, bodyShadow(p + n * 0.002, toward), facing > 0.0 && openSun > 0.0);
  let sky = bodyOcclusion(p, n) * openSky;
  if (F.sunLight.w < 0.5) {
    let share = min(facing / max(toward.y, 0.25), 1.0);
    var gathered = vec3f(1.0);
    if (inWater && share > 0.0) { gathered = mix(vec3f(1.0), causticRGB(p), share * F.floorTiles.w); }
    return SolidLight(diffuseLight(n) * sky * gathered * mix(1.0, mix(0.4, 1.0, shadow), share), vec3f(0.0), toward);
  }
  var sun = F.sunLight.rgb * 0.9 * shadow * openSun;
  if (inWater && facing > 0.0) { sun *= causticRGB(p); }
  return SolidLight(ambientLight(n) * sky + sun * facing, sun, toward);
}
// Reflectance of stone, glaze or sand facing the ray: water leaves them nearly none.
fn solidF0(inWater: bool) -> f32 { return select(0.04, 0.0035, inWater); }
const MAX_WATER_LIGHTS_WGSL = 6u;
fn waterLightCount() -> u32 { if (!USES_LIGHTS) { return 0u; } return min(MAX_WATER_LIGHTS_WGSL, u32(max(F.roomMood.z, 0.0) + 0.5)); }

fn waterLightSource(i: u32, p: vec3f) -> vec3f {
  let posKind = F.waterLights[3u * i];
  let axisSize = F.waterLights[3u * i + 1u];
  if (posKind.w > 1.5 && posKind.w < 2.5) {
    let axis = normalize(axisSize.xyz + vec3f(1e-6, 0.0, 0.0));
    let halfLen = max(axisSize.w, 0.02);
    let proj = clamp(dot(p - posKind.xyz, axis), -halfLen, halfLen);
    return posKind.xyz + axis * proj;
  }
  return posKind.xyz;
}

// K2: the glowing water as one lamp (kind 3, written by glow.wgsl gatherLamp): a ball of light of radius axisSize.w that
// sends colInt.rgb (radiance x m2) in every direction. Irradiance over pi, as the other lights; dimmed by the water when
// the lit point is in it. Neither its image (waterLightHit) nor its halo: the water's own light is already there.
fn glowLampLight(i: u32, p: vec3f, n: vec3f, wrap: f32, inWater: bool) -> vec3f {
  let size = F.waterLights[3u * i + 1u].w;
  let delta = F.waterLights[3u * i].xyz - p;
  let d2 = dot(delta, delta);
  let facing = max(dot(n, delta) * inverseSqrt(max(d2, 1e-6)), 0.0) * (1.0 - wrap) + wrap;
  let water = select(vec3f(1.0), exp(-F.absorb.rgb * sqrt(d2)), inWater);
  return F.waterLights[3u * i + 2u].rgb * water * facing / (PI * (d2 + size * size + 1e-5));
}

// Lightweight underwater LED/neon diffuse illumination using only uniform F (safe in sprite/cloud/foam passes).
fn waterLightsSimple(p: vec3f, n: vec3f) -> vec3f {
  let count = waterLightCount();
  if (count == 0u) { return vec3f(0.0); }
  var acc = vec3f(0.0);
  for (var i = 0u; i < count; i++) {
    let posKind = F.waterLights[3u * i];
    let colInt = F.waterLights[3u * i + 2u];
    if (colInt.w <= 0.001) { continue; }
    if (posKind.w > 2.5) { acc += glowLampLight(i, p, n, 0.35, true); continue; }
    let src = waterLightSource(i, p);
    let delta = src - p;
    let d2 = dot(delta, delta);
    let dir = delta * inverseSqrt(max(d2, 1e-6));
    let ndl = max(dot(n, dir), 0.0) * 0.65 + 0.35;
    let range = select(0.24, 0.30, posKind.w > 1.5);
    let att = colInt.w * select(1.15, 1.35, posKind.w > 1.5) / (1.0 + d2 / (range * range));
    acc += colInt.rgb * att * ndl;
  }
  return acc;
}

// Direct diffuse light from submersible LEDs (kind 1) and horizontal neon tubes (kind 2) in tank metres.
fn waterLightsDiffuse(p: vec3f, n: vec3f, inWater: bool) -> vec3f {
  let count = waterLightCount();
  if (count == 0u) { return vec3f(0.0); }
  var acc = vec3f(0.0);
  let shimmer = select(1.0, 0.85 + 0.28 * clamp(causticLight(p), 0.35, 2.2), inWater && F.floorTiles.w > 0.0);
  for (var i = 0u; i < count; i++) {
    let posKind = F.waterLights[3u * i];
    let colInt = F.waterLights[3u * i + 2u];
    if (colInt.w <= 0.001) { continue; }
    if (posKind.w > 2.5) { if (!(inWater && lightOn())) { acc += glowLampLight(i, p, n, 0.0, inWater); } continue; }
    let src = waterLightSource(i, p);
    let delta = src - p;
    let d2 = dot(delta, delta);
    let dist = sqrt(max(d2, 1e-6));
    let dir = delta / dist;
    let ndl = max(dot(n, dir), 0.0) * 0.78 + 0.22;
    let range = select(0.24, 0.30, posKind.w > 1.5);
    let att = colInt.w * select(1.15, 1.35, posKind.w > 1.5) / (1.0 + d2 / (range * range));
    let occ = 0.25 + 0.75 * bodyShadow(p + n * 2e-3, dir);
    acc += colInt.rgb * att * ndl * occ * shimmer;
  }
  return acc;
}

fn waterLightsSpec(p: vec3f, n: vec3f, v: vec3f, alpha: f32) -> vec3f {
  let count = waterLightCount();
  if (count == 0u) { return vec3f(0.0); }
  var acc = vec3f(0.0);
  for (var i = 0u; i < count; i++) {
    let posKind = F.waterLights[3u * i];
    let colInt = F.waterLights[3u * i + 2u];
    if (colInt.w <= 0.001 || posKind.w > 2.5) { continue; } // K2: the glow is too wide a source for a highlight
    let src = waterLightSource(i, p);
    let delta = src - p;
    let d2 = dot(delta, delta);
    let dist = sqrt(max(d2, 1e-6));
    let dir = delta / dist;
    let range = select(0.24, 0.30, posKind.w > 1.5);
    let att = colInt.w / (1.0 + d2 / (range * range));
    acc += colInt.rgb * att * ggxLobe(n, v, dir, alpha) * 2.2;
  }
  return acc;
}

// A neon's radius (m), carried with its kind.
fn neonRadius(kind: f32) -> f32 { return kind - 2.0; }
// Capsule hit for submerged neon tube; returns (t, axisParam in [0,1]), t < 0 on miss.
fn waterCapsuleHit(ro: vec3f, rd: vec3f, pa: vec3f, pb: vec3f, ra: f32) -> vec2f {
  let ba = pb - pa;
  let oa = ro - pa;
  let baba = dot(ba, ba);
  let bard = dot(ba, rd);
  let baoa = dot(ba, oa);
  let rdoa = dot(rd, oa);
  let oaoa = dot(oa, oa);
  let a = baba - bard * bard;
  let b = baba * rdoa - baoa * bard;
  let c = baba * oaoa - baoa * baoa - ra * ra * baba;
  let h = b * b - a * c;
  if (h >= 0.0) {
    let t = (-b - sqrt(h)) / max(a, 1e-7);
    let y = baoa + t * bard;
    if (y > 0.0 && y < baba) { return vec2f(t, y / max(baba, 1e-7)); }
    let oc = select(ro - pb, oa, y <= 0.0);
    let b2 = dot(rd, oc);
    let c2 = dot(oc, oc) - ra * ra;
    let h2 = b2 * b2 - c2;
    if (h2 > 0.0) { return vec2f(-b2 - sqrt(h2), select(1.0, 0.0, y <= 0.0)); }
  }
  return vec2f(-1.0, 0.0);
}

struct WaterLightHit { distance: f32, index: i32, param: f32 }
fn waterLightHit(ro: vec3f, rd: vec3f) -> WaterLightHit {
  let count = waterLightCount();
  var best = WaterLightHit(1e9, -1, 0.0);
  for (var i = 0u; i < count; i++) {
    let posKind = F.waterLights[3u * i];
    let axisSize = F.waterLights[3u * i + 1u];
    let colInt = F.waterLights[3u * i + 2u];
    if (colInt.w <= 0.001 || posKind.w > 2.5) { continue; }
    if (posKind.w > 1.5) {
      let axis = normalize(axisSize.xyz + vec3f(1e-6, 0.0, 0.0));
      let halfLen = max(axisSize.w, 0.02);
      let hit = waterCapsuleHit(ro, rd, posKind.xyz - axis * halfLen, posKind.xyz + axis * halfLen, neonRadius(posKind.w));
      if (hit.x > 1e-4 && hit.x < best.distance) { best = WaterLightHit(hit.x, i32(i), hit.y); }
    } else {
      let r = clamp(axisSize.w, 0.010, 0.024);
      let oc = ro - posKind.xyz;
      let b = dot(oc, rd);
      let c = dot(oc, oc) - r * r;
      let d = b * b - c;
      if (d > 0.0) {
        let t = -b - sqrt(d);
        if (t > 1e-4 && t < best.distance) { best = WaterLightHit(t, i32(i), 0.5); }
      }
    }
  }
  return best;
}

fn shadeWaterLight(hit: WaterLightHit, p: vec3f, rd: vec3f) -> vec3f {
  if (!USES_LIGHTS) { return vec3f(0.0); }
  let i = u32(hit.index);
  let posKind = F.waterLights[3u * i];
  let axisSize = F.waterLights[3u * i + 1u];
  let colInt = F.waterLights[3u * i + 2u];
  if (posKind.w > 1.5) {
    let cap = min(0.08, 0.93 * neonRadius(posKind.w) / max(axisSize.w, 0.02));
    let isCap = hit.param < cap || hit.param > 1.0 - cap;
    if (isCap) { return vec3f(0.06, 0.075, 0.095); }
    let axis = normalize(axisSize.xyz + vec3f(1e-6, 0.0, 0.0));
    let halfLen = max(axisSize.w, 0.02);
    let q = posKind.xyz + axis * ((hit.param * 2.0 - 1.0) * halfLen);
    let n = normalize(p - q);
    let fres = pow(1.0 - max(dot(n, -rd), 0.0), 1.5);
    return mix(vec3f(1.0), colInt.rgb, 0.28 + 0.62 * fres) * (0.9 + colInt.w * 2.1);
  }
  let n = normalize(p - posKind.xyz);
  let rim = 1.0 - max(dot(n, -rd), 0.0);
  let bezel = smoothstep(0.68, 0.90, rim);
  let lens = mix(vec3f(1.0), colInt.rgb, 0.25 + 0.68 * rim) * (0.8 + colInt.w * 2.2);
  return mix(lens, vec3f(0.06, 0.08, 0.11), bezel);
}

// Analytic underwater volumetric glow around submerged neons and LEDs along a water ray segment.
fn waterLightVolumeGlow(ro: vec3f, rd: vec3f, travelled: f32) -> vec3f {
  let count = waterLightCount();
  if (count == 0u || travelled <= 1e-4) { return vec3f(0.0); }
  var glow = vec3f(0.0);
  for (var i = 0u; i < count; i++) {
    let posKind = F.waterLights[3u * i];
    let axisSize = F.waterLights[3u * i + 1u];
    let colInt = F.waterLights[3u * i + 2u];
    if (colInt.w <= 0.001 || posKind.w > 2.5) { continue; }
    var d = 1e6;
    if (posKind.w > 1.5) {
      let axis = normalize(axisSize.xyz + vec3f(1e-6, 0.0, 0.0));
      let halfLen = max(axisSize.w, 0.02);
      let pa = posKind.xyz - axis * halfLen;
      let ba = axis * (2.0 * halfLen);
      let ao = ro - pa;
      let bb = dot(ba, ba);
      let rb = dot(rd, ba);
      let det = max(bb - rb * rb, 1e-6);
      let t = clamp((rb * dot(ba, ao) - bb * dot(rd, ao)) / det, 0.0, travelled);
      let s = clamp(dot(ba, (ro + rd * t) - pa) / max(bb, 1e-6), 0.0, 1.0);
      d = length((ro + rd * t) - (pa + ba * s));
    } else {
      let t = clamp(dot(posKind.xyz - ro, rd), 0.0, travelled);
      d = length((ro + rd * t) - posKind.xyz);
    }
    let rad = select(0.055, 0.070, posKind.w > 1.5);
    let halo = exp(-d / (rad * 0.35)) * 0.42 + exp(-d / rad) * 0.24 + exp(-d / (rad * 2.5)) * 0.08;
    glow += colInt.rgb * halo * min(colInt.w, 3.0) * clamp(travelled / 0.10, 0.15, 1.0);
  }
  return glow;
}

// Soft caustic lens highlight cast by transparent bodies (glass marble, glass prism, ice cube) onto the floor.
fn bodyCausticFocus(p: vec3f, toLight: vec3f) -> vec3f {
  if (toLight.y <= 0.05) { return vec3f(0.0); }
  var add = vec3f(0.0);
  let h = normalize(vec3f(toLight.x, 0.0, toLight.z) + vec3f(1e-5, 0.0, 0.0));
  for (var i = 0u; i < bodyCount(); i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5) { continue; }
    let look = bodyLookOf(i);
    if (look.transmission <= 0.5) { continue; }
    let c = bodyCentre(b);
    let r = bodyRadius(b);
    let t = (c.y - p.y) / toLight.y;
    if (t <= 0.0) { continue; }
    let offset = (p + toLight * t) - c;
    let focusR = 0.65 * r;
    let gain = select(0.22, 0.5, look.ior > 1.45);
    if (bodyVisual(b) == 5u && look.ior > 1.45) {
      let shift = h * (0.18 * r);
      let dr = length(offset - shift) / focusR;
      let dg = length(offset) / focusR;
      let db = length(offset + shift) / focusR;
      add += gain * vec3f(pow(max(1.0 - dr, 0.0), 2.0), pow(max(1.0 - dg, 0.0), 2.0), pow(max(1.0 - db, 0.0), 2.0));
    } else {
      let dist = length(offset) / focusR;
      if (dist < 1.0) { add += vec3f(gain * pow(1.0 - dist, 2.0)); }
    }
  }
  return add;
}

// R3: light on the tank floor. With a sun, the panorama's irradiance is the ambient term (occluded at the foot of the
// objects) and the sun the direct one, which alone the water focuses into caustics and the objects shadow. Without one
// (the panorama alone), its light is modulated as a whole.
fn floorLight(p: vec3f, inWater: bool) -> vec3f {
  let up = vec3f(0.0, 1.0, 0.0);
  let occlusion = bodyOcclusion(p, up);
  let toSun = lightDirection();
  var subLights = vec3f(0.0);
  if (inWater && emittersOn()) { subLights = emittersOnSurface(p, up); } else { subLights = waterLightsDiffuse(p, up, inWater); }
  if (lightOn() && inWater) { subLights += innerIrradiance(p, up) + laserOnSurface(p, up); if (spotOn()) { subLights += spotFloor(p); } }
  let lens = bodyCausticFocus(p, toSun);
  if (F.sunLight.w < 0.5) { return diffuseLight(up) * (occlusion * select(vec3f(1.0), causticTint(p), inWater) * mix(0.4, 1.0, bodyShadow(p, toSun)) + lens * 0.65) + subLights; }
  let incoming = -toSun;
  // Under water the sun arrives refracted by the flat surface (the caustic map holds the departures from it).
  let arriving = select(incoming, refract(incoming, up, 1.0 / WATER_IOR), inWater && incoming.y < -1e-3);
  let direct = F.sunLight.rgb * 0.9 * max(-arriving.y, 0.0) * (bodyShadow(p, toSun) * select(vec3f(1.0), causticRGB(p), inWater) + lens);
  return ambientLight(up) * occlusion + direct + subLights;
}
// Ambient occlusion of the objects, as spheres (closed-form cosine-weighted solid angle, as in WebGL Water's sphere).
fn bodyOcclusion(p: vec3f, n: vec3f) -> f32 { return bodyOcclusionExcept(p, n, 0xffffffffu); }
fn bodyOcclusionExcept(p: vec3f, n: vec3f, skip: u32) -> f32 {
  var occlusion = 0.0;
  for (var i = 0u; i < bodyCount(); i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5 || i == skip) { continue; }
    let toCentre = bodyCentre(b) - p; let d2 = max(dot(toCentre, toCentre), 1e-8); let r = bodyRadius(b);
    occlusion += r * r / d2 * max(dot(n, toCentre) * inverseSqrt(d2), 0.0);
  }
  return clamp(1.0 - occlusion, 0.2, 1.0);
}
// M3: the tank's edges are glass seen along a pane, through centimetres of it: what lies behind (the room from inside,
// the tank's interior from outside), tinted green by the iron of soda-lime glass, and the reflection of the room.
// Absorption per metre of float glass: a visual choice of its colour, not a measurement.
const GLASS_EDGE_ABSORB = vec3f(9.0, 2.2, 6.0);
fn shadeEdge(behind: vec3f, normal: vec3f, direction: vec3f) -> vec3f {
  let fresnel = dielectricFresnel(dot(-direction, normal), 1.0, F.glass.x);
  return mix(behind * exp(-GLASS_EDGE_ABSORB * 0.06), environmentRadiance(reflect(direction, normal)), max(fresnel, 0.08));
}
// M2 split-sum environment term without its table: Karis's fit, "Physically Based Shading on Mobile" (2014).
fn envBrdf(f0: vec3f, roughness: f32, nv: f32) -> vec3f {
  let r = roughness * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
  let a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  let ab = vec2f(-1.04, 1.04) * a004 + r.zw;
  return f0 * ab.x + ab.y;
}
// GGX lobe with the height-correlated Smith visibility, times n.l, without its Fresnel factor.
fn ggxLobe(n: vec3f, v: vec3f, l: vec3f, alpha: f32) -> f32 {
  let nl = dot(n, l);
  if (nl <= 0.0) { return 0.0; }
  let nv = max(dot(n, v), 1e-4);
  let a2 = alpha * alpha;
  let nh = max(dot(n, normalize(l + v)), 0.0);
  let d = a2 / (PI * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
  return d * 0.5 / (nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2)) * nl;
}
// Ambient light on a tank-frame normal: the panorama's irradiance (no sun), dimmed realistically at night.
fn ambientLight(tankNormal: vec3f) -> vec3f {
  let roomFill = vec3f(0.08, 0.06, 0.042) * roomLampAmount() * (0.45 + 0.55 * max(dot(toWorldDir(tankNormal), normalize(vec3f(0.75, 0.45, -0.48))), 0.0));
  if (F.eye.w < 0.5) { return vec3f(0.6) * envNightScale() + roomFill; }
  let nightTint = mix(vec3f(1.0), vec3f(0.62, 0.76, 1.15), nightAmount());
  return shIrradiance(toWorldDir(tankNormal)) * F.glass.w * envNightScale() * nightTint + roomFill;
}
// World normal of body `index` at point (a world point on its surface), with its pattern's bump.
fn bodyNormal(index: u32, visual: u32, q: vec3f, bump: vec3f) -> vec3f {
  let orientation = poses[index].orientation;
  let local = shapeNormal(visual, q);
  let n = quatRotate(select(orientation, vec4f(0.0, 0.0, 0.0, 1.0), dot(orientation, orientation) < 0.5), normalize(local - (bump - dot(bump, local) * local)));
  let squash = poses[index].squash.xyz; let flat = length(squash);
  if (flat <= 1e-4) { return n; }
  let way = squash / flat; let along = way * dot(n, way);
  return normalize(along / (1.0 - flat) + (n - along) / (1.0 + 0.5 * flat));
}
// M2: an object lit as metal or dielectric by its material's look (GGX, Smith, Schlick): the panorama's reflection blurred
// by the roughness, the sun's highlight and its shadow from the other objects, the panorama's irradiance occluded by
// them and by the floor. Under water the reflectance is that of the material against water (a plastic nearly loses its
// sheen there). Porous materials darken where wet; out of the water a wet film makes them glossy.
fn shadeBody(index: u32, point: vec3f, direction: vec3f, inWater: bool) -> vec3f {
  if (!USES_BODIES) { return vec3f(0.0); }
  let b = bodies[index];
  let look = bodyLookOf(index);
  let visual = bodyVisual(b);
  let q = bodyLocal(index, point);
  let surface = shapeSurface(b, look, visual, q);
  let n = bodyNormal(index, visual, q, surface.bump);
  let v = -direction;
  let nv = clamp(dot(n, v), 1e-4, 1.0);
  // Lot 3: the object's wet map keeps a film where the water has left it, drying over a few seconds. The film makes any
  // object glossy out of the water (rubber, plastic, metal too); only a porous one soaks it up and darkens.
  let film = select(wetnessAt(index, q), 1.0, inWater || wet(point + n * 0.5 * F.volumeMin.w));
  let soaked = look.porosity * film;
  let albedo = surface.albedo * (1.0 - 0.45 * soaked);
  let roughness = mix(surface.roughness, min(surface.roughness, 0.12), select(film, 0.0, inWater));
  let alpha = max(roughness * roughness, 0.002);
  let outsideIor = select(1.0, WATER_IOR, inWater);
  let ratio = (look.ior - outsideIor) / (look.ior + outsideIor);
  let f0 = mix(vec3f(ratio * ratio), albedo, surface.metallic);
  let specular = envBrdf(f0, roughness, nv);
  // Light: under water the sun arrives refracted by a flat surface.
  let l = lightDirection();
  let arriving = select(-l, refract(-l, vec3f(0.0, 1.0, 0.0), 1.0 / WATER_IOR), inWater && l.y > 1e-3);
  let toSun = -arriving;
  let occlusion = bodyOcclusionExcept(point, n, index) * (1.0 - 0.6 * max(-n.y, 0.0) * exp(-3.0 * (point.y - F.tankMin.y) / bodyRadius(b)));
  var bodyCaustic = vec3f(1.0);
  if (inWater && F.floorTiles.w > 0.0) { bodyCaustic = causticRGB(point); }
  let ambCaustic = select(vec3f(1.0), mix(vec3f(1.0), bodyCaustic, 0.30 * F.floorTiles.w * max(n.y, 0.0)), inWater && F.sunLight.w < 0.5);
  var colour = albedo * (1.0 - surface.metallic) * (1.0 - specular) * ambientLight(n) * ambCaustic * occlusion
    + glossyRadiance(reflect(direction, n), alpha) * specular * occlusion;
  if (F.sunLight.w > 0.5 || F.eye.w < 0.5) {
    let sunCaustic = select(vec3f(1.0), mix(vec3f(1.0), bodyCaustic, smoothstep(0.0, 0.35, max(dot(n, toSun), 0.0))), inWater);
    let sun = select(vec3f(0.5), F.sunLight.rgb, F.eye.w > 0.5) * 0.9 * bodyShadowExcept(point + n * 1e-3, toSun, index) * sunCaustic;
    let h = normalize(toSun + v);
    let fresnel = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(v, h), 0.0, 1.0), 5.0);
    colour += sun * (albedo * (1.0 - surface.metallic) * (1.0 - fresnel) * max(dot(n, toSun), 0.0) + PI * fresnel * ggxLobe(n, v, toSun, alpha));
  }
  if (waterLightCount() > 0u) {
    var wlDiff = vec3f(0.0);
    if (inWater && emittersOn()) { wlDiff = emittersOnSurface(point, n); } else { wlDiff = waterLightsDiffuse(point, n, inWater); }
    let wlSpec = waterLightsSpec(point, n, v, alpha);
    colour += albedo * (1.0 - surface.metallic) * (1.0 - specular) * wlDiff + specular * wlSpec;
  }
  if (lightOn() && inWater) { colour += albedo * (1.0 - surface.metallic) * (1.0 - specular) * (innerIrradiance(point + n * 0.5 * lightCell().x, n) * occlusion + laserOnSurface(point, n)); }
  if (lightOn() && spotOn()) {
    var lamp = vec3f(0.0);
    if (inWater) { lamp = spotOnBody(point, n); } else { lamp = spotInAir(point, n); }
    colour += albedo * (1.0 - surface.metallic) * (1.0 - specular) * lamp;
  }
  // Analytic 1-bounce indirect light from the lit tank floor (including caustics & submerged LEDs) onto the underside.
  let downFacing = max(-n.y, 0.0);
  if (downFacing > 0.01 && !bowl()) {
    let floorPt = vec3f(point.x, F.tankMin.y, point.z);
    let floorH = max(point.y - F.tankMin.y, 0.0);
    let prox = exp(-floorH / max(0.11, 2.2 * bodyRadius(b)));
    let upN = vec3f(0.0, 1.0, 0.0);
    var floorIrr = ambientLight(upN) * 0.75;
    if (!(inWater && emittersOn())) { floorIrr += waterLightsSimple(floorPt, upN); } // the volume brings it back from the floor
    if (F.sunLight.w > 0.5) {
      floorIrr += F.sunLight.rgb * 0.75 * max(lightDirection().y, 0.0) * select(vec3f(1.0), causticRGB(floorPt), inWater);
    } else if (inWater) {
      floorIrr *= causticTint(floorPt);
    }
    colour += albedo * (1.0 - surface.metallic) * (1.0 - specular) * tiles(floorPt) * floorIrr * downFacing * prox * 0.45;
  }
  // G7 selection: a rim of the interface accent on the object itself, so it follows its shape, rotation and refraction.
  if (f32(index) == F.selection.x) {
    let accent = pow(F.selection.yzw, vec3f(2.2));
    colour += accent / max(max(accent.r, accent.g), max(accent.b, 1e-3)) * 1.6 * pow(1.0 - nv, 4.0);
  }
  return colour;
}
// M3: a ray through a transparent body (glass/ice ball, ice cube, glass prism). Analytic chord for spheres;
// SDF march with internal bounces and subtle prism spectral glint for baked shapes.
struct BodyRay { origin: vec3f, direction: vec3f, reflected: vec3f, transmittance: vec3f, inWater: bool, mirror: vec4f }
// mirror: under water, the way of the light the face sends back and its share. The water lies there, not the room: drawn
// with the panorama, a face seen at a grazing angle was a flat brown patch.
// What a ray meets as it leaves the body at `at`. An ice cube floats: seen from the air, half of it stands in the water. Taken
// for the one it came in by, the medium turned the light back inside at places that moved with every ripple, and the cube
// flickered in brown patches (31 December). Read a cell and a quarter off the face: closer, the water lies too thin to tell.
fn wetBeside(at: vec3f, inward: vec3f) -> bool { return wet(at - inward * 1.25 * F.volumeMin.w); }
fn throughBody(index: u32, p: vec3f, direction: vec3f, inWater: bool) -> BodyRay {
  if (!USES_BODIES) { return BodyRay(); }
  let b = bodies[index];
  let look = bodyLookOf(index);
  let visual = bodyVisual(b);
  let c = bodyCentre(b); let r = bodyRadius(b);
  let q = bodyLocal(index, p);
  let surface = shapeSurface(b, look, visual, q);
  var n = bodyNormal(index, visual, q, surface.bump);
  // On the outline the normal, measured over a small distance, can look away from the eye: taken back to edge-on.
  n = normalize(n - direction * max(dot(direction, n) + 0.01, 0.0));
  let outsideIor = select(1.0, WATER_IOR, inWater);
  let alpha = max(surface.roughness * surface.roughness, 0.002);
  // Water to ice at a grazing angle: the two bend light so nearly alike that the ray goes straight on. Mirrored there, it
  // met the rough face again and again until it had no events left.
  let entering = refract(direction, n, outsideIor / look.ior);
  let straight = dot(entering, entering) < 1e-8;
  let entry = select(interfaceFresnel(dot(-direction, n), outsideIor, look.ior), 0.0, straight);
  let back = reflect(direction, n);
  let mirror = vec4f(back, select(0.0, entry, inWater));
  var reflected = vec3f(0.0);
  if (!inWater) { reflected = glossyRadiance(back, alpha) * entry; }
  if (F.sunLight.w > 0.5) {
    let toSun = lightDirection();
    reflected += F.sunLight.rgb * 0.9 * PI * entry * ggxLobe(n, -direction, toSun, alpha) * bodyShadowExcept(p, toSun, index);
  }
  let absorption = -log(clamp(surface.albedo, vec3f(0.02), vec3f(1.0))) / 0.03;
  var d = direction;
  if (!straight) { d = normalize(entering); }
  var at = p;
  var transmittance = vec3f(1.0 - entry);
  // Turned back inside more often than we follow, the light still leaves, straight on: given up there, it was replaced by
  // the panorama, a patch of the room's brown under the water.
  if (visual == 0u) {
    for (var bounce = 0; bounce < 2; bounce++) {
      let chord = max(sphereSpan(at, d, c, r).y, 0.0);
      transmittance *= exp(-absorption * chord);
      at = at + d * chord;
      let inward = normalize(c - at);
      let intoWater = wetBeside(at, inward);
      let beyondIor = n1Of(intoWater);
      let leaving = refract(d, inward, look.ior / beyondIor);
      let turned = dot(leaving, leaving) <= 1e-8;
      if (turned && bounce == 0) { d = reflect(d, inward); continue; }
      if (!turned) { transmittance *= 1.0 - interfaceFresnel(dot(d, -inward), look.ior, beyondIor); d = normalize(leaving); }
      return BodyRay(at + d * 1e-4 * r, d, reflected, transmittance, intoWater, mirror);
    }
  }
  // Baked shapes (ice cube, glass prism), all convex: the way out is looked for from beyond, back towards the ray's start.
  // From the inside, a ray that runs along a face never got to it in the steps it had.
  let squashScale = max(1.0 - length(poses[index].squash.xyz), 0.25);
  const TURNS = 4;
  for (var bounce = 0; bounce < TURNS; bounce++) {
    var t = max(sphereSpan(at, d, c, SHAPE_BOUND * r).y, 0.0);
    for (var step = 0; step < 32 && t > 0.0; step++) {
      let sd = shapeDistance(visual, bodyLocal(index, at + d * t)) * r * squashScale;
      if (sd < 0.0015 * r) { break; }
      t -= max(sd, 0.004 * r);
    }
    t = max(t, 0.0);
    transmittance *= exp(-absorption * t);
    at = at + d * t;
    let inward = -bodyNormal(index, visual, bodyLocal(index, at), vec3f(0.0));
    let intoWater = wetBeside(at, inward);
    let beyondIor = n1Of(intoWater);
    let leaving = refract(d, inward, look.ior / beyondIor);
    let turned = dot(leaving, leaving) <= 1e-8;
    if (turned && bounce < TURNS - 1) { d = reflect(d, inward); at = at + d * 0.008 * r; continue; }
    var outDir = d;
    if (!turned) { outDir = normalize(leaving); }
    // A ray that only skims an edge has crossed nothing: it loses nothing.
    if (!turned && t > 0.01 * r) { transmittance *= 1.0 - interfaceFresnel(dot(d, -inward), look.ior, beyondIor); }
    if (visual == 5u && look.ior > 1.45) {
      let bend = 1.0 - clamp(dot(direction, outDir), -1.0, 1.0);
      if (bend > 0.04) {
        let hue = clamp(outDir.y * 1.4 + outDir.x * 0.6 + 0.5, 0.0, 1.0);
        let spectral = vec3f(
          smoothstep(0.0, 0.38, 1.0 - abs(hue - 0.16) * 2.4),
          smoothstep(0.0, 0.38, 1.0 - abs(hue - 0.5) * 2.4),
          smoothstep(0.0, 0.38, 1.0 - abs(hue - 0.84) * 2.4),
        );
        reflected += transmittance * spectral * (0.22 * bend);
      }
    }
    // Clear of the face it left: along a grazing way out alone, the ray met the same body again until it had no events left.
    return BodyRay(at - inward * 0.004 * r + outDir * 0.004 * r, outDir, reflected, transmittance, intoWater, mirror);
  }
  return BodyRay(at, d, reflected, vec3f(0.0), inWater, mirror);
}
fn lightDirection() -> vec3f { return toTankDir(normalize(F.sun.xyz)); } // tank frame
// Closed-form cosine-weighted solid angle of the tank, a box standing on the table, seen from a point of the table: soft
// contact shadow. Lambert's sum over the edges of the faces in sight (one or two sides): an upright edge gives nothing,
// and the other two give their side's share under the top less its share over it. Shaken a few millimetres off the table,
// the tank keeps the shadow of one that touches it: only the line at its foot differs.
fn sideShare(near: f32, height: f32, from0: f32, to1: f32) -> f32 {
  let square = near * near + height * height; let away = sqrt(square);
  return near / away * atan2((to1 - from0) * away, square + from0 * to1);
}
fn boxPlaneOcclusion(receiver: vec3f, lo: vec3f, hi: vec3f) -> f32 {
  let a = lo - receiver; let b = hi - receiver;
  let near = max(max(a.xz, -b.xz), vec2f(0.0)); // to the side in sight along x, along z; 0: none
  if (all(near <= vec2f(0.0))) { return 1.0; } // under the tank
  var sum = 0.0;
  if (near.x > 0.0) { sum += sideShare(near.x, a.y, a.z, b.z) - sideShare(near.x, b.y, a.z, b.z); }
  if (near.y > 0.0) { sum += sideShare(near.y, a.y, a.x, b.x) - sideShare(near.y, b.y, a.x, b.x); }
  return clamp(sum / (2.0 * PI), 0.0, 1.0);
}
const TABLE_TILE = 1.5; // m, the scanned wood's physical size (environment/assets/SOURCE.json)
struct TableSample { albedo: vec3f, normal: vec3f, roughness: f32 }
// Scanned oak at world point p of the top, filtered over the pixel's footprint there: a cone of one pixel's angle at the
// distance travelled, stretched by 1/cos along the ray's ground direction (anisotropic filtering does the rest).
// The grain runs along the table's long side (x): u = z, v = -x keeps the tangent frame right-handed about +y.
fn sampleTable(p: vec3f, distance: f32, direction: vec3f) -> TableSample {
  if (F.table.z < 0.5) { return TableSample(vec3f(0.45, 0.32, 0.2), vec3f(0.0, 1.0, 0.0), 0.5); }
  let uv = vec2f(p.z, -p.x) / TABLE_TILE;
  let width = distance * 2.0 * F.viewport.w / F.proj[1][1];
  let ground = direction.xz / max(length(direction.xz), 1e-6);
  let major = ground * width / max(abs(direction.y), 0.03);
  let minor = vec2f(-ground.y, ground.x) * width;
  let ddx = vec2f(major.y, -major.x) / TABLE_TILE;
  let ddy = vec2f(minor.y, -minor.x) / TABLE_TILE;
  let surface = textureSampleGrad(tableSurface, tableSampler, uv, ddx, ddy);
  let xy = surface.xy * 2.0 - 1.0;
  let normal = normalize(vec3f(xy.y, sqrt(max(1.0 - dot(xy, xy), 0.0)), xy.x));
  return TableSample(textureSampleGrad(tableAlbedo, tableSampler, uv, ddx, ddy).rgb, normal, surface.z);
}
// GGX with the height-correlated Smith visibility (Heitz 2014, "Understanding the Masking-Shadowing Function in
// Microfacet-Based BRDFs", JCGT 3(2)), times n.l: the sun's highlight on the varnish per unit of its irradiance.
fn ggxSpecular(n: vec3f, v: vec3f, l: vec3f, alpha: f32) -> f32 {
  let nl = dot(n, l);
  if (nl <= 0.0) { return 0.0; }
  let nv = max(dot(n, v), 1e-4);
  let h = normalize(l + v);
  let a2 = alpha * alpha;
  let nh = max(dot(n, h), 0.0);
  let d = a2 / (PI * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
  let visibility = 0.5 / (nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2));
  return d * visibility * dielectricFresnel(max(dot(v, h), 0.0), 1.0, 1.5) * nl;
}
const DESK_SOAK = 0.7; // 0: varnish that lets no water in, 1: open grain (visual choice: 1 read as a stain, not as water)
const DESK_DAMP = 0.55; // the same, where the water has drawn back (visual choice)
// The table top at world point `seen`. Under the water spilled on it (G1a, 14-desk-water) the wood is seen displaced, bent
// by the surface, and darker, part of the light it sends back being turned down again; the water's surface shines in place
// of the varnish. One call for both: this function is copied at each of the tracer's exits, a second call in it doubled
// every scene's shader and multiplied its compile time by four.
fn tableColour(seen: vec3f, direction: vec3f, distance: f32, water: DeskWater) -> vec3f {
  var p = seen;
  if (water.cover > 0.0) {
    let bent = refract(direction, water.normal, 1.0 / WATER_IOR);
    p += vec3f(bent.x, 0.0, bent.z) / max(-bent.y, 0.3) * water.height;
  }
  let tableY = F.tankMin.y - baseThickness();
  var top = sampleTable(p, distance, direction);
  let receiver = toTankPoint(p); // the tank and its objects cast their shadows in the tank's frame
  var blocked = 0.0;
  if (bowl()) {
    // Cosine-weighted solid angle of a sphere wholly above the table point: (R/d)² cos(theta), cos = height / d.
    let to = bowlCentre() - receiver; let d = max(length(to), 1e-4); let radius = bowlRadius() + F.tankMin.w;
    blocked = clamp(radius * radius * max(to.y, 0.0) / (d * d * d), 0.0, 1.0);
  } else if (vessel()) {
    // An upright wall seen over an angle of 2 asin(R/d), as high as atan(H/(d - R)): its share of the hemisphere,
    // weighted by the cosine.
    let radius = bowlRadius() + F.tankMin.w; let d = length(receiver.xz - bowlCentre().xz);
    let high = F.tankMax.y - receiver.y; let gap = max(d - radius, 0.0);
    blocked = select(asin(clamp(radius / max(d, 1e-4), 0.0, 1.0)) / PI * high * high / (high * high + gap * gap), 1.0, d < radius);
  } else if (!deskFloor()) {
    // The desk scene's domain is no tank: nothing stands over the table but the objects and glass walls in it.
    blocked = boxPlaneOcclusion(receiver, outerLo(), outerHi());
  }
  let occlusion = 1.0 - F.table.w * blocked * select(1.0, 0.55, diorama());
  let shadow = occlusion * mix(0.35, 1.0, bodyShadow(receiver, lightDirection()));
  let v = -direction;
  var alpha = max(top.roughness * top.roughness, 0.002);
  var shine = top.normal; // of the varnish, or of the water on it
  var ior = 1.5;
  // A3b: damp wood is darker, less than under water, and a little shinier while it still holds a film.
  let damp = water.damp * (1.0 - water.cover);
  if (damp > 0.0) {
    top.albedo *= mix(vec3f(1.0), vec3f(0.49) / (1.0 - 0.47 * top.albedo), DESK_DAMP * damp);
    alpha = mix(alpha, 0.5 * alpha, damp);
  }
  if (water.cover > 0.0) {
    top.albedo *= mix(vec3f(1.0), vec3f(0.49) / (1.0 - 0.47 * top.albedo), DESK_SOAK * water.cover);
    alpha = mix(alpha, 0.002, water.cover);
    shine = normalize(mix(shine, water.normal, water.cover));
    ior = mix(ior, WATER_IOR, water.cover);
  }
  let fresnel = dielectricFresnel(max(dot(shine, v), 0.0), 1.0, ior);
  var mirrored = reflect(direction, shine);
  var rim = DeskMirror(vec3f(0.0), 0.0, vec3f(1.0), vec3f(0.0));
  if (water.cover > 0.0) {
    mirrored.y = abs(mirrored.y); // off the steep edge a grazing ray would go down into the wood
    rim = deskMirror(toTankPoint(seen), toTankDir(mirrored));
  }
  var room = glossyRadiance(toTankDir(mirrored), alpha);
  if (water.cover > 0.0) { room = mix(room, mix(deskDaylight(room) * rim.tint + rim.lit, rim.rim, rim.hidden), water.cover); }
  // The sun itself comes through the tank or is stopped by it (19-table-light); the room's light alone is dimmed at its foot.
  let sun = F.sunLight.rgb * F.sunLight.w * 0.9 * max(dot(top.normal, normalize(F.sun.xyz)), 0.0);
  var reached = vec3f(shadow);
  if (tableSunOn()) { reached = tableSun(receiver) * mix(0.35, 1.0, bodyShadow(receiver, lightDirection())); }
  var colour = top.albedo * ((diffuseLight(toTankDir(top.normal)) - sun) * shadow + sun * reached) * (1.0 - fresnel)
    + room * fresnel * occlusion;
  // K5: a film of glowing water, far thinner than the vessel: its light has the gain of the drops', and that of the wood under it.
  if (glowing() && water.light > 0.0) {
    colour += F.glow.rgb * F.glow.w * F.glowRange.z * water.light * water.cover * water.height * (1.0 + top.albedo) * (1.0 - fresnel);
  }
  // diffuseLight's sun term is albedo x 0.9 x sunLight x n.l, an irradiance of 0.9 pi sunLight.
  if (F.sunLight.w > 0.5) { colour += F.sunLight.rgb * (0.9 * PI) * ggxSpecular(shine, v, normalize(F.sun.xyz), max(alpha, 0.014 * water.cover)) * reached; }
  // Realistic room feel on the oak table: sunlit window panes by day, cool moonlit window + cozy warm room lamp by night.
  let nAmt = nightAmount();
  let winRel = p.xz - vec2f(-0.34, 0.14);
  let winRot = vec2f(winRel.x * 0.86 + winRel.y * 0.50, -winRel.x * 0.50 + winRel.y * 0.86);
  let winBox = (1.0 - smoothstep(0.22, 0.42, abs(winRot.x))) * (1.0 - smoothstep(0.28, 0.48, abs(winRot.y)));
  let mullion = smoothstep(0.008, 0.026, abs(winRot.x)) * smoothstep(0.008, 0.026, abs(winRot.y));
  let windowPatch = winBox * (0.35 + 0.65 * mullion) * clamp(F.roomMood.w, 0.0, 1.0);
  colour += top.albedo * vec3f(0.32, 0.34, 0.36) * windowPatch * (1.0 - nAmt) * shadow * 0.52;
  colour += top.albedo * vec3f(0.035, 0.070, 0.165) * windowPatch * nAmt * shadow * 0.72;
  if (roomLampAmount() > 0.01) {
    let lampPos = vec3f(0.56, tableY + 0.34, -0.34);
    let toLamp = lampPos - p;
    let d2 = dot(toLamp, toLamp);
    let lampDir = toLamp / sqrt(max(d2, 1e-6));
    let lampAtt = roomLampAmount() / (1.0 + d2 / 0.28);
    let lampCol = vec3f(1.25, 0.68, 0.28) * lampAtt * occlusion;
    colour += top.albedo * lampCol * max(dot(top.normal, lampDir), 0.0) * (1.0 - fresnel);
    colour += lampCol * ggxSpecular(shine, v, lampDir, max(alpha, 0.014 * water.cover)) * 1.4;
  }
  if (lightOn() && spotOn()) {
    // The lamp beside the tank; under it, what is left past the panes and the water (its caustics there are not traced).
    let to = normalize(F.spotPlace.xyz - receiver); let span = tankSpan(receiver, to);
    var left = 1.0;
    if (span.x < span.y && span.y > 0.0) { left = select(0.8, 0.25, wet(receiver + to * (max(span.x, 0.0) + 0.01))); }
    colour += top.albedo * spotInAir(receiver, toTankDir(top.normal)) * left * (1.0 - fresnel);
  }
  // Subtle coloured glow spilling out through the tank glass onto the oak table when underwater LEDs/neons are on.
  if (waterLightCount() > 0u) {
    colour += top.albedo * waterLightsDiffuse(receiver, toTankDir(top.normal), false) * (1.0 - fresnel) * select(0.42, 1.0, glowing());
  }
  return colour;
}
// Table top (textured within its extent), with the water spilled on it, or the environment.
fn outside(tankOrigin: vec3f, tankDirection: vec3f) -> vec3f {
  let lamp = lampHit(tankOrigin, tankDirection);
  if (lamp < 1e8) { return shadeLamp(tankOrigin, tankDirection, lamp); }
  let tableY = F.tankMin.y - baseThickness();
  let origin = toWorldPoint(tankOrigin);
  let direction = toWorldDir(tankDirection);
  if (direction.y < -1e-4) {
    let t = (tableY - origin.y) / direction.y;
    let p = origin + direction * t;
    if (t > 0.0 && all(abs(p.xz) <= F.table.xy)) {
      let distance = length(tankOrigin - F.eye.xyz) + t;
      var water = DeskWater(0.0, 0.0, vec3f(0.0, 1.0, 0.0), 0.0, 0.0);
      if (deskWaterOn()) { water = deskWaterAt(solverAt(toTankPoint(p)).xz, direction, distance); }
      return tableColour(p, direction, distance, water);
    }
  }
  return environmentRadiance(tankDirection);
}

struct PaneRay { origin: vec3f, direction: vec3f, reflection: vec3f, reflectance: f32 }
// O3: where a fixed obstacle touches a pane (the partition of the communicating vessels, a beach of sand), a ray leaving
// the glass is already in the solid, with no water between. The density there is only what the splat carried into the
// solid, and its wet/dry contour drew a pale blob on the partition, outlined in black where the trace then found a
// water surface inside the wood. The solid is seen wet where water stands beside it at the same height: the first point
// out of the obstacles along the four horizontal directions, a voxel at a time (the partition is wet up to the level of
// the branch on each side; sand is soaked below the water's level, dry above), as far as across the tank. Elsewhere,
// the density at the point. A block thicker than a partition is dry against the pane: read across it, the water at its far
// end, stirred by a jet, drew dark stripes over the whole base of a circuit. Sand soaks through whatever its size.
const THICK_BLOCK = 0.03; // half its width, m
fn wetAtGlass(p: vec3f) -> bool {
  let i = insideObstacle(p, 0.0);
  if (i < 0 || obstacleGlass(u32(i))) { return wet(p); }
  if (u32(i) < MAX_OBSTACLES && !beachOn() && F.obstacles[3u * u32(i) + 1u].x > THICK_BLOCK) { return false; }
  let lo = F.tankMin.xyz + 0.5 * F.volumeMin.w;
  let hi = F.tankMax.xyz - 0.5 * F.volumeMin.w;
  let start = clamp(p, lo, hi);
  var open = vec4<bool>(true);
  let span = hi - lo;
  let steps = min(i32(ceil(max(span.x, span.z) / F.volumeMin.w)), 256);
  for (var step = 1; step <= steps; step++) {
    let reach = f32(step) * F.volumeMin.w;
    for (var d = 0; d < 4; d++) {
      if (!open[d]) { continue; }
      let axis = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), d < 2);
      let q = start + axis * select(-reach, reach, (d & 1) == 1);
      if (any(q < lo) || any(q > hi)) { open[d] = false; continue; }
      if (insideObstacle(q, 0.0) < 0) {
        // Always read as far from the solid's face: a whole number of voxels away from p, the contour had saw teeth.
        var within = reach - F.volumeMin.w; var beyond = reach;
        for (var k = 0; k < 5; k++) {
          let middle = 0.5 * (within + beyond);
          if (insideObstacle(start + axis * select(-middle, middle, (d & 1) == 1), 0.0) < 0) { beyond = middle; } else { within = middle; }
        }
        let out = beyond + 0.75 * F.volumeMin.w;
        return wet(clamp(start + axis * select(-out, out, (d & 1) == 1), lo, hi));
      }
    }
    if (!any(open)) { break; }
  }
  return false;
}
// A parallel pane of the prescribed thickness: refract in, cross, refract out. Bevelled normal near the edges.
// R22: the 1 mm bevel is narrower than a pixel at any usual distance. Sampled at pixel centres it lit one pixel in two
// along every edge: dark dots where the tilted normal sent the ray into total reflection of the wall or the table,
// bright ones where it reflected the room. Like the meniscus, it is drawn only where it spans a few pixels (a slight
// tilt on a strip thinner than a pixel still sent grazing rays into total reflection, one pixel in two).
fn throughPane(point: vec3f, direction: vec3f, lo: vec3f, hi: vec3f, incidentIor: f32, outgoingIor: f32, inset: f32) -> PaneRay {
  var flat = faceNormal(point, lo, hi);
  let core = clamp(point, lo + (1.0 - abs(flat)) * inset + F.glass.y, hi - (1.0 - abs(flat)) * inset - F.glass.y);
  let footprint = length(point - F.eye.xyz) * 2.0 * F.viewport.w / max(F.proj[1][1], 1e-3);
  let resolved = smoothstep(3.0, 6.0, F.glass.y / max(footprint, 1e-6));
  var normal = normalize(mix(flat, normalize(point - core + flat * 1e-6), resolved));
  if (dot(normal, direction) > 0.0) { normal = -normal; flat = -flat; }
  let glassDirection = refract(direction, normal, incidentIor / F.glass.x);
  let reflection = reflect(direction, normal);
  let distance = F.tankMin.w / max(abs(dot(glassDirection, flat)), 1e-4);
  var outgoing = refract(glassDirection, flat, F.glass.x / outgoingIor);
  var reflectance = 1.0;
  if (dot(outgoing, outgoing) > 1e-8) {
    let entry = interfaceFresnel(dot(-direction, normal), incidentIor, F.glass.x);
    let exit = interfaceFresnel(dot(-glassDirection, flat), F.glass.x, outgoingIor);
    reflectance = entry + (1.0 - entry) * exit;
  } else { outgoing = reflection; }
  return PaneRay(point + glassDirection * distance + outgoing * 1e-4, outgoing, reflection, reflectance);
}

// Bocal rond: the thin spherical shell seen from a point on its inner or outer face; both faces share the radial
// normal (the shell is concentric and thin). `normal` faces the incoming ray.
fn throughShell(point: vec3f, direction: vec3f, normal: vec3f, incidentIor: f32, outgoingIor: f32) -> PaneRay {
  return throughSlab(point, direction, normal, incidentIor, outgoingIor, F.tankMin.w);
}
fn throughSlab(point: vec3f, direction: vec3f, normal: vec3f, incidentIor: f32, outgoingIor: f32, thickness: f32) -> PaneRay {
  let glassDirection = refract(direction, normal, incidentIor / F.glass.x);
  let reflection = reflect(direction, normal);
  if (dot(glassDirection, glassDirection) < 1e-8) { return PaneRay(point, reflection, reflection, 1.0); }
  let distance = thickness / max(abs(dot(glassDirection, normal)), 0.2);
  var outgoing = refract(glassDirection, normal, F.glass.x / outgoingIor);
  var reflectance = 1.0;
  if (dot(outgoing, outgoing) > 1e-8) {
    let entry = interfaceFresnel(dot(-direction, normal), incidentIor, F.glass.x);
    let exit = interfaceFresnel(dot(-glassDirection, normal), F.glass.x, outgoingIor);
    reflectance = entry + (1.0 - entry) * exit;
  } else { outgoing = reflection; }
  return PaneRay(point + glassDirection * distance + outgoing * 1e-4, outgoing, reflection, reflectance);
}

// Local 1-bounce reflection on the air->water surface: reflects bodies, solids, and submerged lights before falling
// back to the room panorama, plus analytic GGX highlights for sun, night room lamp, and submerged LEDs/neons.
fn surfaceReflection(p: vec3f, direction: vec3f, facing: vec3f) -> vec3f {
  let reflDir = reflect(direction, facing);
  let reflOrigin = p + facing * 1e-3;
  var box = traceSpan(reflOrigin, reflDir);
  if (bowl()) { box = sphereHit(reflOrigin, reflDir, bowlCentre(), bowlRadius()); }
  let body = bodyHit(reflOrigin, reflDir);
  let plate = solidHit(reflOrigin, reflDir);
  let wlight = waterLightHit(reflOrigin, reflDir);
  if (wlight.index >= 0 && wlight.distance <= min(plate, body.x) && wlight.distance < box.y) {
    return shadeWaterLight(wlight, reflOrigin + reflDir * wlight.distance, reflDir);
  }
  if (plate < body.x && plate < box.y) {
    return shadeSolid(reflOrigin + reflDir * plate, reflDir, false);
  }
  if (body.y >= 0.0 && body.x < box.y) {
    return shadeBody(u32(body.y), reflOrigin + reflDir * body.x, reflDir, false);
  }
  let lamp = lampHit(reflOrigin, reflDir);
  if (lamp < 1e8) { return shadeLamp(reflOrigin, reflDir, lamp); }
  return environmentRadiance(reflDir);
}
fn surfaceSpecular(p: vec3f, v: vec3f, facing: vec3f) -> vec3f {
  var spec = vec3f(0.0);
  if (F.sunLight.w > 0.5) {
    let l = lightDirection();
    let h = normalize(l + v);
    let f = dielectricFresnel(max(dot(v, h), 0.0), 1.0, WATER_IOR);
    spec += F.sunLight.rgb * (0.9 * PI) * f * ggxLobe(facing, v, l, 0.014) * bodyShadow(p + facing * 2e-3, l);
  }
  if (lightOn() && spotOn()) {
    let l = normalize(F.spotPlace.xyz - p); let h = normalize(l + v);
    spec += F.spotColour.rgb * spotReach(p) * dielectricFresnel(max(dot(v, h), 0.0), 1.0, WATER_IOR) * ggxLobe(facing, v, l, 0.02);
  }
  if (roomLampAmount() > 0.01) {
    let l = toTankDir(normalize(vec3f(0.76, 0.28, -0.58)));
    let h = normalize(l + v);
    let f = dielectricFresnel(max(dot(v, h), 0.0), 1.0, WATER_IOR);
    spec += vec3f(1.25, 0.68, 0.28) * roomLampAmount() * 1.5 * f * ggxLobe(facing, v, l, 0.042);
  }
  if (waterLightCount() > 0u) {
    spec += waterLightsSpec(p, facing, v, 0.045) * 0.22;
  }
  return spec;
}

// ---------- Physics field visualization (pressure, velocity, forces, vorticity) ----------
// Perceptual Turbo-inspired ramp in linear space: deep indigo -> blue -> cyan -> emerald -> yellow -> orange-red.
fn vizColormap(tIn: f32) -> vec3f {
  let t = clamp(tIn, 0.0, 1.0);
  let c0 = vec3f(0.03, 0.05, 0.24);
  let c1 = vec3f(0.04, 0.25, 0.72);
  let c2 = vec3f(0.04, 0.68, 0.66);
  let c3 = vec3f(0.24, 0.80, 0.25);
  let c4 = vec3f(0.95, 0.76, 0.06);
  let c5 = vec3f(0.92, 0.14, 0.05);
  if (t < 0.2) { return mix(c0, c1, t * 5.0); }
  if (t < 0.4) { return mix(c1, c2, (t - 0.2) * 5.0); }
  if (t < 0.6) { return mix(c2, c3, (t - 0.4) * 5.0); }
  if (t < 0.8) { return mix(c3, c4, (t - 0.6) * 5.0); }
  return mix(c4, c5, (t - 0.8) * 5.0);
}
// Lot 1: the solver's gauge pressure (Pa, r) and liquid flag (g), cell-centred on the solver grid.
@group(0) @binding(57) var solverPressure: texture_3d<f32>;
fn solverPressureAt(p: vec3f) -> vec2f {
  let uvw = (solverAt(p) - F.particle.xyz) / (F.particle.w * F.pressureDims.xyz);
  let s = textureSampleLevel(solverPressure, clampSampler, uvw, 0.0);
  return vec2f(s.r / max(s.g, 0.05), s.g); // filtered next to air: divide by the liquid share
}
fn vizSample(p: vec3f, mode: u32) -> vec4f {
  if (mode == 1u && F.pressureDims.w > 0.5) {
    // Lot 1: the pressure the solver projected with, not an estimate: impacts, the piston, suction behind an object.
    // Same scale as the estimate below (hydrostatic at 65 % of the tank height), so the colours keep their meaning.
    let tankSize = F.tankMax.xyz - F.tankMin.xyz;
    let gMag = length(gravityAt(p));
    let pScale = max(998.2 * max(gMag, 2.0) * tankSize.y * 0.65, 250.0);
    let solved = solverPressureAt(p);
    let t = clamp(solved.x / pScale, 0.0, 1.0);
    let iso = 1.0 - smoothstep(0.0, 0.055, abs(fract(t * 8.0) - 0.5));
    // Suction (below atmospheric) in violet, deeper with its magnitude.
    let suction = clamp(-solved.x / (0.25 * pScale), 0.0, 1.0);
    let col = mix(mix(vizColormap(t), vec3f(1.0), iso * 0.42), vec3f(0.62, 0.22, 0.95), suction);
    return vec4f(col, 0.85);
  }
  if (mode == 1u) {
    // Hydrostatic pressure along the local gravity vector minus dynamic (Bernoulli) pressure, using local density.
    let gVec = gravityAt(p);
    let gMag = length(gVec);
    let gDir = select(vec3f(0.0, -1.0, 0.0), gVec / max(gMag, 1e-4), gMag > 1e-3);
    var rho = 998.2;
    if (USES_LIQUIDS && F.materialDims.w > 0.5) {
      let m = materialsAt(solverLater(p)); // r = oil (920), g = honey (1496), b = salt (1024.9)
      let oil = clamp(m.r, 0.0, 1.0);
      let honey = clamp(m.g, 0.0, 1.0);
      let salt = clamp(m.b, 0.0, 1.0);
      let waterW = max(1.0 - oil - honey - salt, 0.0);
      rho = 998.2 * waterW + 920.0 * oil + 1496.0 * honey + 1024.9 * salt;
    }
    let tankSize = F.tankMax.xyz - F.tankMin.xyz;
    var depth = 0.0;
    if (gDir.y < -0.5) {
      // Standard downward gravity: depth below the local free surface.
      let topY = max(columnHeight(p.x, p.z), p.y);
      depth = max(topY - p.y, 0.0);
    } else if (gDir.y > 0.5) {
      // Inverted gravity: fluid pools against the ceiling; pressure increases upward.
      let freeSurfaceY = max(F.tankMin.y, F.tankMax.y - tankSize.y * 0.55);
      depth = max(p.y - freeSurfaceY, 0.0);
    } else {
      // Radial / central gravity (e.g. water planet): pressure increases toward the core.
      let center = 0.5 * (F.tankMin.xyz + F.tankMax.xyz);
      let maxR = 0.42 * min(tankSize.x, min(tankSize.y, tankSize.z));
      depth = max(maxR - length(p - center), 0.0);
    }
    let v = fluidVelocity(p);
    let pStatic = max(rho * gMag * depth - 0.5 * rho * dot(v, v), 0.0);
    let pScale = max(998.2 * max(gMag, 2.0) * tankSize.y * 0.65, 250.0);
    let t = clamp(pStatic / pScale, 0.0, 1.0);
    let iso = 1.0 - smoothstep(0.0, 0.055, abs(fract(t * 8.0) - 0.5));
    return vec4f(mix(vizColormap(t), vec3f(1.0), iso * 0.42), 0.85);
  }
  if (mode == 2u) {
    // 3D fluid speed (m/s) + animated streamlines along the local flow direction.
    let v = fluidVelocity(p);
    let speed = length(v);
    let t = clamp(speed / 1.35, 0.0, 1.0);
    let dir = select(vec3f(1.0, 0.0, 0.0), v / max(speed, 1e-4), speed > 0.03);
    let wave = smoothstep(0.62, 0.94, sin(dot(p, dir) * 145.0 - F.viewFlags.w * 11.0 * max(speed, 0.18)));
    let col = vizColormap(t) * (0.76 + 0.52 * wave * smoothstep(0.04, 0.24, speed));
    return vec4f(col, 0.52 + 0.44 * smoothstep(0.04, 0.38, speed));
  }
  if (mode == 3u) {
    // Net body-force & acceleration field (gravity + attractors + local acceleration cues) with directional pulses.
    let gVec = gravityAt(p);
    let gMag = length(gVec);
    let v = fluidVelocity(p);
    let h = F.volumeMin.w;
    let rhoGrad = vec3f(
      density(p + vec3f(h, 0.0, 0.0)) - density(p - vec3f(h, 0.0, 0.0)),
      density(p + vec3f(0.0, h, 0.0)) - density(p - vec3f(0.0, h, 0.0)),
      density(p + vec3f(0.0, 0.0, h)) - density(p - vec3f(0.0, 0.0, h)),
    ) / max(2.0 * h, 1e-4);
    let t = clamp((gMag + length(v) * 4.5 + length(rhoGrad) * 0.05 - 3.0) / 14.0, 0.0, 1.0);
    let gDir = select(vec3f(0.0, -1.0, 0.0), gVec / max(gMag, 1e-4), gMag > 0.05);
    let pulse = smoothstep(0.74, 0.96, sin(dot(p, gDir) * 95.0 - F.viewFlags.w * 6.5));
    return vec4f(mix(vizColormap(t), vec3f(1.0, 0.92, 0.55), pulse * 0.35), 0.52);
  }
  if (mode == 5u) {
    // Multi-fluid phase & dye visualization: fresh water (sky blue), salt water (indigo), oil (gold), honey (amber), dye (CMY).
    var col = vec3f(0.10, 0.44, 0.84);
    var alpha = 0.42;
    if (USES_LIQUIDS && F.materialDims.w > 0.5) {
      let m = materialsAt(solverLater(p)); // r = oil, g = honey, b = salt
      let oil = clamp(m.r, 0.0, 1.0);
      let honey = clamp(m.g, 0.0, 1.0);
      let salt = clamp(m.b, 0.0, 1.0);
      let waterW = max(1.0 - oil - honey - salt, 0.0);
      col = vec3f(0.10, 0.44, 0.84) * waterW + vec3f(0.96, 0.76, 0.06) * oil + vec3f(0.92, 0.30, 0.04) * honey + vec3f(0.32, 0.16, 0.88) * salt;
      alpha = clamp(0.40 + 0.50 * (oil + honey + salt), 0.40, 0.92);
    }
    if (USES_LIQUIDS && F.dyeDims.w > 0.5) {
      let d = dyeAt(solverLater(p));
      let dyeSum = clamp(d.r + d.g + d.b, 0.0, 1.0);
      if (dyeSum > 0.02) {
        let dyeCol = (vec3f(0.04, 0.78, 0.95) * d.r + vec3f(0.95, 0.14, 0.62) * d.g + vec3f(0.98, 0.84, 0.08) * d.b) / max(d.r + d.g + d.b, 1e-4);
        col = mix(col, dyeCol, clamp(dyeSum * 1.15, 0.0, 0.95));
        alpha = max(alpha, clamp(0.50 + 0.42 * dyeSum, 0.50, 0.92));
      }
    }
    return vec4f(col, alpha);
  }
  // mode == 4u: 3D vorticity |curl(v)| in s^-1.
  let h = F.volumeMin.w;
  let inv2h = 1.0 / max(2.0 * h, 1e-4);
  let dvdx = (fluidVelocity(p + vec3f(h, 0.0, 0.0)) - fluidVelocity(p - vec3f(h, 0.0, 0.0))) * inv2h;
  let dvdy = (fluidVelocity(p + vec3f(0.0, h, 0.0)) - fluidVelocity(p - vec3f(0.0, h, 0.0))) * inv2h;
  let dvdz = (fluidVelocity(p + vec3f(0.0, 0.0, h)) - fluidVelocity(p - vec3f(0.0, 0.0, h))) * inv2h;
  let curl = vec3f(dvdy.z - dvdz.y, dvdz.x - dvdx.z, dvdx.y - dvdy.x);
  let t = clamp(length(curl) / 26.0, 0.0, 1.0);
  return vec4f(vizColormap(t), 0.36 + 0.62 * smoothstep(0.06, 0.45, t));
}
fn vizVolume(origin: vec3f, direction: vec3f, travelled: f32) -> vec4f {
  let mode = vizMode();
  if (mode == 0u || travelled <= 1e-4) { return vec4f(0.0); }
  let span = min(travelled, 0.16);
  var colSum = vec3f(0.0);
  var wSum = 0.0;
  for (var i = 0u; i < 4u; i++) {
    let p = origin + direction * ((f32(i) + 0.5) * 0.25 * span);
    let s = vizSample(p, mode);
    colSum += s.rgb * s.a;
    wSum += s.a;
  }
  let alpha = clamp((wSum * 0.25) * F.viewFlags.z * clamp(travelled / 0.045, 0.25, 1.0), 0.0, 0.90);
  return vec4f(colSum / max(wSum, 1e-4), alpha);
}

// Where the camera's ray leaves the tank for the table and the room, if it does. The tracers and the entry note it, and
// the composite looks outside once (seenBeyond): WGSL has no calls, so each exit held a copy of `outside`, the most part
// of the shader and of the twenty seconds it took to compile.
// Three exits at most: the camera's ray, the one reflection it may leave behind it (mirrored, below), and what the
// outside of the glass sends back (glassMirror).
var<private> leavingOrigin: array<vec3f, 3>;
var<private> leavingDirection: array<vec3f, 3>;
var<private> leavingWeight: array<vec3f, 3>; // 0: the ray stays in the tank
var<private> branch: u32; // 0 the camera's ray, 1 its reflection
fn leave(origin: vec3f, direction: vec3f, weight: vec3f) {
  leavingOrigin[branch] = origin; leavingDirection[branch] = direction; leavingWeight[branch] = weight;
}
// Out through the glass' cut edge (shadeEdge): what the edge reflects comes back at once.
fn leaveByEdge(origin: vec3f, direction: vec3f, weight: vec3f, normal: vec3f) -> vec3f {
  let through = 1.0 - max(dielectricFresnel(dot(-direction, normal), 1.0, F.glass.x), 0.08);
  leave(origin, direction, weight * through * exp(-GLASS_EDGE_ABSORB * 0.06));
  return weight * shadeEdge(vec3f(0.0), normal, direction);
}
// Le verre d'eau: the tap stands on the table behind the glass. It is rasterised for the eye's straight rays; a ray that left the
// glass bent meets its upright parts here, the neck and the body, in the same chrome (render/core/tap/Tap.ts, MODEL).
fn tapBehind(origin: vec3f, direction: vec3f) -> vec4f {
  let s = F.frameColour.z;
  if (!vessel() || F.tapFlags.x < 0.5 || s <= 0.0) { return vec4f(0.0); }
  let foot = vec3f(F.frameColour.x, F.tankMin.y - baseThickness(), F.frameColour.y); let up = vec3f(0.0, 1.0, 0.0);
  let neck = cylinderHit(origin, direction, foot, up, F.tankMax.y + 0.03 - foot.y, 0.014 * s);
  let body = min(cylinderHit(origin, direction, foot, up, 0.0785 * s, 0.022 * s), cylinderHit(origin, direction, foot, up, 0.008 * s, 0.027 * s));
  let t = min(neck, body);
  if (t > 1e8) { return vec4f(0.0); }
  let p = origin + direction * t; let off = p - foot;
  var n = normalize(vec3f(off.x, 0.0, off.z));
  if (length(off.xz) < select(0.0265, 0.0215, off.y > 0.0081 * s) * s && neck > t) { n = up; }
  return vec4f(shadeSurfacePbr(n, -direction, vec3f(0.64, 0.70, 0.76), 1.0, 0.16), 1.0);
}
var<private> glassSeen: vec3f; // the third one's light: beside the interior, not through the glass
fn seenBeyond() -> vec3f {
  var seen = vec3f(0.0);
  for (var i = 0u; i < 3u; i++) {
    if (any(leavingWeight[i] > vec3f(0.0))) {
      let tap = tapBehind(leavingOrigin[i], leavingDirection[i]);
      if (tap.a > 0.5) { if (i < 2u) { seen += leavingWeight[i] * tap.rgb; } else { glassSeen = leavingWeight[i] * tap.rgb; } continue; }
      let light = leavingWeight[i] * outside(leavingOrigin[i], leavingDirection[i]);
      if (i < 2u) { seen += light; } else { glassSeen = light; }
    }
  }
  return seen;
}
// What the glass reflects to an eye outside: the room, or the table it stands on, where the reflection goes down to it.
// The panorama has a floor there, far below: beside a pane seen aslant the wood stopped short at the glass.
// A faint reflection is not worth the table's shading (0.3 ms a picture): the panorama stands in for it.
fn glassMirror(point: vec3f, direction: vec3f, weight: f32) -> vec3f {
  let traced = weight * smoothstep(0.1, 0.2, weight) * step(toWorldDir(direction).y, -1e-3);
  if (traced > 0.0) { leavingOrigin[2] = point; leavingDirection[2] = direction; leavingWeight[2] = vec3f(traced); }
  return (weight - traced) * environmentRadiance(direction);
}

// From the water, a pane or the surface reflects more and more towards the critical angle, then everything. Total
// reflection stays in the tank; the partial one just before it must see the tank too, or a line crosses the glass where
// one becomes the other. The camera's ray may set one such reflection aside, traced after it by the same code (a loop,
// not a second call, which would double the tracer). A faint one is not worth a ray: the room stands in for the tank.
struct TankRay { origin: vec3f, direction: vec3f, weight: vec3f, inWater: bool }
var<private> mirrored: TankRay;
// What a partial reflection brings: the room, as an estimate, and near the critical angle a ray set aside instead.
fn partialReflection(origin: vec3f, direction: vec3f, throughput: vec3f, reflectance: f32, inWater: bool) -> vec3f {
  var weight = throughput * reflectance;
  if (inWater && branch == 0u && all(mirrored.weight <= vec3f(0.0))) {
    let traced = smoothstep(0.06, 0.2, reflectance);
    mirrored = TankRay(origin, direction, weight * traced, true);
    weight *= 1.0 - traced;
  }
  return weight * environmentRadiance(direction);
}

// K6, in glowing water and in the round vessel: a ray that brings back less than this share of the light it meets is not
// followed further; the mirrored branch, fainter to begin with, gives up sooner.
const FAINT_RAY = vec2f(0.02, 0.04);
const RAY_EVENTS = vec2i(8, 4);
// The taps are rasterised for the eye's own rays: a mouth that hangs under the rim is met by the first span of such a ray,
// in air, through a pane or the open top. Distance from the ray's start, 1e9 where there is none; set by the composite.
var<private> tapAhead: f32 = 1e9;
fn seeTap(fragment: vec4f, entry: Entry) {
  tapAhead = 1e9;
  if (F.tapFlags.x < 0.5 || entry.inWater || !entry.traced) { return; }
  let along = textureLoad(tapDepth, vec2i(fragment.xy), 0).x - distance(F.eye.xyz, entry.origin);
  if (along > 0.0) { tapAhead = along; tapSeen = textureLoad(tapColour, vec2i(fragment.xy), 0).rgb; }
}
var<private> tapSeen: vec3f;
// A ray inside the tank interior: alternate water/air spans through the field, then floor, body, pane or open top.
fn traceInterior(start: vec3f, direction: vec3f, inWater: bool) -> vec3f {
  var colour = vec3f(0.0);
  mirrored = TankRay(start, direction, vec3f(1.0), inWater);
  for (branch = 0u; branch < 2u; branch++) {
    let ray = mirrored;
    mirrored.weight = vec3f(0.0);
    if (all(ray.weight <= vec3f(0.0))) { break; }
    sparkling = branch == 0u;
    colour += tankRay(ray);
  }
  branch = 0u;
  return colour;
}
// How far the camera's ray has gone to the first thing it cannot pass, bent as it is by the glass and the water: what is
// drawn over the picture inside the water (bubbles) is as far as that along the same bent path, or hidden (apparent).
var<private> bentOpaque: f32 = 1e6;
fn reachOpaque(path: f32) { if (branch == 0u) { bentOpaque = min(bentOpaque, path); } }
// Past the surface the ray starts a little further on, clear of it; an object under that very skin was then begun from its
// inside, and missed: a ball just under the water had a hole on top (31 December). It is looked for from the surface.
fn bodyBeyond(origin: vec3f, direction: vec3f, skipped: f32) -> vec2f {
  let hit = bodyHit(origin - direction * skipped, direction);
  return vec2f(hit.x - skipped, hit.y);
}
fn tankRay(ray: TankRay) -> vec3f {
  var origin = ray.origin;
  var direction = ray.direction;
  var inWater = ray.inWater;
  var colour = vec3f(0.0);
  var throughput = ray.weight;
  let nudge = 0.6 * F.volumeMin.w;
  var path = 0.0; var left = F.eye.xyz;
  var skipped = select(0.0, nudge, branch == 1u);
  if (inWater) { meetWater(origin); }
  let brief = vessel() || glowing();
  let events = select(RAY_EVENTS.x, RAY_EVENTS[branch], brief);
  for (var event = 0; event < events; event++) {
    path += distance(left, origin); left = origin;
    if (brief && all(throughput < vec3f(FAINT_RAY[branch]))) { return colour; }
    var box = traceSpan(origin, direction);
    if (bowl()) { box = sphereHit(origin, direction, bowlCentre(), bowlRadius()); }
    let body = bodyBeyond(origin, direction, skipped);
    let nozzle = nozzleHit(origin, direction);
    let plate = solidHit(origin, direction);
    let wlight = waterLightHit(origin, direction);
    let tap = tapAhead; tapAhead = 1e9;
    var limit = max(0.0, min(min(box.y, tap), min(body.x, min(nozzle, min(plate, wlight.distance)))));
    if (body.x < 0.0) { limit = max(body.x, -skipped); }
    // A ray that starts in a solid (at a pane it touches) meets it at once: no water surface to look for inside it.
    var t = -1.0;
    if (plate > 2e-5 && limit >= 0.0) { t = marchSurface(origin, direction, limit, inWater); }
    let travelled = select(max(limit, 0.0), t, t >= 0.0);
    skipped = 0.0;
    if (inWater) {
      var transmission = exp(-F.absorb.rgb * travelled);
      if (USES_LIQUIDS && (F.dyeDims.w > 0.5 || F.materialDims.w > 0.5)) { transmission = exp(-opticalDepth(origin, direction, travelled)); }
      if (lightOn()) { colour += throughput * lightAlong(origin, direction, travelled, transmission); }
      else { colour += throughput * F.scatter.rgb * F.scatter.w * (1.0 - transmission.g); }
      if (jetCount() > 0u) { colour += throughput * jetLight(origin, direction, travelled); }
      if (waterLightCount() > 0u && !lightOn()) { colour += throughput * waterLightVolumeGlow(origin, direction, travelled); }
      if (glowing()) { colour += throughput * glowAlong(origin, direction, travelled, transmission); }
      if (vizMode() > 0u) {
        let viz = vizVolume(origin, direction, travelled);
        colour += throughput * viz.rgb * viz.a;
        throughput *= (1.0 - viz.a * 0.72);
      }
      throughput *= transmission;
    } else if (jetCount() > 0u) { colour += throughput * jetThreads(origin, direction, travelled); }
    if (t >= 0.0) {
      let p = origin + direction * t;
      var outward = rippledNormal(p, waterNormal(p));
      // R13: the meniscus is seen from the air only. From under the water (or through a side pane below the waterline)
      // its 45 degree tilt at the glass flipped total internal reflection over a whole wedge and sparkled along the line.
      if (!inWater) { outward = meniscusNormal(p, outward); }
      meetWater(p);
      let facing = select(outward, -outward, inWater);
      let n1 = select(1.0, WATER_IOR, inWater);
      let n2 = select(WATER_IOR, 1.0, inWater);
      let refracted = refract(direction, facing, n1 / n2);
      if (dot(refracted, refracted) < 1e-8) { direction = reflect(direction, facing); origin = p + direction * nudge; skipped = nudge; continue; }
      let fresnel = interfaceFresnel(dot(-direction, facing), n1, n2);
      if (!inWater) { colour += throughput * (fresnel * F.styleWater.x * surfaceReflection(p, direction, facing) + surfaceSpecular(p, -direction, facing)); }
      else { let mirror = reflect(direction, facing); colour += partialReflection(p + mirror * nudge, mirror, throughput, fresnel, true); }
      throughput *= 1.0 - fresnel;
      direction = normalize(refracted);
      inWater = !inWater;
      origin = p + direction * nudge; skipped = nudge;
      continue;
    }
    if (tap <= limit) { return colour + throughput * tapSeen; }
    let p = origin + direction * limit;
    if (wlight.index >= 0 && wlight.distance <= min(plate, min(body.x, nozzle)) && wlight.distance <= box.y + 1e-4) {
      return colour + throughput * shadeWaterLight(wlight, p, direction);
    }
    if (plate <= min(body.x, nozzle) && plate <= box.y + 1e-4) {
      // A glass wall of the desk aquarium is crossed, not shaded: the ray continues on its other side.
      let glass = insideObstacle(p, 1e-3);
      if (glass >= 0 && obstacleGlass(u32(glass))) {
        let pane = throughGlassObstacle(u32(glass), p, direction, inWater);
        colour += throughput * pane.reflected; throughput *= pane.transmittance;
        origin = pane.origin; direction = pane.direction; inWater = pane.inWater;
        if (all(throughput < vec3f(1e-3))) { return colour; }
        if (inWater) { meetWater(origin); }
        continue;
      }
      reachOpaque(path + limit);
      return colour + throughput * shadeSolid(p, direction, inWater);
    }
    if (nozzle < body.x && nozzle <= box.y + 1e-4) { reachOpaque(path + limit); return colour + throughput * shadeNozzle(p, direction); }
    if (body.y >= 0.0 && body.x <= box.y) {
      reachOpaque(path + limit);
      if (bodyLookOf(u32(body.y)).transmission > 0.5) {
        let trans = throughBody(u32(body.y), p, direction, inWater);
        colour += throughput * trans.reflected;
        if (trans.mirror.w > 0.0) { colour += partialReflection(p + trans.mirror.xyz * 1e-4, trans.mirror.xyz, throughput, trans.mirror.w, true); }
        throughput *= trans.transmittance;
        if (all(throughput == vec3f(0.0))) { return colour; }
        origin = trans.origin; direction = trans.direction; inWater = trans.inWater;
        if (inWater) { meetWater(origin); }
        continue;
      }
      return colour + throughput * shadeBody(u32(body.y), p, direction, inWater);
    }
    if (bowl()) {
      if (diorama()) {
        if (!inWater) { leave(p + direction * 1e-4, direction, throughput); return colour; }
        let inward = normalize(bowlCentre() - p);
        let refracted = refract(direction, inward, WATER_IOR);
        if (dot(refracted, refracted) < 1e-8) { direction = reflect(direction, inward); origin = p + direction * nudge; skipped = nudge; continue; }
        let f = interfaceFresnel(dot(-direction, inward), WATER_IOR, 1.0);
        let mirror = reflect(direction, inward);
        colour += partialReflection(p + mirror * nudge, mirror, throughput, f, true);
        leave(p + refracted * 1e-4, normalize(refracted), throughput * (1.0 - f)); return colour;
      }
      // The curved glass: out through the shell, or back into the bowl on total reflection (water seen from below).
      let shell = throughShell(p, direction, normalize(bowlCentre() - p), n1Of(inWater), 1.0);
      if (shell.reflectance >= 1.0) { direction = shell.reflection; origin = p + direction * nudge; skipped = nudge; continue; }
      colour += partialReflection(p + shell.reflection * nudge, shell.reflection, throughput, shell.reflectance, inWater);
      leave(shell.origin, shell.direction, throughput * (1.0 - shell.reflectance)); return colour;
    }
    if (vessel() && p.y < F.tankMax.y + 1e-4 && direction.y < 0.0 && origin.y > F.tankMax.y + 1e-4) {
      // K5: down through the water over the rim onto the lip: on into the vessel through the glass, as vesselEntry goes.
      let off = p.xz - bowlCentre().xz; let r = length(off);
      if (r > bowlRadius() + F.tankMin.w) { leave(p, direction, throughput); return colour; }
      let radial = vec3f(off.x, 0.0, off.y) / r;
      colour += throughput * glassGlow(p - vec3f(0.0, 0.3 * (F.tankMax.y - F.tankMin.y), 0.0), 0.6);
      origin = p - radial * (r - bowlRadius() + 1e-3) - vec3f(0.0, 1e-3, 0.0); inWater = wet(origin);
      continue;
    }
    if (vessel() && p.y < F.tankMax.y - 1e-4) {
      // The clear base stands on the table with a little air between: seen from the side it mirrors the water, seen from
      // above it shows the wood, under the light that comes down through the water. The wall lets the ray out.
      let base = p.y <= F.tankMin.y + 1e-4;
      let inward = select(-tankFace(p), vec3f(0.0, 1.0, 0.0), base);
      if (base && thickFoot()) {
        let bent = refract(direction, inward, n1Of(inWater) / F.glass.x);
        let mirror = interfaceFresnel(dot(-direction, inward), n1Of(inWater), F.glass.x);
        colour += throughput * mirror * environmentRadiance(reflect(direction, inward));
        let foot = acrossFoot(p, bent);
        throughput *= (1.0 - mirror) * exp(-CLEAR_GLASS_ABSORB * foot.path);
        if (foot.into == 1u) {
          origin = foot.origin; direction = foot.direction; inWater = wet(origin + vec3f(0.0, 0.25 * F.volumeMin.w, 0.0));
          continue;
        }
        if (foot.into == 0u) { leave(foot.origin, foot.direction, throughput); return colour; }
        reachOpaque(path + limit + foot.path);
        return colour + throughput * underFoot(foot.origin, foot.direction, path + limit);
      }
      let glass = throughSlab(p, direction, inward, n1Of(inWater), 1.0, select(F.tankMin.w, baseThickness(), base));
      if (glass.reflectance >= 1.0) { direction = glass.reflection; origin = p + direction * nudge; skipped = nudge; continue; }
      colour += partialReflection(p + glass.reflection * nudge, glass.reflection, throughput, glass.reflectance, inWater);
      throughput *= 1.0 - glass.reflectance;
      if (!base) { leave(glass.origin, glass.direction, throughput); return colour; }
      let wood = sampleTable(toWorldPoint(glass.origin), distance(p, F.eye.xyz), toWorldDir(direction)).albedo;
      return colour + throughput * wood * floorLight(p, inWater);
    }
    if (p.y <= F.tankMin.y + 1e-4) {
      reachOpaque(path + limit);
      // On the desk the floor is the table itself, under the water spilled on it.
      if (deskFloor()) { leave(p - vec3f(0.0, 1e-4, 0.0), direction, throughput * select(vec3f(1.0), causticTint(p), inWater)); return colour; }
      return colour + throughput * tiles(p) * floorLight(p, inWater);
    }
    if (p.y >= F.tankMax.y - 1e-4) { leave(p, direction, throughput); return colour; }
    if (diorama()) {
      if (!inWater) { leave(p + direction * 1e-4, direction, throughput); return colour; }
      var inward = -faceNormal(p, F.tankMin.xyz, F.tankMax.xyz);
      if (dot(inward, direction) > 0.0) { inward = -inward; }
      let refracted = refract(direction, inward, WATER_IOR);
      if (dot(refracted, refracted) < 1e-8) { direction = reflect(direction, inward); origin = p + direction * nudge; skipped = nudge; continue; }
      let f = interfaceFresnel(dot(-direction, inward), WATER_IOR, 1.0);
      let mirror = reflect(direction, inward);
      colour += partialReflection(p + mirror * nudge, mirror, throughput, f, true);
      leave(p + refracted * 1e-4, normalize(refracted), throughput * (1.0 - f)); return colour;
    }
    let pane = throughPane(p, direction, F.tankMin.xyz, F.tankMax.xyz, n1Of(inWater), 1.0, 0.0);
    // Total internal reflection: stay in this medium and trace the tank, as in the spherical bowl.
    if (pane.reflectance >= 1.0) { direction = pane.reflection; origin = p + direction * 1e-4; continue; }
    if (frameAtPoint(pane.origin)) { return colour + leaveByEdge(pane.origin, direction, throughput, -faceNormal(pane.origin, outerLo(), outerHi())); }
    colour += partialReflection(p + pane.reflection * 1e-4, pane.reflection, throughput, pane.reflectance, inWater);
    leave(pane.origin, pane.direction, throughput * (1.0 - pane.reflectance)); return colour;
  }
  return colour + throughput * environmentRadiance(direction);
}
fn traceOilInterior(start: vec3f, direction: vec3f, inWater: bool) -> vec3f {
  var colour = vec3f(0.0);
  mirrored = TankRay(start, direction, vec3f(1.0), inWater);
  for (branch = 0u; branch < 2u; branch++) {
    let ray = mirrored;
    mirrored.weight = vec3f(0.0);
    if (all(ray.weight <= vec3f(0.0))) { break; }
    colour += oilTankRay(ray);
  }
  branch = 0u;
  return colour;
}
fn oilTankRay(ray: TankRay) -> vec3f {
  var origin = ray.origin;
  var direction = ray.direction;
  var inWater = ray.inWater;
  var colour = vec3f(0.0);
  var throughput = ray.weight;
  let nudge = 0.6 * F.volumeMin.w;
  var path = 0.0; var left = F.eye.xyz;
  var skipped = select(0.0, nudge, branch == 1u);
  if (inWater) { meetWater(origin); }
  for (var event = 0; event < 8; event++) {
    path += distance(left, origin); left = origin;
    let box = boxHit(origin, direction, F.tankMin.xyz, F.tankMax.xyz);
    let body = bodyBeyond(origin, direction, skipped);
    let nozzle = nozzleHit(origin, direction);
    let plate = solidHit(origin, direction);
    let tap = tapAhead; tapAhead = 1e9;
    var limit = max(0.0, min(min(box.y, tap), min(body.x, min(nozzle, plate))));
    if (body.x < 0.0) { limit = max(body.x, -skipped); }
    var oilDistance = -1.0;
    if (inWater && limit >= 0.0) { oilDistance = oilCrossing(origin, direction, limit); }
    // Truncate the existing density march at the material boundary. Each liquid cell is still visited only once.
    var t = -1.0;
    if (limit >= 0.0) { t = marchOilSurface(origin, direction, select(limit, oilDistance, oilDistance >= 0.0), inWater); }
    let phaseBoundary = oilDistance >= 0.0 && t < 0.0;
    if (phaseBoundary) { t = oilDistance; }
    let travelled = select(max(limit, 0.0), t, t >= 0.0);
    skipped = 0.0;
    if (inWater) {
      var transmission = exp(-F.absorb.rgb * travelled);
      if (USES_LIQUIDS && (F.dyeDims.w > 0.5 || F.materialDims.w > 0.5)) { transmission = exp(-opticalDepth(origin, direction, travelled)); }
      if (lightOn()) { colour += throughput * lightAlong(origin, direction, travelled, transmission); }
      else { colour += throughput * F.scatter.rgb * F.scatter.w * (1.0 - transmission.g); }
      if (jetCount() > 0u) { colour += throughput * jetLight(origin, direction, travelled); }
      if (glowing()) { colour += throughput * glowAlong(origin, direction, travelled, transmission); }
      throughput *= transmission;
    } else if (jetCount() > 0u) { colour += throughput * jetThreads(origin, direction, travelled); }
    if (t >= 0.0) {
      let p = origin + direction * t;
      if (phaseBoundary) {
        var normal = oilNormal(p); if (dot(direction, normal) > 0.0) { normal = -normal; }
        let inOil = oilAt(origin); let n1 = select(WATER_IOR, OIL_IOR, inOil); let n2 = select(OIL_IOR, WATER_IOR, inOil);
        let bent = refract(direction, normal, n1 / n2);
        if (dot(bent, bent) < 1e-8) {
          direction = reflect(direction, normal); origin = p + direction * (0.1 * nudge); continue;
        }
        let r = interfaceFresnel(dot(-direction, normal), n1, n2);
        colour += throughput * r * environmentRadiance(reflect(direction, normal)); throughput *= 1.0 - r;
        direction = normalize(bent); origin = p + direction * (0.1 * nudge); continue;
      }
      let outward = rippledNormal(p, waterNormal(p));
      meetWater(p);
      let facing = select(outward, -outward, inWater);
      let ior = phaseIor(p - outward * nudge);
      let n1 = select(1.0, ior, inWater);
      let n2 = select(ior, 1.0, inWater);
      let refracted = refract(direction, facing, n1 / n2);
      if (dot(refracted, refracted) < 1e-8) { direction = reflect(direction, facing); origin = p + direction * nudge; skipped = nudge; continue; }
      let fresnel = interfaceFresnel(dot(-direction, facing), n1, n2);
      if (!inWater) { colour += throughput * (fresnel * F.styleWater.x * surfaceReflection(p, direction, facing) + surfaceSpecular(p, -direction, facing)); }
      else { let mirror = reflect(direction, facing); colour += partialReflection(p + mirror * nudge, mirror, throughput, fresnel, true); }
      throughput *= 1.0 - fresnel;
      direction = normalize(refracted);
      inWater = !inWater;
      origin = p + direction * nudge; skipped = nudge;
      continue;
    }
    if (tap <= limit) { return colour + throughput * tapSeen; }
    let p = origin + direction * limit;
    if (plate <= min(body.x, nozzle) && plate <= box.y + 1e-4) {
      // A glass wall of the desk aquarium is crossed, not shaded: the ray continues on its other side.
      let glass = insideObstacle(p, 1e-3);
      if (glass >= 0 && obstacleGlass(u32(glass))) {
        let pane = throughGlassObstacle(u32(glass), p, direction, inWater);
        colour += throughput * pane.reflected; throughput *= pane.transmittance;
        origin = pane.origin; direction = pane.direction; inWater = pane.inWater;
        if (all(throughput < vec3f(1e-3))) { return colour; }
        if (inWater) { meetWater(origin); }
        continue;
      }
      reachOpaque(path + limit);
      return colour + throughput * shadeSolid(p, direction, inWater);
    }
    if (nozzle < body.x && nozzle <= box.y + 1e-4) { reachOpaque(path + limit); return colour + throughput * shadeNozzle(p, direction); }
    if (body.y >= 0.0 && body.x <= box.y) {
      reachOpaque(path + limit);
      if (bodyLookOf(u32(body.y)).transmission > 0.5) {
        let trans = throughBody(u32(body.y), p, direction, inWater);
        colour += throughput * trans.reflected;
        if (trans.mirror.w > 0.0) { colour += partialReflection(p + trans.mirror.xyz * 1e-4, trans.mirror.xyz, throughput, trans.mirror.w, true); }
        throughput *= trans.transmittance;
        if (all(throughput == vec3f(0.0))) { return colour; }
        origin = trans.origin; direction = trans.direction; inWater = trans.inWater;
        if (inWater) { meetWater(origin); }
        continue;
      }
      return colour + throughput * shadeBody(u32(body.y), p, direction, inWater);
    }
    if (p.y <= F.tankMin.y + 1e-4) {
      reachOpaque(path + limit);
      // On the desk the floor is the table itself, under the water spilled on it.
      if (deskFloor()) { leave(p - vec3f(0.0, 1e-4, 0.0), direction, throughput * select(vec3f(1.0), causticTint(p), inWater)); return colour; }
      return colour + throughput * tiles(p) * floorLight(p, inWater);
    }
    if (p.y >= F.tankMax.y - 1e-4) { leave(p, direction, throughput); return colour; }
    if (diorama()) {
      if (!inWater) { leave(p + direction * 1e-4, direction, throughput); return colour; }
      var inward = -faceNormal(p, F.tankMin.xyz, F.tankMax.xyz);
      if (dot(inward, direction) > 0.0) { inward = -inward; }
      let ior = phaseIor(p - direction * nudge);
      let refracted = refract(direction, inward, ior);
      if (dot(refracted, refracted) < 1e-8) { direction = reflect(direction, inward); origin = p + direction * nudge; skipped = nudge; continue; }
      let f = interfaceFresnel(dot(-direction, inward), ior, 1.0);
      let mirror = reflect(direction, inward);
      colour += partialReflection(p + mirror * nudge, mirror, throughput, f, true);
      leave(p + refracted * 1e-4, normalize(refracted), throughput * (1.0 - f)); return colour;
    }
    let pane = throughPane(p, direction, F.tankMin.xyz, F.tankMax.xyz, select(1.0, phaseIor(p - direction * nudge), inWater), 1.0, 0.0);
    // Total internal reflection: stay in this medium and trace the tank, as in the spherical bowl.
    if (pane.reflectance >= 1.0) { direction = pane.reflection; origin = p + direction * 1e-4; continue; }
    if (frameAtPoint(pane.origin)) { return colour + leaveByEdge(pane.origin, direction, throughput, -faceNormal(pane.origin, outerLo(), outerHi())); }
    colour += partialReflection(p + pane.reflection * 1e-4, pane.reflection, throughput, pane.reflectance, inWater);
    leave(pane.origin, pane.direction, throughput * (1.0 - pane.reflectance)); return colour;
  }
  return colour + throughput * environmentRadiance(direction);
}
fn n1Of(inWater: bool) -> f32 { return select(1.0, WATER_IOR, inWater); }
struct JetApproach { dist: f32, time: f32, rayT: f32, point: vec3f, tangent: vec3f }
// Light in a Colladon jet is guided by total internal reflection against air: once the stream enters the bulk pool,
// surrounding water breaks confinement so the glow dissipates at the surface instead of marching to the tank floor.
fn jetAirConfined(q: vec3f, tangent: vec3f, r: f32) -> f32 {
  let probe = max(2.2 * r, 1.8 * F.volumeMin.w);
  let refAxis = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), abs(tangent.z) > 0.8);
  let p1 = normalize(cross(tangent, refAxis));
  let p2 = cross(tangent, p1);
  let surround = 0.25 * (density(q + p1 * probe) + density(q - p1 * probe) + density(q + p2 * probe) + density(q - p2 * probe));
  return 1.0 - smoothstep(0.26, 0.58, surround);
}
fn curvedJetApproach(j: u32, origin: vec3f, direction: vec3f, travelled: f32) -> JetApproach {
  var bestSquared = 1e18; var bestTime = 0.0; var bestRayT = 0.0;
  var bestPoint = F.jets[2u * j].xyz; var bestTangent = vec3f(0.0, -1.0, 0.0);
  let radius = F.jets[2u * j].w;
  for (var i = 0u; i < 24u; i++) {
    let a = J.points[j * 25u + i]; let b = J.points[j * 25u + i + 1u]; let edge = b.xyz - a.xyz;
    let e2 = dot(edge, edge); if (e2 < 1e-12) { continue; }
    let centre = 0.5 * (a.xyz + b.xyz);
    let separation = centre - (origin + direction * clamp(dot(centre - origin, direction), 0.0, travelled));
    if (dot(separation, separation) > 0.5 * e2 + 18.0 * radius * radius) { continue; }
    let along = dot(edge, direction); let offset = a.xyz - origin;
    var t = clamp((along * dot(direction, offset) - dot(edge, offset)) / max(e2 - along * along, 1e-12), 0.0, 1.0);
    var rayT = clamp(dot(a.xyz + t * edge - origin, direction), 0.0, travelled);
    t = clamp(dot(origin + rayT * direction - a.xyz, edge) / e2, 0.0, 1.0);
    let q = a.xyz + t * edge;
    rayT = clamp(dot(q - origin, direction), 0.0, travelled);
    let delta = q - (origin + rayT * direction); let d2 = dot(delta, delta);
    if (d2 < bestSquared) { bestSquared = d2; bestTime = mix(a.w, b.w, t); bestRayT = rayT; bestPoint = q; bestTangent = edge * inverseSqrt(e2); }
  }
  return JetApproach(sqrt(bestSquared), bestTime, bestRayT, bestPoint, bestTangent);
}
fn jetApproach(j: u32, origin: vec3f, direction: vec3f, travelled: f32) -> JetApproach {
  if (F.gravity.w > 0.0) { return curvedJetApproach(j, origin, direction, travelled); }
  let v = F.jets[2u * j + 1u].xyz; let g = F.gravity.xyz; let n = F.jets[2u * j].xyz;
  var best = 1e9; var bestT = 0.0;
  for (var i = 0u; i <= 24u; i++) {
    let t = f32(i) * 0.05;
    let q = n + v * t + 0.5 * g * t * t;
    if (q.y < F.tankMin.y) { break; }
    let d = distance(q, origin + direction * clamp(dot(q - origin, direction), 0.0, travelled));
    if (d < best) { best = d; bestT = t; }
  }
  var lo = max(bestT - 0.05, 0.0); var hi = bestT + 0.05;
  for (var k = 0u; k < 8u; k++) {
    let m1 = mix(lo, hi, 0.382); let m2 = mix(lo, hi, 0.618);
    let q1 = n + v * m1 + 0.5 * g * m1 * m1; let q2 = n + v * m2 + 0.5 * g * m2 * m2;
    let d1 = distance(q1, origin + direction * clamp(dot(q1 - origin, direction), 0.0, travelled));
    let d2 = distance(q2, origin + direction * clamp(dot(q2 - origin, direction), 0.0, travelled));
    if (d1 < d2) { hi = m2; } else { lo = m1; }
  }
  let t = 0.5 * (lo + hi);
  let q = n + v * t + 0.5 * g * t * t;
  let rayT = clamp(dot(q - origin, direction), 0.0, travelled);
  let d = distance(q, origin + direction * rayT);
  let vel = v + g * t;
  let vel2 = dot(vel, vel);
  let tangent = select(vec3f(0.0, -1.0, 0.0), vel * inverseSqrt(vel2), vel2 > 1e-8);
  return JetApproach(d, t, rayT, q, tangent);
}
// In-scattered glow of the guided light along a water segment: continuous analytic chord through the air-confined jet
// (no discrete ray-sample slicing or phantom underwater discs in the pool).
fn jetLight(origin: vec3f, direction: vec3f, travelled: f32) -> vec3f {
  var glow = 0.0;
  for (var j = 0u; j < jetCount(); j++) {
    if (!jetNear(j, origin, direction, travelled)) { continue; }
    let r = F.jets[2u * j].w;
    if (r <= 0.0) { continue; }
    let hit = jetApproach(j, origin, direction, travelled);
    let outer = 1.4 * r;
    if (hit.dist >= outer) { continue; }
    let confined = jetAirConfined(hit.point, hit.tangent, r);
    if (confined <= 0.001) { continue; }
    let sinTheta = max(length(direction - hit.tangent * dot(direction, hit.tangent)), 0.25);
    let halfChord = sqrt(max(outer * outer - hit.dist * hit.dist, 0.0)) / sinTheta;
    let chord = max(min(hit.rayT + halfChord, travelled) - max(hit.rayT - halfChord, 0.0), 0.0);
    let inside = 1.0 - smoothstep(0.6 * r, outer, hit.dist);
    glow += inside * confined * exp(-hit.time * 1.5) * F.jets[2u * j + 1u].w * chord;
  }
  return vec3f(1.0, 0.95, 0.8) * glow * 60.0;
}
// P10: several jets at once. Their arcs are searched on flight times up to JET_FLIGHT_SECONDS; a segment far from the
// box of an arc (enlarged by three jet radii) skips that jet, so four jets cost little more than one where they are not.
const JET_FLIGHT_SECONDS = 1.2;
fn jetBoxLo(j: u32) -> vec3f {
  if (F.gravity.w > 0.0) { return J.bounds[2u * j].xyz; }
  let n = F.jets[2u * j].xyz; let v = F.jets[2u * j + 1u].xyz; let g = F.gravity.xyz; let T = JET_FLIGHT_SECONDS;
  let end = n + v * T + 0.5 * g * T * T;
  // Per axis, the arc's extreme lies at an end or at its vertex t = -v / g, when that falls inside the flight.
  let tv = clamp(select(vec3f(0.0), -v / select(g, vec3f(1.0), abs(g) <= vec3f(1e-6)), abs(g) > vec3f(1e-6)), vec3f(0.0), vec3f(T));
  let vertex = n + v * tv + 0.5 * g * tv * tv;
  return max(min(min(n, end), vertex), F.tankMin.xyz) - vec3f(3.0 * F.jets[2u * j].w);
}
fn jetBoxHi(j: u32) -> vec3f {
  if (F.gravity.w > 0.0) { return J.bounds[2u * j + 1u].xyz; }
  let n = F.jets[2u * j].xyz; let v = F.jets[2u * j + 1u].xyz; let g = F.gravity.xyz; let T = JET_FLIGHT_SECONDS;
  let end = n + v * T + 0.5 * g * T * T;
  let tv = clamp(select(vec3f(0.0), -v / select(g, vec3f(1.0), abs(g) <= vec3f(1e-6)), abs(g) > vec3f(1e-6)), vec3f(0.0), vec3f(T));
  let vertex = n + v * tv + 0.5 * g * tv * tv;
  return min(max(max(n, end), vertex), F.tankMax.xyz) + vec3f(3.0 * F.jets[2u * j].w);
}
fn jetNear(j: u32, origin: vec3f, direction: vec3f, travelled: f32) -> bool {
  let span = boxHit(origin, direction, jetBoxLo(j), jetBoxHi(j));
  return span.y >= max(span.x, 0.0) && span.x <= travelled;
}
fn jetThreads(origin: vec3f, direction: vec3f, travelled: f32) -> vec3f {
  var colour = vec3f(0.0);
  for (var j = 0u; j < jetCount(); j++) {
    if (jetNear(j, origin, direction, travelled)) { colour += jetThread(j, origin, direction, travelled); }
  }
  return colour;
}

// The jet in the air is thinner than the density volume resolves (about two cells): the lit thread is drawn from the
// parabola itself. Nearest approach between the ray's air span and the parabola (or curved jet path), fading out once
// the stream enters bulk water so no glow leaks below the surface.
fn jetThread(j: u32, origin: vec3f, direction: vec3f, travelled: f32) -> vec3f {
  let r = F.jets[2u * j].w;
  if (r <= 0.0) { return vec3f(0.0); }
  let hit = jetApproach(j, origin, direction, travelled);
  if (hit.dist >= 3.0 * r) { return vec3f(0.0); }
  let confined = jetAirConfined(hit.point, hit.tangent, r);
  if (confined <= 0.001) { return vec3f(0.0); }
  let water = min(1.0, density(hit.point) / F.volumeDims.w); // only where the jet's water has arrived
  let core = 1.0 - smoothstep(0.4 * r, 1.0 * r, hit.dist);   // the water thread, lit from inside
  let halo = 1.0 - smoothstep(r, 3.0 * r, hit.dist);         // light leaking at the thread's breaks
  return vec3f(1.0, 0.9, 0.7) * (core * 0.9 + halo * 0.05) * water * confined * exp(-hit.time * 1.5) * F.jets[2u * j + 1u].w;
}
fn curvedJetGlow(j: u32, p: vec3f) -> f32 {
  if (any(p < J.bounds[2u * j].xyz) || any(p > J.bounds[2u * j + 1u].xyz)) { return 0.0; }
  var bestSquared = 1e18; var bestTime = 0.0;
  for (var i = 0u; i < 24u; i++) {
    let a = J.points[j * 25u + i]; let b = J.points[j * 25u + i + 1u]; let edge = b.xyz - a.xyz;
    let t = clamp(dot(p - a.xyz, edge) / max(dot(edge, edge), 1e-12), 0.0, 1.0);
    let delta = p - (a.xyz + t * edge); let d2 = dot(delta, delta);
    if (d2 < bestSquared) { bestSquared = d2; bestTime = mix(a.w, b.w, t); }
  }
  let best = sqrt(bestSquared);
  let r = F.jets[2u * j].w;
  return (1.0 - smoothstep(0.6 * r, 1.4 * r, best)) * exp(-bestTime * 1.5) * F.jets[2u * j + 1u].w;
}

// P6 ink: subtractive pigments. Absorption per metre at full concentration (visual choice, no measured ink): each
// pigment removes mostly its complementary channel. Salt is tinted by its own pigment in the scene, not here.
const INK_CYAN = vec3f(28.0, 4.0, 1.0);
const INK_MAGENTA = vec3f(3.5, 28.0, 5.0);
const INK_YELLOW = vec3f(0.8, 3.0, 28.0);
// Where the water seen at p is in the solver's grid, a little later (particleAt); only for passes that have the volume.
fn solverLater(p: vec3f) -> vec3f {
  if (F.tapFlags.y <= 0.0) { return p; }
  return p + fluidVelocity(p) * F.tapFlags.y;
}
fn dyeAt(p: vec3f) -> vec4f {
  let uvw = (p - F.dyeOrigin.xyz) / (F.dyeOrigin.w * F.dyeDims.xyz);
  return textureSampleLevel(dye, clampSampler, uvw, 0.0);
}
// P7 liquids as absorption per metre at full fraction (visual choices from their look, not spectrophotometry):
// sunflower oil is a clear yellow, honey a deep amber; salt water is colourless (its scene dye shows it).
const OIL_ABSORB = vec3f(0.6, 1.6, 7.0);
const HONEY_ABSORB = vec3f(2.0, 9.0, 24.0);
fn materialsAt(p: vec3f) -> vec4f {
  let uvw = (p - F.dyeOrigin.xyz) / (F.dyeOrigin.w * F.materialDims.xyz);
  return textureSampleLevel(materials, clampSampler, uvw, 0.0);
}
// P8 Colladon: light guided in the jet by total internal reflection. The jet is the parabola from the nozzle under
// gravity; a water point within the jet radius of it scatters the light that entered at the nozzle, attenuated along the
// arc (the glow fades as the beam leaks at the jet's breaks). The nearest parabola point is found by a short search on the
// flight time t: p(t) = nozzle + v t + g t² / 2.
fn jetGlow(p: vec3f) -> f32 {
  var glow = 0.0;
  for (var j = 0u; j < jetCount(); j++) {
    if (all(p >= jetBoxLo(j)) && all(p <= jetBoxHi(j))) { glow += jetGlowOf(j, p); }
  }
  return glow;
}
fn jetGlowOf(j: u32, p: vec3f) -> f32 {
  if (F.gravity.w > 0.0) { return curvedJetGlow(j, p); }
  let v = F.jets[2u * j + 1u].xyz; let g = F.gravity.xyz; let n = F.jets[2u * j].xyz; let r = F.jets[2u * j].w;
  if (r <= 0.0) { return 0.0; }
  var best = 1e9; var bestT = 0.0;
  for (var i = 0u; i <= 24u; i++) {
    let t = f32(i) * 0.05;
    let q = n + v * t + 0.5 * g * t * t;
    let d = distance(p, q);
    if (d < best) { best = d; bestT = t; }
  }
  // Refine between the neighbouring samples.
  var lo = max(bestT - 0.05, 0.0); var hi = bestT + 0.05;
  for (var k = 0u; k < 8u; k++) {
    let m1 = mix(lo, hi, 0.382); let m2 = mix(lo, hi, 0.618);
    let d1 = distance(p, n + v * m1 + 0.5 * g * m1 * m1); let d2 = distance(p, n + v * m2 + 0.5 * g * m2 * m2);
    if (d1 < d2) { hi = m2; } else { lo = m1; }
  }
  let t = 0.5 * (lo + hi);
  let d = distance(p, n + v * t + 0.5 * g * t * t);
  let inside = 1.0 - smoothstep(0.6 * r, 1.4 * r, d);
  return inside * exp(-t * 1.5) * F.jets[2u * j + 1u].w;
}
// Optical depth of a water segment: water absorption plus the pigments and liquids met along it (midpoint samples,
// one per cell).
fn opticalDepth(origin: vec3f, direction: vec3f, travelled: f32) -> vec3f {
  let step = F.dyeOrigin.w;
  let count = clamp(u32(ceil(travelled / step)), 1u, 64u);
  let ds = travelled / f32(count);
  var depth = F.absorb.rgb * travelled;
  for (var i = 0u; i < count; i++) {
    let p = origin + direction * (f32(i) + 0.5) * ds;
    if (USES_LIQUIDS && F.dyeDims.w > 0.5) {
      let c = dyeAt(solverLater(p));
      depth += (INK_CYAN * c.r + INK_MAGENTA * c.g + INK_YELLOW * c.b) * ds;
    }
    if (USES_LIQUIDS && F.materialDims.w > 0.5) {
      let m = materialsAt(solverLater(p));
      depth += (OIL_ABSORB * m.r + HONEY_ABSORB * m.g) * ds;
    }
  }
  return depth;
}


@vertex
fn fullscreenVs(@builtin(vertex_index) v: u32) -> @builtin(position) vec4f {
  var points = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(points[v], 0.0, 1.0);
}

// Depth target: x = distance to the first opaque thing (a body, the floor, the table, the tap), y = distance to the
// first water the camera ray meets (a surface from the air, or the glass when the ray enters water through a pane);
// 1e6 for none. Spray, drops and foam hide behind the water in front of them, as the composite has drawn it.
struct CompositeOut { @location(0) colour: vec4f, @location(1) depth: vec2f }
var<private> firstWater: f32 = 1e6;
fn meetWater(p: vec3f) {
  let d = distance(F.eye.xyz, p);
  if (d > 1e-3) { firstWater = min(firstWater, d); } // an eye in the water meets the surface it looks up at, not itself
}
// From inside the tank nothing hides behind the water, so none is given; the bubble raft alone, which paints its foam on the
// surface, needs it there too, and gets it below zero.
fn waterDepthOut() -> f32 {
  if (!eyeInTank()) { return firstWater; }
  return select(1e6, -firstWater, F.nozzleFlange.z > 1.5 && firstWater < 1e5);
}
// The first opaque thing behind the water, along the bent ray where sprites follow it too (bends).
fn opaqueOut(straight: f32) -> f32 {
  if (!bends() || firstWater > 1e5 || firstWater >= bentOpaque) { return straight; }
  return bentOpaque;
}
fn waterMet(depths: vec2f) -> vec2f { return vec2f(depths.x, select(depths.y, 1e6, depths.y < 0.0)); }
// Distance along the camera ray to the first thing a sprite cannot be seen through: a body, the tank floor, the table.
fn opaqueDepth(eye: vec3f, direction: vec3f) -> f32 {
  var depth = min(min(min(bodyHit(eye, direction).x, nozzleHit(eye, direction)), min(solidHit(eye, direction), lampHit(eye, direction))), 1e6);
  if (direction.y < -1e-4) {
    let floor = (F.tankMin.y - eye.y) / direction.y;
    let p = eye + direction * floor;
    if (!bowl() && !vessel() && floor > 0.0 && all(p.xz >= F.tankMin.xz) && all(p.xz <= F.tankMax.xz)) { depth = min(depth, floor); }
  }
  let worldEye = toWorldPoint(eye); let worldDirection = toWorldDir(direction);
  if (worldDirection.y < -1e-4) {
    let table = (F.tankMin.y - baseThickness() - worldEye.y) / worldDirection.y;
    if (table > 0.0) { depth = min(depth, table); }
  }
  return depth;
}
@fragment
fn compositeFs(@builtin(position) fragment: vec4f) -> CompositeOut {
  var depthOut = opaqueDepth(F.eye.xyz, cameraDirection(fragment.xy));
  if (F.tapFlags.x > 0.5) { depthOut = min(depthOut, textureLoad(tapDepth, vec2i(fragment.xy), 0).x); } // sprites hide behind the tap
  plainSide = fragment.x < F.inspect.y;
  let colour = compositeColour(fragment);
  return CompositeOut(colour, vec2f(opaqueOut(depthOut), waterDepthOut()));
}
fn cameraDirection(pixel: vec2f) -> vec3f {
  let ndc = vec2f(pixel.x * F.viewport.z * 2.0 - 1.0, 1.0 - pixel.y * F.viewport.w * 2.0);
  let farWorld = F.invView * (F.invProj * vec4f(ndc, 1.0, 1.0));
  return normalize(farWorld.xyz / farWorld.w - F.eye.xyz);
}
// Where the camera ray enters the tank's interior, and what it gathered before: the interior is traced once per pixel
// (a second call site of the tracer would double the composite's code). An edge seen from outside lets the interior
// through when the ray goes on into it.
struct Entry { colour: vec3f, weight: f32, origin: vec3f, direction: vec3f, inWater: bool, traced: bool, edge: bool, normal: vec3f }
fn cameraEntry(fragment: vec4f, oil: bool) -> Entry {
  let ndc = vec2f(fragment.x * F.viewport.z * 2.0 - 1.0, 1.0 - fragment.y * F.viewport.w * 2.0);
  let farWorld = F.invView * (F.invProj * vec4f(ndc, 1.0, 1.0));
  let direction = normalize(farWorld.xyz / farWorld.w - F.eye.xyz);
  let eye = F.eye.xyz;
  var entry = Entry(vec3f(0.0), 1.0, eye, direction, false, false, false, vec3f(0.0));
  if (bowl()) {
    let centre = bowlCentre(); let radius = bowlRadius();
    if (distance(eye, centre) < radius) { entry.inWater = wet(eye); entry.traced = true; return entry; }
    if (diorama()) {
      let inner = sphereHit(eye, direction, centre, radius);
      if (!(inner.x > 0.0 && inner.x < inner.y)) { leave(eye, direction, vec3f(1.0)); return entry; }
      let point = eye + direction * inner.x;
      let water = wet(point + direction * 0.25 * F.volumeMin.w);
      if (!water) { entry.origin = point + direction * 1e-4; entry.traced = true; return entry; }
      let normal = normalize(point - centre);
      let refracted = refract(direction, normal, 1.0 / WATER_IOR);
      let f = interfaceFresnel(dot(-direction, normal), 1.0, WATER_IOR);
      entry.colour = f * environmentRadiance(reflect(direction, normal));
      entry.weight = 1.0 - f;
      entry.origin = point + refracted * 1e-4; entry.direction = normalize(refracted); entry.inWater = true; entry.traced = true;
      return entry;
    }
    let outer = sphereHit(eye, direction, centre, radius + F.tankMin.w);
    if (!(outer.x > 0.0 && outer.x < outer.y)) { leave(eye, direction, vec3f(1.0)); return entry; }
    let point = eye + direction * outer.x;
    let normal = normalize(point - centre);
    // The medium behind the glass where the ray comes out of it decides air-glass-air or air-glass-water.
    let dry = throughShell(point, direction, normal, 1.0, 1.0);
    let water = wet(dry.origin + dry.direction * 0.25 * F.volumeMin.w);
    let shell = throughShell(point, direction, normal, 1.0, n1Of(water));
    entry.colour = glassMirror(point, shell.reflection, shell.reflectance);
    entry.weight = 1.0 - shell.reflectance;
    // A grazing ray leaves the shell without entering the bowl: it sees the room through the glass rim.
    if (distance(shell.origin, centre) >= radius) {
      leave(point + direction * (outer.y - outer.x + 1e-4), direction, vec3f(entry.weight * exp(-GLASS_EDGE_ABSORB * 0.02)));
      return entry;
    }
    entry.origin = shell.origin; entry.direction = shell.direction; entry.inWater = water; entry.traced = shell.reflectance < 1.0;
    return entry;
  }
  if (vessel()) { return vesselEntry(fragment, entry); }
  // P6: the eye inside the tank (diving): the interior trace starts at the eye, in water or in the air above it.
  if (all(eye > F.tankMin.xyz) && all(eye < F.tankMax.xyz)) { entry.inWater = wet(eye); entry.traced = true; return entry; }
  if (diorama()) {
    let inner = boxHit(eye, direction, F.tankMin.xyz, F.tankMax.xyz);
    if (F.tapFlags.x > 0.5) {
      let tapAt = textureLoad(tapDepth, vec2i(fragment.xy), 0).x;
      let first = select(opaqueDepth(eye, direction), inner.x, inner.x > 0.0 && inner.x < inner.y);
      if (tapAt < first) { entry.colour = textureLoad(tapColour, vec2i(fragment.xy), 0).rgb; return entry; }
    }
    if (!(inner.x > 0.0 && inner.x < inner.y)) { leave(eye, direction, vec3f(1.0)); return entry; }
    let point = eye + direction * inner.x;
    let flat = faceNormal(point, F.tankMin.xyz, F.tankMax.xyz);
    if (flat.y > 0.5) { entry.origin = point + direction * 1e-4; entry.traced = true; return entry; }
    let water = wetAtGlass(point + direction * 0.25 * F.volumeMin.w);
    if (!water) { entry.origin = point + direction * 1e-4; entry.traced = true; return entry; }
    var normal = flat;
    if (dot(normal, direction) > 0.0) { normal = -normal; }
    let ior = select(WATER_IOR, phaseIor(point + direction * 0.25 * F.volumeMin.w), oil);
    let refracted = refract(direction, normal, 1.0 / ior);
    let f = interfaceFresnel(dot(-direction, normal), 1.0, ior);
    entry.colour = f * environmentRadiance(reflect(direction, normal));
    entry.weight = 1.0 - f;
    entry.origin = point + refracted * 1e-4; entry.direction = normalize(refracted); entry.inWater = true; entry.traced = true;
    return entry;
  }
  let outer = boxHit(eye, direction, outerLo(), outerHi());
  if (F.tapFlags.x > 0.5) {
    let tapAt = textureLoad(tapDepth, vec2i(fragment.xy), 0).x;
    let first = select(opaqueDepth(eye, direction), outer.x, outer.x > 0.0 && outer.x < outer.y);
    if (tapAt < first) { entry.colour = textureLoad(tapColour, vec2i(fragment.xy), 0).rgb; return entry; }
  }
  if (!(outer.x > 0.0 && outer.x < outer.y)) { leave(eye, direction, vec3f(1.0)); return entry; }
  let lamp = lampHit(eye, direction);
  if (lamp < outer.x) { entry.colour = shadeLamp(eye, direction, lamp); return entry; }
  let point = eye + direction * outer.x;
  let flat = faceNormal(point, outerLo(), outerHi());
  if (frameAtPoint(point)) {
    let inner = boxHit(point, direction, F.tankMin.xyz, F.tankMax.xyz);
    if (inner.y <= max(inner.x, 0.0)) { entry.colour = leaveByEdge(point, direction, vec3f(1.0), flat); return entry; }
    entry.origin = point + direction * (max(inner.x, 0.0) + 1e-4); entry.inWater = wetAtGlass(entry.origin);
    entry.traced = true; entry.edge = true; entry.normal = flat;
    return entry;
  }
  if (abs(flat.y) < 0.5) {
    // Front pane: the medium at the ray's actual exit from the glass decides air-glass-air or air-glass-water.
    let dry = throughPane(point, direction, outerLo(), outerHi(), 1.0, 1.0, F.glass.z);
    let water = wetAtGlass(dry.origin + dry.direction * 0.25 * F.volumeMin.w);
    var ior = n1Of(water);
    if (oil && water) { ior = phaseIor(dry.origin + dry.direction * 0.25 * F.volumeMin.w); }
    let pane = throughPane(point, direction, outerLo(), outerHi(), 1.0, ior, F.glass.z);
    entry.colour = glassMirror(point, pane.reflection, pane.reflectance);
    entry.weight = 1.0 - pane.reflectance;
    // O3: the level marks are enamel on the glass, in front of whatever the pane lets through.
    let mark = levelMarkCoverage(point, flat);
    entry.colour = mix(entry.colour, vec3f(0.018, 0.022, 0.026), mark);
    entry.weight *= 1.0 - mark; leavingWeight[2] *= 1.0 - mark;
    entry.origin = pane.origin; entry.direction = pane.direction; entry.inWater = water; entry.traced = pane.reflectance < 1.0;
    if (!water && entry.traced) { entry = wetGlassEntry(entry, point, flat); }
    return entry;
  }
  if (flat.y > 0.5) {
    entry.origin = eye + direction * max(boxHit(eye, direction, F.tankMin.xyz, F.tankMax.xyz).x, outer.x) + direction * 1e-4;
    entry.traced = true;
    return entry;
  }
  leave(eye, direction, vec3f(1.0));
  return entry;
}
// Le verre d'eau: a ray in the thick clear foot of a drinking glass, sent back and forth between the table's side and the
// water's until it comes out: by its side (0), into the vessel (1) or down on the table (2). A thin film of air lies under
// the foot, so that seen from the side it is a mirror; its lower edge is rounded.
fn thickFoot() -> bool { return F.frameColour.w > 3.0 * F.tankMin.w; }
const HEEL = 0.0035; // m, radius of that edge
struct FootRay { origin: vec3f, direction: vec3f, path: f32, into: u32 }
fn footSide(p: vec3f) -> vec3f {
  let off = p.xz - bowlCentre().xz; let radial = vec3f(off.x, 0.0, off.y) / max(length(off), 1e-6);
  let down = clamp((HEEL - (p.y - F.tankMin.y + baseThickness())) / HEEL, 0.0, 0.94);
  return radial * sqrt(1.0 - down * down) - vec3f(0.0, down, 0.0);
}
fn acrossFoot(start: vec3f, inGlass: vec3f) -> FootRay {
  var p = start; var d = inGlass; var path = 0.0;
  let bottom = F.tankMin.y - baseThickness();
  for (var i = 0; i < 6; i++) {
    let side = max(vesselHit(p, d, bowlRadius() + F.tankMin.w, -1e3, 1e3).y, 0.0);
    let face = select(select(1e9, (bottom - p.y) / d.y, d.y < -1e-5), (F.tankMin.y - p.y) / d.y, d.y > 1e-5);
    let step = min(side, max(face, 0.0));
    p += d * step; path += step;
    if (side <= face) {
      let n = -footSide(p); let out = refract(d, n, F.glass.x);
      if (dot(out, out) > 1e-8) { return FootRay(p + out * 1e-4, normalize(out), path, 0u); }
      d = reflect(d, n);
    } else if (d.y < 0.0) {
      let out = refract(d, vec3f(0.0, 1.0, 0.0), F.glass.x);
      if (dot(out, out) > 1e-8) { return FootRay(p, normalize(out), path, 2u); }
      d.y = -d.y;
    } else {
      let out = refract(d, vec3f(0.0, -1.0, 0.0), F.glass.x / n1Of(wet(p + vec3f(0.0, 0.25 * F.volumeMin.w, 0.0))));
      if (insideVessel(p) && dot(out, out) > 1e-8) { return FootRay(p + out * 1e-4, normalize(out), path, 1u); }
      d.y = -d.y;
    }
    p += d * 1e-5;
  }
  return FootRay(p, d, path, 0u);
}
// The wood under the foot, in the light that comes down through the water.
fn underFoot(at: vec3f, direction: vec3f, distance: f32) -> vec3f {
  let above = vec3f(at.x, F.tankMin.y, at.z);
  return sampleTable(toWorldPoint(at), distance, toWorldDir(direction)).albedo * floorLight(above, wet(above + vec3f(0.0, 0.25 * F.volumeMin.w, 0.0)));
}
const CLEAR_GLASS_ABSORB = 0.2 * GLASS_EDGE_ABSORB; // laboratory glass holds less iron than a window pane
// The light the glass takes from the water beside it and gives back at its lip and at its base. A share chosen by eye.
fn glassGlow(p: vec3f, share: f32) -> vec3f {
  if (!lightOn()) { return vec3f(0.0); }
  let middle = bowlCentre().xz; let off = p.xz - middle; let q = middle + off * min(1.0, 0.94 * bowlRadius() / max(length(off), 1e-6));
  return share * innerLight(vec3f(q.x, p.y, q.y), 0.0) / (4.0 * PI);
}
// K4: into the round vessel, by its open top, its lip, its wall or its base.
fn vesselEntry(fragment: vec4f, start: Entry) -> Entry {
  var entry = start; let eye = start.origin; let direction = start.direction;
  if (insideVessel(eye) && eye.y > F.tankMin.y && eye.y < F.tankMax.y) { entry.inWater = wet(eye); entry.traced = true; return entry; }
  let foot = F.tankMin.y - baseThickness();
  let outer = vesselHit(eye, direction, bowlRadius() + F.tankMin.w, foot, F.tankMax.y);
  let met = outer.x > 0.0 && outer.x < outer.y;
  if (F.tapFlags.x > 0.5) {
    let tapAt = textureLoad(tapDepth, vec2i(fragment.xy), 0).x;
    if (tapAt < select(opaqueDepth(eye, direction), outer.x, met)) { entry.colour = textureLoad(tapColour, vec2i(fragment.xy), 0).rgb; return entry; }
  }
  // K5: the water over the rim, when the ray meets some before the glass. Without any, the glass alone is drawn.
  let air = vesselAir(eye, direction); let begin = max(air.x, 0.0);
  if (air.y > begin && (!met || begin <= outer.x)) {
    let first = eye + direction * begin; let water = wet(first);
    if ((water || marchSurface(first, direction, air.y - begin, false) >= 0.0) && lampHit(eye, direction) >= begin) {
      entry.origin = first; entry.inWater = water; entry.traced = true; return entry;
    }
  }
  if (!met) { leave(eye, direction, vec3f(1.0)); return entry; }
  let lamp = lampHit(eye, direction);
  if (lamp < outer.x) { entry.colour = shadeLamp(eye, direction, lamp); return entry; }
  let point = eye + direction * outer.x;
  let face = vesselFace(point, foot, bowlRadius() + F.tankMin.w);
  let middle = bowlCentre().xz; let off = point.xz - middle; let r = length(off); let radial = vec3f(off.x / r, 0.0, off.y / r);
  if (face.y > 0.5) {
    entry.traced = true;
    entry.origin = point + direction * 1e-4;
    if (r <= bowlRadius()) { return entry; } // by the open top
    // The lip, round across the wall's thickness: what lies behind it is the vessel's inside, through the glass.
    let across = clamp((r - bowlRadius()) / F.tankMin.w * 2.0 - 1.0, -0.95, 0.95);
    entry.edge = true; entry.normal = normalize(radial * across + vec3f(0.0, sqrt(1.0 - across * across), 0.0));
    if (dot(entry.normal, direction) > -0.02) { entry.normal = normalize(entry.normal - direction * (dot(entry.normal, direction) + 0.02)); }
    entry.origin = point - radial * (r - bowlRadius() + 1e-3) - vec3f(0.0, 1e-3, 0.0);
    entry.colour = glassGlow(point - vec3f(0.0, 0.3 * (F.tankMax.y - F.tankMin.y), 0.0), 0.6);
    return entry;
  }
  if (point.y < F.tankMin.y) {
    if (thickFoot()) {
      let n = footSide(point); let facing = max(dot(-direction, n), 0.02);
      let foot = acrossFoot(point, refract(direction, n, 1.0 / F.glass.x));
      let mirror = interfaceFresnel(facing, 1.0, F.glass.x);
      entry.colour = glassMirror(point, reflect(direction, n), mirror) + glassGlow(vec3f(point.x, F.tankMin.y + 0.01, point.z), 0.4);
      entry.weight = (1.0 - mirror) * exp(-CLEAR_GLASS_ABSORB.g * foot.path);
      if (foot.into == 1u) {
        entry.origin = foot.origin; entry.direction = foot.direction; entry.traced = true;
        entry.inWater = wet(foot.origin + vec3f(0.0, 0.25 * F.volumeMin.w, 0.0));
      } else if (foot.into == 2u) { entry.colour += entry.weight * underFoot(foot.origin, foot.direction, outer.x + foot.path); }
      else { leave(foot.origin, foot.direction, vec3f(entry.weight)); }
      return entry;
    }
    // By the side of the base: the ray goes down no further than the air under the glass, which sends it back up.
    let bent = refract(direction, face, 1.0 / F.glass.x);
    let mirror = interfaceFresnel(dot(-direction, face), 1.0, F.glass.x);
    entry.colour = mirror * environmentRadiance(reflect(direction, face)) + glassGlow(vec3f(point.x, F.tankMin.y + 0.01, point.z), 0.4); entry.weight = 1.0 - mirror;
    var begun = point; if (bent.y < 0.0) { begun.y = 2.0 * foot - begun.y; }
    let up = vec3f(bent.x, max(abs(bent.y), 1e-3), bent.z);
    let reach = (F.tankMin.y - begun.y) / up.y; let p = begun + up * reach;
    if (insideVessel(p)) {
      let water = wet(p + vec3f(0.0, 0.25 * F.volumeMin.w, 0.0));
      let out = refract(up, vec3f(0.0, -1.0, 0.0), F.glass.x / n1Of(water));
      if (dot(out, out) > 1e-8) { entry.origin = p + out * 1e-4; entry.direction = normalize(out); entry.inWater = water; entry.traced = true; return entry; }
    }
    let far = vesselHit(point, bent, bowlRadius() + F.tankMin.w, -1e3, 1e3).y;
    let beyond = point + bent * far; // sent back and forth between its two faces, it comes out as it went in
    leave(vec3f(beyond.x, mix(foot, F.tankMin.y, 0.5), beyond.z), direction, vec3f(entry.weight) * exp(-CLEAR_GLASS_ABSORB * far));
    return entry;
  }
  let dry = throughShell(point, direction, face, 1.0, 1.0);
  let water = wet(dry.origin + dry.direction * 0.25 * F.volumeMin.w);
  let shell = throughShell(point, direction, face, 1.0, n1Of(water));
  entry.colour = glassMirror(point, shell.reflection, shell.reflectance);
  entry.weight = 1.0 - shell.reflectance;
  if (!insideVessel(shell.origin)) { // along the wall, through nothing but glass
    leave(eye + direction * (outer.y + 1e-4), direction, vec3f(entry.weight * exp(-CLEAR_GLASS_ABSORB * 0.02)));
    return entry;
  }
  entry.origin = shell.origin; entry.direction = shell.direction; entry.inWater = water; entry.traced = shell.reflectance < 1.0;
  return entry;
}
fn compositeColour(fragment: vec4f) -> vec4f {
  let entry = cameraEntry(fragment, false);
  seeTap(fragment, entry);
  var inside = vec3f(0.0);
  if (entry.traced) { inside = traceInterior(entry.origin, entry.direction, entry.inWater); }
  let beyond = seenBeyond();
  if (!entry.traced) { return vec4f(entry.colour + glassSeen + beyond, 1.0); }
  inside += beyond;
  if (entry.edge) { return vec4f(entry.colour + glassSeen + shadeEdge(inside, entry.normal, entry.direction), 1.0); }
  return vec4f(entry.colour + glassSeen + entry.weight * inside, 1.0); // linear HDR; post.wgsl tone maps
}

@fragment
fn oilCompositeFs(@builtin(position) fragment: vec4f) -> CompositeOut {
  var depthOut = opaqueDepth(F.eye.xyz, cameraDirection(fragment.xy));
  if (F.tapFlags.x > 0.5) { depthOut = min(depthOut, textureLoad(tapDepth, vec2i(fragment.xy), 0).x); }
  plainSide = fragment.x < F.inspect.y;
  let colour = oilCompositeColour(fragment);
  return CompositeOut(colour, vec2f(opaqueOut(depthOut), waterDepthOut()));
}
// Diving (P6): everything is seen through water, nothing is hidden by it.
fn eyeInTank() -> bool {
  if (bowl()) { return distance(F.eye.xyz, bowlCentre()) < bowlRadius(); }
  return all(F.eye.xyz > F.tankMin.xyz) && all(F.eye.xyz < F.tankMax.xyz) && (!vessel() || insideVessel(F.eye.xyz));
}
fn oilCompositeColour(fragment: vec4f) -> vec4f {
  let entry = cameraEntry(fragment, true);
  seeTap(fragment, entry);
  var inside = vec3f(0.0);
  if (entry.traced) { inside = traceOilInterior(entry.origin, entry.direction, entry.inWater); }
  let beyond = seenBeyond();
  if (!entry.traced) { return vec4f(entry.colour + glassSeen + beyond, 1.0); }
  inside += beyond;
  if (entry.edge) { return vec4f(shadeEdge(inside, entry.normal, entry.direction), 1.0); }
  return vec4f(entry.colour + glassSeen + entry.weight * inside, 1.0); // linear HDR; post.wgsl tone maps
}

