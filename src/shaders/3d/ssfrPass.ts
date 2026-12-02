import { BUBBLE_WGSL } from '../../bubblePhysics3d';
import { HRAD3 } from './head';
import { MAX_BODIES } from '../../renderSafety';
import { ISOLATED_DROP_WGSL } from '../../aniso';
import { ENV3_WGSL } from '../../envUniform3d';
import { HEIGHTFIELD_GUIDE_WGSL } from './heightfieldGuide';

// Distinct from exact solid clipping: this is a dense wall kernel whose
// SOURCE centre belongs to the local guide volume. It cannot expose its
// artificial cap as a separate air interface. Dense jets above a wave and
// explicitly selected free surfaces retain their free provenance.
const BULK_WALL_SUPPORT_WGSL = /* wgsl */`
${ENV3_WGSL}
@group(0) @binding(5) var<uniform> ENV : Env;
@group(0) @binding(6) var<storage, read> waveState : array<vec2f>;
${HEIGHTFIELD_GUIDE_WGSL}
fn bulkWallSupport(id: u32, source: vec3f, code: u32) -> bool {
  if (Sph.mode > 0.5 || !hfAvailable() || ENV.hf.y <= ENV.bmin.y + 0.02) { return false; }
  let bmin = ENV.bmin.xyz; let bmax = ENV.bmax.xyz;
  if (source.x < bmin.x || source.x > bmax.x || source.z < bmin.z || source.z > bmax.z
      || source.y <= bmin.y || source.y >= ENV.hf.y + hfHeightAt(source.xz)) { return false; }
  if (surfaceSelection()) { return (code & 0x40000000u) != 0u; }
  let slot = id * 2u + 1u;
  if (slot >= arrayLength(&gdata) || gdata[slot].w <= 20.0) { return false; }
  let wallBand = 8.0;
  return source.x-bmin.x <= wallBand || bmax.x-source.x <= wallBand
    || source.y-bmin.y <= wallBand
    || source.z-bmin.z <= wallBand || bmax.z-source.z <= wallBand;
}
`;

const F = (v: number) => {
  const s = String(v);
  return s.includes('.') || s.includes('e') ? s : s + '.0';
};

/**
 * Whitewater billboards. 'ssfr' occludes with the SSFR front/back water
 * distance textures. 'depth' relies on the target's hardware depth test and
 * draws one layer: 0 all, 1 underwater bubbles only, 2 everything else.
 * 'heightfield' is 'depth' plus the displayed wave surface, so bubbles stay
 * under it and floating foam and bubbles ride it.
 */
export type WhitewaterOcclusion3D = 'ssfr' | 'depth' | 'heightfield';
export function whitewaterBillboardProgram(occlusion: WhitewaterOcclusion3D): string {
  const ssfr = occlusion === 'ssfr';
  const surface = occlusion === 'heightfield';
  return /* wgsl */`
${BUBBLE_WGSL}
struct R3P {
  vp     : mat4x4f,
  camPos : vec4f,
  right  : vec4f,
  up     : vec4f,
  fwd    : vec4f,
};
@group(0) @binding(0) var<uniform> R : R3P;
@group(0) @binding(1) var<storage, read> ww : array<vec4f>;
${ssfr ? `@group(0) @binding(2) var samp : sampler;
@group(0) @binding(3) var texSm : texture_2d<f32>;
@group(0) @binding(4) var texBack : texture_2d<f32>;
@group(0) @binding(5) var texOpaque : texture_2d<f32>;
` : `override WW_LAYER : u32 = 0u;
`}${surface ? `/** Heightfield renderer params: grid = (n, base level, minX, maxX), domain = (minZ, maxZ, ...). */
struct WwSurface { grid : vec4f, domain : vec4f };
@group(0) @binding(2) var<uniform> HS : WwSurface;
@group(0) @binding(3) var<storage, read> hsWave : array<vec2f>;
fn wwWave(x : u32, z : u32, n : u32) -> f32 { return hsWave[min(z, n - 1u) * n + min(x, n - 1u)].x; }
/** Displayed water height at a world xz, bilinear like the surface mesh nodes. */
fn wwDisplayedSurfaceY(xz : vec2f) -> f32 {
  let n = u32(HS.grid.x);
  if (n < 2u) { return HS.grid.y; }
  let span = f32(n - 1u);
  let g = clamp(vec2f(
    (xz.x - HS.grid.z) / max(HS.grid.w - HS.grid.z, 1e-3),
    (xz.y - HS.domain.x) / max(HS.domain.y - HS.domain.x, 1e-3)
  ), vec2f(0.0), vec2f(1.0)) * span;
  let i = vec2u(min(floor(g), vec2f(span - 1.0)));
  let f = g - vec2f(i);
  let h0 = mix(wwWave(i.x, i.y, n), wwWave(i.x + 1u, i.y, n), f.x);
  let h1 = mix(wwWave(i.x, i.y + 1u, n), wwWave(i.x + 1u, i.y + 1u, n), f.x);
  return HS.grid.y + mix(h0, h1, f.y);
}
` : ''}struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) uv : vec2f,
  @location(1) @interpolate(flat) kind : f32,
  @location(2) life : f32,
  @location(3) dist : f32,
  @location(4) @interpolate(flat) seed : f32,
  @location(5) @interpolate(flat) cover : f32,
  @location(6) filmXZ : vec2f,
  @location(7) @interpolate(flat) rimBend : f32,
  @location(8) tearCoord : vec2f,
  @location(9) @interpolate(flat) openEnds : vec2f,
};
fn corner(i: u32) -> vec2f {
  if (i == 1u || i == 4u) { return vec2f( 1.0, -1.0); }
  if (i == 2u || i == 5u) { return vec2f(-1.0,  1.0); }
  if (i == 3u)            { return vec2f( 1.0,  1.0); }
  return vec2f(-1.0, -1.0);
}
fn crownDropOffset(q : vec2f, velocity : vec3f, radius : f32) -> vec3f {
  let screenVelocity = vec2f(dot(velocity, R.right.xyz), dot(velocity, R.up.xyz));
  let speed = length(screenVelocity);
  let axis = screenVelocity / max(speed, 1e-4);
  let stretch = 1.0 + smoothstep(60.0, 400.0, speed);
  let uv = (q + axis * dot(q, axis) * (stretch - 1.0)) / sqrt(stretch);
  return radius * (R.right.xyz * uv.x + R.up.xyz * uv.y);
}
fn wwHash32(seed : u32) -> u32 {
  let state = seed * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}
fn wwHashUnit(seed : u32) -> f32 {
  return f32(wwHash32(seed) >> 8u) * (1.0 / 16777216.0);
}
// Assign the same material coordinate on both sides of each rim joint so
// perforations travel with the film and can grow across triangles and sectors.
fn crownMaterialCoord(slot : u32) -> vec2f {
  let phase = f32(slot % 32u) * (6.2831853 / 32.0);
  return 3.8 * vec2f(cos(phase), sin(phase));
}
@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VSOut {
  let rec = ww[ii * 2u];
  var o : VSOut;
  if (rec.w <= 0.02) {
    o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
    return o;
  }
  let q = corner(vi);
  let motion = ww[ii * 2u + 1u];
  let typ = motion.w;
${ssfr ? '' : `  if ((WW_LAYER == 1u && typ <= 2.5) || (WW_LAYER == 2u && typ > 2.5)) {
    o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
    return o;
  }
`}  let surfaceBubble = bubbleIsSurface(typ);
  let foam = typ > 1.5 && typ < 2.5 && !surfaceBubble;
  let bubble = typ > 2.5 || surfaceBubble;
  let hSize = wwHashUnit(ii * 3u + 17u);
  // Bubbles use the radius the simulation rises them with. Sub-pixel bubbles
  // keep a minimum footprint and fade by their projected area instead.
  let bubbleRad = bubbleRadius(typ);
  let drawnBubble = max(bubbleRad, 1.3);
  o.cover = select(1.0, min(1.0, (bubbleRad * bubbleRad) / (drawnBubble * drawnBubble)), bubble);
  var rad = select(select(8.5 + 4.5 * hSize, drawnBubble, bubble), 1.8 + 2.2 * hSize, typ < 1.5);
  if (typ == BOARD_WAKE) { rad = (7.5 + 2.5 * hSize) * (1.0 + 0.35 * (1.0 - clamp(rec.w, 0.0, 1.0))); }
  if (typ == IMPACT_FOAM) { rad = 2.5 + 1.8 * hSize; }
  if (isCrownDrop(typ)) { rad = crownDropDrawRadius(typ); }
  var wp = rec.xyz;
  o.life = rec.w;
${surface ? `  // The simulation classifies bubbles against its particle surface, which the
  // displayed waves do not follow exactly. Keep underwater bubbles under the
  // displayed surface, and put floating foam and bubbles on it. Foam falling
  // with a jet, or well above the surface, keeps its own height.
  let surfY = wwDisplayedSurfaceY(wp.xz);
  if (typ > 2.5) {
    let halfHeight = rad * pow(bubbleAspect(bubbleRad, 1.0), 2.0 / 3.0);
    wp.y = min(wp.y, surfY - halfHeight);
  } else if (surfaceBubble || (foam && abs(motion.y) < 150.0 && wp.y < surfY + 12.0)) {
    wp.y = surfY + 0.6;
  }
` : ''}  var drawKind = typ;
  if (typ < 0.0) {
    let next = crownNext(typ);
    let neighbour = ww[next * 2u];
    let neighbourMotion = ww[next * 2u + 1u];
    if (neighbour.w > 0.02 && neighbourMotion.w < 0.0) {
      // Adjacent sectors share both lip and foot endpoints. As the film
      // thins, its first gaps open around the shortest-lived lobes.
      let u = 0.5 + 0.5 * q.x;
      o.tearCoord = mix(crownMaterialCoord(ii), crownMaterialCoord(next), u);
      // Each rim vertex is averaged with the next one, so isolated teeth
      // soften while broad lobes keep their height. Both sectors sharing a
      // vertex compute the same average, so the rim stays closed.
      let after = crownNext(neighbourMotion.w);
      let afterLive = ww[after * 2u].w > 0.02 && ww[after * 2u + 1u].w < 0.0;
      let lipA = 0.5 * (rec.xyz + neighbour.xyz);
      let lipB = select(neighbour.xyz, 0.5 * (neighbour.xyz + ww[after * 2u].xyz), afterLive);
      if (afterLive) {
        let incoming = neighbour.xyz - rec.xyz;
        let outgoing = ww[after * 2u].xyz - neighbour.xyz;
        let lengths = length(incoming) * length(outgoing);
        if (lengths > 1e-4) {
          o.rimBend = smoothstep(0.025, 0.36, 1.0 - dot(incoming, outgoing) / lengths);
        }
      }
      let endLife = select(neighbour.w, 0.5 * (neighbour.w + ww[after * 2u].w), afterLive);
      o.life = mix(0.5 * (rec.w + neighbour.w), endLife, u);
      let intact = smoothstep(0.38, 0.45, o.life);
      let poolSize = arrayLength(&ww) / 2u;
      let previous = (ii + poolSize - 1u) % poolSize;
      let previousTag = ww[previous * 2u + 1u].w;
      let joined = ww[previous * 2u].w > 0.02 && previousTag < 0.0 && crownNext(previousTag) == ii;
      o.openEnds = vec2f(select(1.0, 0.0, joined), select(0.0, 1.0, after == next || !afterLive));
      wp = mix(lipA, lipB, u);
      let flow = mix(motion.xyz, neighbourMotion.xyz, u);
      let foot = 0.5 - 0.5 * q.y;
      let baseY = mix(crownLevel(typ), crownLevel(neighbourMotion.w), u);
      // Leave the foot on the contact plane while the lip rises and spreads.
      // Torn pieces keep only their upper fifth, a short ligament at the lip.
      let depth = max(0.0, wp.y - baseY);
      let trail = min(0.033, depth * 0.003);
      wp -= vec3f(flow.x * trail, depth * mix(0.22, 1.0, intact), flow.z * trail) * foot;
    } else {
      drawKind = crownDropTag(typ);
      rad = crownDropDrawRadius(drawKind);
      wp += crownDropOffset(q, motion.xyz, rad);
    }
  } else if (isCrownDrop(typ)) {
    wp += crownDropOffset(q, motion.xyz, rad);
  } else if (foam) {
    // Foam lies flat on the water skin. Foam carried by a falling jet faces
    // the camera instead, so a side view does not see it edge-on as streaks.
    let flat = vec3f(q.x, 0.04, q.y) * rad;
    let facing = (R.right.xyz * q.x + R.up.xyz * q.y) * rad;
    wp += mix(flat, facing, smoothstep(150.0, 350.0, abs(motion.y)));
  } else if (bubble) {
    // Wellek aspect ratio at constant volume, flattened along world up. Large
    // bubbles rock as they rise.
    var aspect = bubbleAspect(bubbleRad, 1.0);
    aspect *= 1.0 + 0.10 * smoothstep(3.0, 5.0, bubbleRad) * sin(rec.y * 0.35 + hSize * 6.2831853);
    let fwd = R.fwd.xyz;
    var upAxis = vec3f(0.0, 1.0, 0.0) - fwd.y * fwd;
    upAxis = select(R.up.xyz, normalize(upAxis), length(upAxis) > 0.2);
    let rightAxis = normalize(cross(fwd, upAxis));
    if (surfaceBubble) { wp += vec3f(0.0, 0.35 * bubbleRad, 0.0); }
    wp += rightAxis * q.x * rad * pow(aspect, -1.0 / 3.0) + upAxis * q.y * rad * pow(aspect, 2.0 / 3.0);
  } else {
    wp += R.right.xyz * q.x * rad + R.up.xyz * q.y * rad;
  }
  o.pos = R.vp * vec4f(wp, 1.0);
  o.uv = q;
  o.filmXZ = wp.xz;
  o.kind = drawKind;
  o.dist = length(wp - R.camPos.xyz);
  o.seed = wwHashUnit(ii) * 6.2831853;
  return o;
}
fn wwHash22(cell : vec2i) -> vec2f {
  let p = bitcast<vec2u>(cell);
  let seed = (p.x * 0x8da6b343u) ^ (p.y * 0xd8163841u);
  return vec2f(wwHashUnit(seed), wwHashUnit(seed ^ 0xa511e9b3u));
}
/** Multi-scale Worley cellular structure for foam webs and bubble clusters. */
fn wwCellular(p : vec2f) -> f32 {
  let ip = vec2i(floor(p));
  let fp = fract(p);
  var minD = 1.414;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2i(i, j);
      let o = 0.15 + 0.70 * wwHash22(ip + g);
      minD = min(minD, length(vec2f(g) + o - fp));
    }
  }
  return clamp(minD, 0.0, 1.0);
}
struct FOut { @location(0) col : vec4f };
@fragment
fn fs(in: VSOut) -> FOut {
  let r2 = dot(in.uv, in.uv);
  if (in.kind >= 0.0 && r2 > 1.0) { discard; }
${ssfr ? `  // La fraction encode le jitter TAA ; l'occlusion WW utilise la taille réelle.
  let fw = max(round(R.up.w), 1.0);
  let fh = max(round(R.fwd.w), 1.0);
  let uv = vec2f(in.pos.x / fw, in.pos.y / fh);
  let opaque = textureLoad(texOpaque, vec2i(in.pos.xy), 0).r;
  if (in.dist > opaque + 0.25) { discard; }
  let wd = textureSampleLevel(texSm, samp, uv, 0.0).r;
  // Spray & surface foam stay occluded behind front water; underwater air bubbles
  // remain visible inside the water volume with Beer-Lambert depth attenuation.
  if (in.kind < 2.5 && wd > 0.4 && in.dist > wd + 6.0) { discard; }
  // Foam belongs to the liquid skin. Air bubbles require water in front of
  // them and a back surface behind them along this pixel's view ray.
  if (in.kind > 1.5 && in.kind < 2.5 && (wd <= 0.4 || in.dist < wd - 8.0)) { discard; }
  if (in.kind > 2.5) {
    let back = textureSampleLevel(texBack, samp, uv, 0.0).r;
    if (wd <= 0.4 || in.dist < wd || in.dist > back) { discard; }
  }
` : `  // Hardware depth already hid what lies behind opaque geometry or the
  // rendered water surface. No water distance is known here.
  let wd = 0.0;
`}  let cs = cos(in.seed);
  let sn = sin(in.seed);
  let rotUv = vec2f(in.uv.x * cs - in.uv.y * sn, in.uv.x * sn + in.uv.y * cs);
  let radial = exp(-r2 * 2.8);
  let lifeClamp = clamp(in.life, 0.0, 1.2);
  var density = radial * lifeClamp * 1.15;
  var rgb = vec3f(0.93, 0.97, 1.0);
  if (in.kind < 0.0) {
    let height = 0.5 + 0.5 * in.uv.y;
    let cells = wwCellular(in.filmXZ * 0.55);
    let intact = smoothstep(0.38, 0.412, in.life);
    // Aerated water collects at the attached foot and in narrow pleats
    // below bends in the rim. The clear film between them transmits the scene.
    let foot = intact * (1.0 - smoothstep(0.03, 0.22 + 0.14 * cells, height));
    let creaseX = in.uv.x + (height - 0.75) * 0.35 * sin(in.seed);
    let crease = in.rimBend * (1.0 - smoothstep(0.04, 0.50, abs(creaseX)));
    let aeration = max(foot, crease * smoothstep(0.0, 0.32, height)) * (0.66 + 0.34 * cells);
    rgb = mix(vec3f(0.55, 0.77, 0.83), vec3f(0.98, 1.0, 1.0), smoothstep(0.04, 0.62, aeration));
    let tear = 1.0 - smoothstep(0.38, 0.48, in.life);
    let warp = sin(in.tearCoord.y * 1.8 + height * 3.2);
    let material = in.tearCoord + vec2f(0.24 * warp + height * 0.46, height * 1.8);
    let pores = wwCellular(material);
    // Small holes open inland first. Their rounded margins meet and leave
    // irregular strands near the lip before those strands pinch out.
    let radius = tear * (0.65 - 0.20 * height);
    let membrane = smoothstep(radius - 0.04, radius + 0.05, pores + 0.06);
    let lower = tear * (0.32 + 0.45 * (0.5 + 0.5 * warp));
    let upper = 0.98 - 0.10 * pores - tear * (0.10 + 0.08 * warp);
    let silhouette = smoothstep(lower - 0.055, lower + 0.035, height)
                   * (1.0 - smoothstep(upper - 0.09, upper, height));
    // Round free ends even on young strips. Adjacent live sectors retain
    // full coverage across their common edge.
    let ends = max(-in.uv.x * in.openEnds.x, in.uv.x * in.openEnds.y);
    let tip = 1.0 - smoothstep(0.86, 1.0, length(vec2f(ends, 0.82 * (height * 2.0 - 1.0))));
    // Thickened rims of growing holes catch a narrow highlight, so the
    // last curved ligaments stay visible through the translucent interior.
    let poreRim = tear * (1.0 - smoothstep(0.03, 0.17, abs(pores + 0.06 - radius)));
    rgb = mix(rgb, vec3f(0.84, 0.94, 0.98), poreRim);
    density = membrane * silhouette * tip * (0.10 + 0.07 * cells + 1.75 * aeration + 1.15 * poreRim);
  } else if (bubbleIsSurface(in.kind)) {
    // Floating bubble: a clear dome whose thin wall shows only at the rim,
    // with a sky highlight near the top.
    let r = sqrt(r2);
    let edgeSoft = 1.0 - smoothstep(0.86, 1.0, r);
    let rim = pow(clamp(r, 0.0, 1.0), 3.5) * edgeSoft;
    let specDot = exp(-dot(in.uv - vec2f(-0.30, 0.42), in.uv - vec2f(-0.30, 0.42)) * 26.0) * edgeSoft;
    rgb = mix(vec3f(0.80, 0.90, 0.97), vec3f(1.0), clamp(specDot + rim * 0.5, 0.0, 1.0));
    density = (0.06 * edgeSoft + 0.95 * rim + 1.4 * specDot) * in.cover;
  } else if (isCrownDrop(in.kind)) {
    // A water bead: denser through its middle, a sun glint and no bright
    // ring, which made the larger drops read as soap bubbles.
    let nz = sqrt(max(1.0 - r2, 0.0));
    let glint = exp(-23.0 * dot(in.uv - vec2f(-0.3, 0.4), in.uv - vec2f(-0.3, 0.4)));
    rgb = mix(vec3f(0.40, 0.62, 0.70) * (0.80 + 0.30 * nz), vec3f(1.0), clamp(1.5 * glint, 0.0, 1.0));
    density = (0.9 + 1.2 * nz + 2.4 * glint) * (1.0 - smoothstep(0.80, 1.0, r2)) * smoothstep(0.02, 0.14, in.life);
  } else if (in.kind < 1.5) {
    // Spray droplet: crisp specular rim + bright core
    let nz = sqrt(max(1.0 - r2, 0.0));
    let rim = pow(1.0 - nz, 2.2) * 0.45 + nz * 0.65;
    rgb = vec3f(0.96, 0.99, 1.0) * (0.78 + 0.28 * rim);
    density = (1.0 - smoothstep(0.12, 1.0, r2)) * lifeClamp * 1.10;
  } else if (in.kind > 2.5) {
    // Underwater hollow refractive air bubble: bright Fresnel rim + crisp specular highlight + bottom caustic bounce
    let r = sqrt(r2);
    let edgeSoft = (1.0 - smoothstep(0.80, 1.0, r));
    let rim = pow(clamp(r, 0.0, 1.0), 2.7) * edgeSoft;
    let specDot = exp(-dot(in.uv - vec2f(-0.34, 0.36), in.uv - vec2f(-0.34, 0.36)) * 22.0) * edgeSoft;
    let bounce = exp(-dot(in.uv - vec2f(0.24, -0.34), in.uv - vec2f(0.24, -0.34)) * 10.0) * 0.35 * edgeSoft;
    let subDepth = select(0.0, max(in.dist - wd, 0.0), wd > 0.4);
    let waterAtt = exp(-vec3f(0.0042, 0.0016, 0.0009) * subDepth);
    let baseBubble = mix(vec3f(0.55, 0.84, 0.96), vec3f(0.98, 1.0, 1.0), clamp(rim * 0.72 + specDot + bounce, 0.0, 1.0));
    rgb = baseBubble * waterAtt;
    density = (0.14 * edgeSoft + 0.95 * rim + 1.35 * specDot + 0.45 * bounce) * lifeClamp * exp(-subDepth * 0.0018) * in.cover;
  } else {
    // Wake deposits share a surface-space pattern where their fringes overlap.
    let wake = in.kind == BOARD_WAKE;
    let coarseUv = select(rotUv * 2.6 + vec2f(in.seed, in.seed * 0.61), in.filmXZ * 0.30, wake);
    let fineUv = select(rotUv * 5.2 - vec2f(in.seed * 0.37, in.seed), in.filmXZ * 0.61, wake);
    let cellCoarse = wwCellular(coarseUv);
    let cellFine = wwCellular(fineUv);
    let web = smoothstep(0.18, 0.74, cellCoarse * 0.68 + cellFine * 0.32);
    let shade = 0.82 + 0.18 * (1.0 - r2) + 0.12 * web;
    rgb = vec3f(0.92, 0.96, 0.99) * shade;
    density = radial * mix(0.42, 1.32, web) * lifeClamp * 1.18;
    if (wake) {
      let coverage = smoothstep(0.45 - 0.35 * lifeClamp, 0.78 - 0.35 * lifeClamp, web);
      density = (1.0 - smoothstep(0.04, 1.0, r2)) * (0.13 * lifeClamp + coverage * 0.67) * lifeClamp;
    }
  }
  // Convert optical density to bounded transmittance for premultiplied compositing.
  let g = 1.0 - exp(-max(density, 0.0));
  if (g < 0.01) { discard; }
  return FOut(vec4f(rgb * g, g));
}`;
}
export const wwBillboardProgram = whitewaterBillboardProgram('ssfr');

const SPH_HEAD = /* wgsl */`
struct R3P {
  vp     : mat4x4f,
  camPos : vec4f,
  right  : vec4f,
  up     : vec4f,
  fwd    : vec4f,
};
struct SphParams {
  ptR  : f32,
  mode : f32,
  lip  : f32,
  pad  : f32,
  bmin : vec4f,
  bmax : vec4f,
  wallAdhesion : f32,
  _pad0 : f32,
  _pad1 : f32,
  _pad2 : f32,
};
@group(0) @binding(0) var<uniform> R   : R3P;
@group(0) @binding(1) var<uniform> Sph : SphParams;
@group(0) @binding(2) var<storage, read> parts : array<vec4f>;
@group(0) @binding(3) var<storage, read> gdata : array<vec4f>;
@group(0) @binding(4) var<storage, read> renderIndices : array<u32>;
${ISOLATED_DROP_WGSL}
${BULK_WALL_SUPPORT_WGSL}
fn particleDropScale(id: u32) -> f32 {
  let slot = id * 2u + 1u;
  if (slot >= arrayLength(&gdata)) { return 1.0; }
  return isolatedDropScale(gdata[slot].w);
}
fn particleDropIsolation(id: u32) -> f32 {
  let slot = id * 2u + 1u;
  if (slot >= arrayLength(&gdata)) { return 0.0; }
  return isolatedDropWeight(gdata[slot].w);
}

fn sphCorner(i: u32) -> vec2f {
  if (i == 1u || i == 4u) { return vec2f( 1.0, -1.0); }
  if (i == 2u || i == 5u) { return vec2f(-1.0,  1.0); }
  if (i == 3u)            { return vec2f( 1.0,  1.0); }
  return vec2f(-1.0, -1.0);
}
fn surfaceSelection() -> bool { return Sph.pad < -0.5; }
fn lodStride() -> u32 { return max(1u, u32(round(abs(Sph.pad)))); }
fn renderCode(pi: u32) -> u32 {
  if (surfaceSelection()) { return renderIndices[pi]; }
  return pi * lodStride();
}
fn renderWeight(code: u32) -> u32 {
  if (!surfaceSelection()) { return lodStride(); }
  if ((code & 0x40000000u) != 0u) { return 4u; }
  if ((code & 0x80000000u) == 0u) { return lodStride(); }
  return 1u;
}
fn lodScale(weight: u32) -> f32 { return min(pow(f32(weight), 1.0 / 3.0), 1.15); }
fn wallAdheredCenter(raw : vec3f, radius : f32) -> vec3f {
  if (Sph.mode > 0.5 || Sph.wallAdhesion < 0.001 || raw.y > Sph.bmax.y + 3.0) { return raw; }
  let wallInset = max(4.0, radius * 0.30);
  let outer = max(wallInset + 1.0, radius * 1.80);
  let wx0 = (1.0 - smoothstep(radius, outer, raw.x - Sph.bmin.x)) * Sph.wallAdhesion;
  let wx1 = (1.0 - smoothstep(radius, outer, Sph.bmax.x - raw.x)) * Sph.wallAdhesion;
  let wy0 = (1.0 - smoothstep(radius, outer, raw.y - Sph.bmin.y)) * Sph.wallAdhesion;
  let wz0 = (1.0 - smoothstep(radius, outer, raw.z - Sph.bmin.z)) * Sph.wallAdhesion;
  let wz1 = (1.0 - smoothstep(radius, outer, Sph.bmax.z - raw.z)) * Sph.wallAdhesion;
  var c = raw;
  c.x = mix(c.x, Sph.bmin.x + wallInset, clamp(wx0, 0.0, 1.0));
  c.x = mix(c.x, Sph.bmax.x - wallInset, clamp(wx1, 0.0, 1.0));
  c.y = mix(c.y, Sph.bmin.y + wallInset, clamp(wy0, 0.0, 1.0));
  c.z = mix(c.z, Sph.bmin.z + wallInset, clamp(wz0, 0.0, 1.0));
  c.z = mix(c.z, Sph.bmax.z - wallInset, clamp(wz1, 0.0, 1.0));
  return c;
}
fn lodThicknessScale(weight: u32) -> f32 {
  let s = lodScale(weight);
  return f32(weight) / max(s * s * s, 1.0);
}
fn sphHit(ro: vec3f, rd: vec3f, c: vec3f, r: f32) -> vec2f {
  let oc = ro - c;
  let b  = dot(oc, rd);
  let disc = b * b - dot(oc, oc) + r * r;
  if (disc < 0.0) { return vec2f(-1.0); }
  let s = sqrt(max(disc, 0.0));
  return vec2f(-b - s, -b + s);
}
fn sphBox(ro : vec3f, rd : vec3f, cmin : vec3f, cmax : vec3f) -> vec2f {
  let inv = 1.0 / max(abs(rd), vec3f(1e-6)) * sign(rd + vec3f(1e-9));
  let t0 = (cmin - ro) * inv;
  let t1 = (cmax - ro) * inv;
  let tmin = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z));
  let tmax = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z));
  if (tmax < 0.0 || tmin > tmax) { return vec2f(-1.0); }
  return vec2f(tmin, tmax);
}
fn tankClipMax(c : vec3f) -> vec3f {
  var bmax = Sph.bmax.xyz;
  let dx = c.x - Sph.bmin.w;
  let dz = c.z - Sph.bmax.w;
  if (dx * dx + dz * dz < 484.0) { bmax.y += Sph.lip; }
  return bmax;
}
fn clipTank(ro : vec3f, rd : vec3f, tHit : f32, c : vec3f, r : f32) -> f32 {
  if (Sph.mode > 0.5) { return tHit; }
  let bmin = Sph.bmin.xyz;
  let bmax = tankClipMax(c);
  let p = ro + rd * tHit;
  if (p.x >= bmin.x && p.x <= bmax.x && p.y >= bmin.y && p.y <= bmax.y && p.z >= bmin.z && p.z <= bmax.z) {
    return tHit;
  }
  let tb = sphBox(ro, rd, bmin, bmax);
  if (tb.x < 0.002 && tb.y < 0.002) { return -1.0; }
  let tEnter = select(tb.x, tb.y, tb.x < 0.002);
  let pb = ro + rd * tEnter;
  if (dot(pb - c, pb - c) > r * r * 1.04) { return -1.0; }
  return tEnter;
}
fn clipTankBack(ro : vec3f, rd : vec3f, tHit : f32, c : vec3f, r : f32) -> f32 {
  if (Sph.mode > 0.5) { return tHit; }
  let bmin = Sph.bmin.xyz;
  let bmax = tankClipMax(c);
  let tb = sphBox(ro, rd, bmin, bmax);
  if (tb.y < 0.002) { return -1.0; }
  let tExit = min(tHit, tb.y);
  let p = ro + rd * tExit;
  if (dot(p - c, p - c) > r * r * 1.04) { return -1.0; }
  return tExit;
}

struct SphVS {
  @builtin(position) pos    : vec4f,
  @location(0) world  : vec3f,
  @location(1) center : vec3f,
  @location(2) rad    : f32,
  @location(3) @interpolate(flat) weight  : u32,
  @location(4) @interpolate(flat) surface : u32,
  @location(5) @interpolate(flat) isolation : f32,
  @location(6) @interpolate(flat) bulkWall : u32,
};
@vertex
fn vs(@builtin(vertex_index) ci: u32, @builtin(instance_index) pi: u32) -> SphVS {
  let code = renderCode(pi);
  let id  = code & 0x3fffffffu;
  let weight = renderWeight(code);
  let rawC = parts[id].xyz;
  let rad = select(Sph.ptR * clamp(parts[id].w, 0.28, 1.0) * lodScale(weight) * particleDropScale(id), parts[id].w, Sph.mode > 0.5);
  let c = wallAdheredCenter(rawC, rad);
  var o : SphVS;
  o.weight = weight;
  o.surface = select(0u, 1u, (code & 0x80000000u) != 0u);
  o.isolation = particleDropIsolation(id);
  o.bulkWall = select(0u, 1u, bulkWallSupport(id, rawC, code));
  if (rad <= 0.0 || c.y < -9000.0) {
    o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
    return o;
  }
  let q   = sphCorner(ci);
  let pad = rad * 1.55;
  let wp  = c + R.right.xyz * q.x * pad + R.up.xyz * q.y * pad;
  o.pos    = R.vp * vec4f(wp, 1.0);
  o.world  = wp;
  o.center = c;
  o.rad    = rad;
  return o;
}
`;

export const sphereProgram = SPH_HEAD + /* wgsl */`
struct FSOut {
  @location(0) dist : vec4f,
  @builtin(frag_depth) depth : f32,
};
@fragment
fn fs(in: SphVS) -> FSOut {
  if (surfaceSelection() && in.surface == 0u) { discard; }
  let ro = R.camPos.xyz;
  let rd = normalize(in.world - ro);
  let ts = sphHit(ro, rd, in.center, in.rad);
  if (ts.x < 0.002) { discard; }
  let tHit = clipTank(ro, rd, ts.x, in.center, in.rad);
  if (tHit < 0.002) { discard; }
  let hit = ro + rd * tHit;
  let clip = R.vp * vec4f(hit, 1.0);
  var o : FSOut;
  // B records a solid clipping face, never the open upper boundary.
  let solidClip = tHit != ts.x && (hit.y <= Sph.bmin.y + 0.01
    || hit.x <= Sph.bmin.x + 0.01 || hit.x >= Sph.bmax.x - 0.01
    || hit.z <= Sph.bmin.z + 0.01 || hit.z >= Sph.bmax.z - 0.01);
  let owner = select(select(0.0, 2.0, in.bulkWall != 0u), 1.0, solidClip);
  o.dist  = vec4f(tHit, in.isolation, owner, 1.0);
  o.depth = clip.z / max(clip.w, 1e-6);
  return o;
}
struct BackOut { @location(0) dist : vec4f };
@fragment
fn fsBack(in: SphVS) -> BackOut {
  if (surfaceSelection() && in.surface == 0u) { discard; }
  let ro = R.camPos.xyz;
  let rd = normalize(in.world - ro);
  let ts = sphHit(ro, rd, in.center, in.rad);
  if (ts.y < 0.002) { discard; }
  let tHit = clipTankBack(ro, rd, ts.y, in.center, in.rad);
  if (tHit < 0.002) { discard; }
  return BackOut(vec4f(tHit, 0.0, 0.0, 1.0));
}`;

/** Flex : ellipsoïde Yu & Turk (G packed 2×vec4). */
export const ellipsoidProgram = /* wgsl */`
struct R3P {
  vp     : mat4x4f,
  camPos : vec4f,
  right  : vec4f,
  up     : vec4f,
  fwd    : vec4f,
};
struct SphParams {
  ptR  : f32,
  mode : f32,
  lip  : f32,
  pad  : f32,
  bmin : vec4f,
  bmax : vec4f,
  wallAdhesion : f32,
  _pad0 : f32,
  _pad1 : f32,
  _pad2 : f32,
};
@group(0) @binding(0) var<uniform> R : R3P;
@group(0) @binding(1) var<uniform> Sph : SphParams;
@group(0) @binding(2) var<storage, read> parts : array<vec4f>;
@group(0) @binding(3) var<storage, read> gdata : array<vec4f>;
@group(0) @binding(4) var<storage, read> renderIndices : array<u32>;
${ISOLATED_DROP_WGSL}
${BULK_WALL_SUPPORT_WGSL}
const FLEX_H : f32 = ${F(HRAD3)};
fn sphBox(ro : vec3f, rd : vec3f, cmin : vec3f, cmax : vec3f) -> vec2f {
  let inv = 1.0 / max(abs(rd), vec3f(1e-6)) * sign(rd + vec3f(1e-9));
  let t0 = (cmin - ro) * inv;
  let t1 = (cmax - ro) * inv;
  let tmin = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z));
  let tmax = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z));
  if (tmax < 0.0 || tmin > tmax) { return vec2f(-1.0); }
  return vec2f(tmin, tmax);
}
fn sphCorner(i: u32) -> vec2f {
  if (i == 1u || i == 4u) { return vec2f( 1.0, -1.0); }
  if (i == 2u || i == 5u) { return vec2f(-1.0,  1.0); }
  if (i == 3u)            { return vec2f( 1.0,  1.0); }
  return vec2f(-1.0, -1.0);
}
fn surfaceSelection() -> bool { return Sph.pad < -0.5; }
fn lodStride() -> u32 { return max(1u, u32(round(abs(Sph.pad)))); }
fn renderCode(pi: u32) -> u32 {
  if (surfaceSelection()) { return renderIndices[pi]; }
  return pi * lodStride();
}
fn renderWeight(code: u32) -> u32 {
  if (!surfaceSelection()) { return lodStride(); }
  if ((code & 0x40000000u) != 0u) { return 4u; }
  if ((code & 0x80000000u) == 0u) { return lodStride(); }
  return 1u;
}
fn lodScale(weight: u32) -> f32 { return min(pow(f32(weight), 1.0 / 3.0), 1.15); }
fn wallAdheredCenter(raw : vec3f, radius : f32) -> vec3f {
  if (Sph.mode > 0.5 || Sph.wallAdhesion < 0.001 || raw.y > Sph.bmax.y + 3.0) { return raw; }
  let wallInset = max(4.0, radius * 0.30);
  let outer = max(wallInset + 1.0, radius * 1.80);
  let wx0 = (1.0 - smoothstep(radius, outer, raw.x - Sph.bmin.x)) * Sph.wallAdhesion;
  let wx1 = (1.0 - smoothstep(radius, outer, Sph.bmax.x - raw.x)) * Sph.wallAdhesion;
  let wy0 = (1.0 - smoothstep(radius, outer, raw.y - Sph.bmin.y)) * Sph.wallAdhesion;
  let wz0 = (1.0 - smoothstep(radius, outer, raw.z - Sph.bmin.z)) * Sph.wallAdhesion;
  let wz1 = (1.0 - smoothstep(radius, outer, Sph.bmax.z - raw.z)) * Sph.wallAdhesion;
  var c = raw;
  c.x = mix(c.x, Sph.bmin.x + wallInset, clamp(wx0, 0.0, 1.0));
  c.x = mix(c.x, Sph.bmax.x - wallInset, clamp(wx1, 0.0, 1.0));
  c.y = mix(c.y, Sph.bmin.y + wallInset, clamp(wy0, 0.0, 1.0));
  c.z = mix(c.z, Sph.bmin.z + wallInset, clamp(wz0, 0.0, 1.0));
  c.z = mix(c.z, Sph.bmax.z - wallInset, clamp(wz1, 0.0, 1.0));
  return c;
}
fn kernelG(i: u32) -> mat3x3f {
  let a = gdata[i * 2u + 0u];
  let b = gdata[i * 2u + 1u];
  return mat3x3f(a.x, a.y, a.z, a.y, a.w, b.x, a.z, b.x, b.y);
}
fn kernelInverse(i: u32) -> mat3x3f {
  let m = kernelG(i);
  let a = m[0][0]; let bb = m[1][0]; let c = m[2][0];
  let d = m[0][1]; let e = m[1][1]; let f = m[2][1];
  let g = m[0][2]; let h = m[1][2]; let k = m[2][2];
  let A = e * k - f * h;
  let B = f * g - d * k;
  let C = d * h - e * g;
  let det = a * A + bb * B + c * C;
  let inv = 1.0 / select(det, 1.0e-20, abs(det) < 1.0e-20);
  return mat3x3f(A * inv, B * inv, C * inv,
                 (c * h - bb * k) * inv, (a * k - c * g) * inv, (bb * g - a * h) * inv,
                 (bb * f - c * e) * inv, (c * d - a * f) * inv, (a * e - bb * d) * inv);
}
struct FlexVS {
  @builtin(position) pos : vec4f,
  @location(0) world : vec3f,
  @location(1) center : vec3f,
  @location(2) sc : f32,
  @location(3) @interpolate(flat) id : u32,
  @location(4) @interpolate(flat) surface : u32,
  @location(5) @interpolate(flat) isolation : f32,
  @location(6) @interpolate(flat) bulkWall : u32,
};
@vertex
fn vs(@builtin(vertex_index) ci: u32, @builtin(instance_index) pi: u32) -> FlexVS {
  let code = renderCode(pi);
  let id = code & 0x3fffffffu;
  let weight = renderWeight(code);
  let rawC = parts[id].xyz;
  let dropScale = isolatedDropScale(gdata[id * 2u + 1u].w);
  let recR = max(Sph.ptR * lodScale(weight) * dropScale, 1.0);
  let c = wallAdheredCenter(rawC, recR);
  let sc = FLEX_H / recR;
  var o : FlexVS;
  o.id = id;
  o.surface = select(0u, 1u, (code & 0x80000000u) != 0u);
  o.sc = sc;
  o.center = c;
  o.world = c;
  o.isolation = isolatedDropWeight(gdata[id * 2u + 1u].w);
  o.bulkWall = select(0u, 1u, bulkWallSupport(id, rawC, code));
  if (c.y < -9000.0) {
    o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
    return o;
  }
  let Minv = kernelInverse(id) * (1.0 / max(sc, 1e-4));
  let e = vec3f(
    length(vec3f(Minv[0][0], Minv[1][0], Minv[2][0])),
    length(vec3f(Minv[0][1], Minv[1][1], Minv[2][1])),
    length(vec3f(Minv[0][2], Minv[1][2], Minv[2][2]))
  );
  let pad = max(max(e.x, e.y), 1.0) * 1.2;
  let q = sphCorner(ci);
  let wp = c + R.right.xyz * q.x * pad + R.up.xyz * q.y * pad;
  o.pos = R.vp * vec4f(wp, 1.0);
  o.world = wp;
  return o;
}
struct FSOut {
  @location(0) dist : vec4f,
  @builtin(frag_depth) depth : f32,
};
@fragment
fn fs(in: FlexVS) -> FSOut {
  if (surfaceSelection() && in.surface == 0u) { discard; }
  let ro = R.camPos.xyz;
  let rd = normalize(in.world - ro);
  let G = kernelG(in.id) * in.sc;
  let oc = ro - in.center;
  let ga = G * rd;
  let gb = G * oc;
  let A = dot(ga, ga);
  let B = 2.0 * dot(ga, gb);
  let C = dot(gb, gb) - 1.0;
  let disc = B * B - 4.0 * A * C;
  var o : FSOut;
  if (disc <= 0.0 || A <= 0.0) { discard; return o; }
  let t = (-B - sqrt(disc)) / (2.0 * A);
  if (t < 0.002) { discard; return o; }
  var tHit = t;
  let bmin = Sph.bmin.xyz;
  var bmax = Sph.bmax.xyz;
  let tdx = in.center.x - Sph.bmin.w;
  let tdz = in.center.z - Sph.bmax.w;
  if (tdx * tdx + tdz * tdz < 484.0) { bmax.y += Sph.lip; }
  let p = ro + rd * t;
  let inside = p.x >= bmin.x && p.x <= bmax.x && p.y >= bmin.y && p.y <= bmax.y && p.z >= bmin.z && p.z <= bmax.z;
  if (!inside) {
    let tb = sphBox(ro, rd, bmin, bmax);
    if (tb.x < 0.002 && tb.y < 0.002) { discard; return o; }
    tHit = select(tb.x, tb.y, tb.x < 0.002);
    let pb = ro + rd * tHit;
    let gpb = G * (pb - in.center);
    if (dot(gpb, gpb) > 1.08) { discard; return o; }
  }
  let hit = ro + rd * tHit;
  let clip = R.vp * vec4f(hit, 1.0);
  let solidClip = !inside && (hit.y <= bmin.y + 0.01
    || hit.x <= bmin.x + 0.01 || hit.x >= bmax.x - 0.01
    || hit.z <= bmin.z + 0.01 || hit.z >= bmax.z - 0.01);
  let owner = select(select(0.0, 2.0, in.bulkWall != 0u), 1.0, solidClip);
  o.dist = vec4f(tHit, in.isolation, owner, 1.0);
  o.depth = clip.z / max(clip.w, 1e-6);
  return o;
}
struct BackOut { @location(0) dist : vec4f };
@fragment
fn fsBack(in: FlexVS) -> BackOut {
  if (surfaceSelection() && in.surface == 0u) { discard; }
  let ro = R.camPos.xyz;
  let rd = normalize(in.world - ro);
  let G = kernelG(in.id) * in.sc;
  let oc = ro - in.center;
  let ga = G * rd;
  let gb = G * oc;
  let A = dot(ga, ga);
  let B = 2.0 * dot(ga, gb);
  let C = dot(gb, gb) - 1.0;
  let disc = B * B - 4.0 * A * C;
  if (disc <= 0.0 || A <= 0.0) { discard; }
  let tFar = (-B + sqrt(disc)) / (2.0 * A);
  if (tFar < 0.002) { discard; }
  let bmin = Sph.bmin.xyz;
  var bmax = Sph.bmax.xyz;
  let tdx = in.center.x - Sph.bmin.w;
  let tdz = in.center.z - Sph.bmax.w;
  if (tdx * tdx + tdz * tdz < 484.0) { bmax.y += Sph.lip; }
  let tb = sphBox(ro, rd, bmin, bmax);
  if (tb.y < 0.002) { discard; }
  let tHit = min(tFar, tb.y);
  let pb = ro + rd * tHit;
  let gpb = G * (pb - in.center);
  if (dot(gpb, gpb) > 1.08) { discard; }
  return BackOut(vec4f(tHit, 0.0, 0.0, 1.0));
}`;

export const thickProgram = SPH_HEAD + /* wgsl */`
struct FSOut { @location(0) col : vec4f };
@fragment
fn fs(in: SphVS) -> FSOut {
  let ro = R.camPos.xyz;
  let rd = normalize(in.world - ro);
  let ts = sphHit(ro, rd, in.center, in.rad);
  if (ts.y < 0.0 && ts.x < 0.0) { discard; }
  let bmin = Sph.bmin.xyz;
  let bmax = tankClipMax(in.center);
  let box = sphBox(ro, rd, bmin, bmax);
  var t0 = max(ts.x, 0.0);
  var t1 = ts.y;
  if (box.y > 0.0 || box.x > 0.0) {
    t0 = max(t0, max(box.x, 0.0));
    t1 = min(t1, box.y);
  } else {
    discard;
  }
  let th = max(t1 - t0, 0.0);
  return FSOut(vec4f(th * lodThicknessScale(in.weight), 0.0, 0.0, 1.0));
}`;

const FILTER_DIR_WGSL = /* wgsl */`
struct Dir {
  off : vec2f,
  range : f32,
  ptR : f32,
  focal : f32,
  gaussStep : f32,
  depthRadiusScale : f32,
  depthMaxRadiusPx : f32,
};
`;

// ---- narrow-range 1D dynamique asymétrique (Truong & Yuksel, PACMCGIT / i3D 2018) : H puis V ----
export const blurDProgram = (taps: number) => /* wgsl */`
${FILTER_DIR_WGSL}
@group(0) @binding(0) var samp : sampler;
@group(0) @binding(1) var tex  : texture_2d<f32>;
@group(0) @binding(2) var<uniform> D : Dir;
struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) uv : vec2f,
};
@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VSOut {
  var x : f32 = -1.0; if (vi == 1u || vi == 3u) { x = 1.0; }
  var y : f32 = -1.0; if (vi >= 2u)             { y = 1.0; }
  var o : VSOut;
  o.pos = vec4f(x, y, 0.0, 1.0);
  o.uv  = vec2f((x + 1.0) * 0.5, (y + 1.0) * 0.5);
  return o;
}
struct FOut { @location(0) col : vec4f };
@fragment
fn fs(in: VSOut) -> FOut {
  // WebGPU : (0,0) texel = haut-gauche du framebuffer, alors que l'UV
  // interpolé depuis le NDC a v=0 en bas. Sans ce retournement le flou
  // lit la rangée opposée.
  let uv = vec2f(in.uv.x, 1.0 - in.uv.y);
  let dim = vec2i(textureDimensions(tex));
  let c = textureLoad(tex, clamp(vec2i(uv * vec2f(dim)), vec2i(0), dim - 1), 0);
  if (c.r < 0.4) { return FOut(vec4f(0.0)); }
  let isolation = clamp(c.g, 0.0, 1.0);
  let owner = clamp(round(c.b), 0.0, 2.0);
  if (owner > 0.5) { return FOut(vec4f(c.r, isolation, owner, 1.0)); }
  let lim = max(D.range, 0.5);
  let radiusPx = clamp(
    D.focal * max(D.ptR, 1.0) / max(c.r, 1.0) * D.depthRadiusScale,
    2.0, D.depthMaxRadiusPx);
  let tapScale = radiusPx / f32(${taps});
  let sigma = max(radiusPx / 3.0, 1.0);
  let invTwoSigma2 = 0.5 / (sigma * sigma);
  // Bande étroite asymétrique adaptative [lower, upper] (Truong & Yuksel 2018) :
  // l'arrière-plan (> upper) est rejeté ; l'avant-plan (< lower) est clampé à lower.
  let threshold = lim * 0.55;
  let hardMin = c.r - threshold * 1.5;
  let hardMax = c.r + threshold * 1.5;
  var lower = c.r - threshold;
  var upper = c.r + threshold;
  var sd = c.r;
  var sw = 1.0;
  for (var k : i32 = 1; k <= ${taps}; k++) {
    let fk = f32(k);
    let distPx = fk * tapScale;
    let spatialW = exp(-distPx * distPx * invTwoSigma2);
    for (var dir : i32 = -1; dir <= 1; dir += 2) {
      let suv = uv + D.off * (f32(dir) * distPx);
      let s = textureLoad(tex, clamp(vec2i(suv * vec2f(dim)), vec2i(0), dim - 1), 0);
      if (s.r < 0.4 || s.b > 0.5 || s.r > upper) { continue; }
      let w = spatialW * (1.0 - clamp(s.g, 0.0, 1.0));
      if (w <= 1e-5) { continue; }
      if (s.r < lower) {
        let fgW = w * 0.35;
        sd += lower * fgW;
        sw += fgW;
      } else {
        sd += s.r * w;
        sw += w;
        upper = min(hardMax, max(upper, s.r + threshold));
        lower = max(hardMin, min(lower, s.r - threshold * 0.5));
      }
    }
  }
  let filtered = sd / max(sw, 1e-4);
  return FOut(vec4f(mix(filtered, c.r, isolation), isolation, owner, 1.0));
}`;

export const narrowRangeProgram = blurDProgram;

/** Projective Mean Curvature Flow (van der Laan, Green & Sainz, i3D 2009) :
 * calcule la courbure moyenne 3D H avec métrique perspective D = zx²+zy²+(Cz)²
 * et n'aplatit que les calottes convexes, en préservant vallées et silhouettes. */
export const curvatureFlowProgram = /* wgsl */`
${FILTER_DIR_WGSL}
@group(0) @binding(0) var samp : sampler;
@group(0) @binding(1) var tex  : texture_2d<f32>;
@group(0) @binding(2) var<uniform> D : Dir;
struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) uv : vec2f,
};
@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VSOut {
  var x : f32 = -1.0; if (vi == 1u || vi == 3u) { x = 1.0; }
  var y : f32 = -1.0; if (vi >= 2u)             { y = 1.0; }
  var o : VSOut;
  o.pos = vec4f(x, y, 0.0, 1.0);
  o.uv  = vec2f((x + 1.0) * 0.5, (y + 1.0) * 0.5);
  return o;
}
struct FOut { @location(0) col : vec4f };
fn cfSampleValid(s : vec4f, z : f32, lim : f32) -> bool {
  return s.r > 0.4 && s.b < 0.5 && abs(s.r - z) < lim;
}
@fragment
fn fs(in: VSOut) -> FOut {
  let uv = vec2f(in.uv.x, 1.0 - in.uv.y);
  let dim = vec2i(textureDimensions(tex));
  let c = textureLoad(tex, clamp(vec2i(uv * vec2f(dim)), vec2i(0), dim - 1), 0);
  if (c.r < 0.4) { return FOut(vec4f(0.0)); }
  let isolation = clamp(c.g, 0.0, 1.0);
  let owner = clamp(round(c.b), 0.0, 2.0);
  if (owner > 0.5) { return FOut(vec4f(c.r, isolation, owner, 1.0)); }
  let lim = max(D.range, 0.5);
  let z = c.r;
  let rPx = D.focal * max(D.ptR, 1.0) / max(z, 1.0);
  let cfPx = clamp(rPx * 0.28, 2.2, 4.0);
  let ox = vec2f(D.off.x, 0.0) * cfPx;
  let oy = vec2f(0.0, D.off.y) * cfPx;
  let sR = textureLoad(tex, clamp(vec2i((uv + ox) * vec2f(dim)), vec2i(0), dim - 1), 0);
  let sL = textureLoad(tex, clamp(vec2i((uv - ox) * vec2f(dim)), vec2i(0), dim - 1), 0);
  let sU = textureLoad(tex, clamp(vec2i((uv + oy) * vec2f(dim)), vec2i(0), dim - 1), 0);
  let sD = textureLoad(tex, clamp(vec2i((uv - oy) * vec2f(dim)), vec2i(0), dim - 1), 0);
  if (!cfSampleValid(sR, z, lim) || !cfSampleValid(sL, z, lim)
      || !cfSampleValid(sU, z, lim) || !cfSampleValid(sD, z, lim)) {
    return FOut(vec4f(z, isolation, 0.0, 1.0));
  }
  let sRU = textureLoad(tex, clamp(vec2i((uv + ox + oy) * vec2f(dim)), vec2i(0), dim - 1), 0);
  let sLU = textureLoad(tex, clamp(vec2i((uv - ox + oy) * vec2f(dim)), vec2i(0), dim - 1), 0);
  let sRD = textureLoad(tex, clamp(vec2i((uv + ox - oy) * vec2f(dim)), vec2i(0), dim - 1), 0);
  let sLD = textureLoad(tex, clamp(vec2i((uv - ox - oy) * vec2f(dim)), vec2i(0), dim - 1), 0);
  let zx = 0.5 * (sR.r - sL.r);
  let zy = 0.5 * (sU.r - sD.r);
  let zxx = sR.r + sL.r - 2.0 * z;
  let zyy = sU.r + sD.r - 2.0 * z;
  var zxy = 0.0;
  if (cfSampleValid(sRU, z, lim) && cfSampleValid(sLU, z, lim)
      && cfSampleValid(sRD, z, lim) && cfSampleValid(sLD, z, lim)) {
    zxy = 0.25 * (sRU.r - sLU.r - sRD.r + sLD.r);
  }
  let invFocal = cfPx / max(D.focal, 1.0);
  let cz = invFocal * z;
  let cz2 = cz * cz;
  let metricD = zx * zx + zy * zy + cz2;
  let dDx = 2.0 * (zx * zxx + zy * zxy) + 2.0 * invFocal * invFocal * z * zx;
  let dDy = 2.0 * (zx * zxy + zy * zyy) + 2.0 * invFocal * invFocal * z * zy;
  let Ex = 0.5 * zx * dDx - zxx * metricD;
  let Ey = 0.5 * zy * dDy - zyy * metricD;
  let meanCurvature = -(Ex + Ey) / (2.0 * pow(max(metricD, 1e-6), 1.5));
  let k = clamp(max(meanCurvature * cz2, 0.0) * 0.45, 0.0, max(D.ptR, 1.0) * 0.42);
  return FOut(vec4f(mix(c.r + k, c.r, isolation), isolation, 0.0, 1.0));
}`;

/** Gaussienne 1D pour l'épaisseur (pas de porte NR : on veut fondre les cordes). */
export const gaussProgram = (taps: number) => /* wgsl */`
${FILTER_DIR_WGSL}
@group(0) @binding(0) var samp : sampler;
@group(0) @binding(1) var tex  : texture_2d<f32>;
@group(0) @binding(2) var<uniform> D : Dir;
struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) uv : vec2f,
};
@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VSOut {
  var x : f32 = -1.0; if (vi == 1u || vi == 3u) { x = 1.0; }
  var y : f32 = -1.0; if (vi >= 2u)             { y = 1.0; }
  var o : VSOut;
  o.pos = vec4f(x, y, 0.0, 1.0);
  o.uv  = vec2f((x + 1.0) * 0.5, (y + 1.0) * 0.5);
  return o;
}
struct FOut { @location(0) col : vec4f };
@fragment
fn fs(in: VSOut) -> FOut {
  let uv = vec2f(in.uv.x, 1.0 - in.uv.y);
  let c  = textureSampleLevel(tex, samp, uv, 0.0);
  if (c.r < 0.01) { return FOut(vec4f(0.0)); }
  let stepPx = max(D.gaussStep, 1.0);
  var sd = c.r;
  var sw = 1.0;
  for (var k : i32 = -${taps}; k <= ${taps}; k++) {
    if (k == 0) { continue; }
    let fk = f32(k);
    let s  = textureSampleLevel(tex, samp, uv + D.off * fk * stepPx, 0.0);
    if (s.r < 0.01) { continue; }
    let w = exp(-fk * fk * 0.08);
    sd += s.r * w;
    sw += w;
  }
  return FOut(vec4f(sd / max(sw, 1e-4), 0.0, 0.0, 1.0));
}`;

const FSQ3 = `
struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) uv : vec2f,
};
@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VSOut {
  var x : f32 = -1.0; if (vi == 1u || vi == 3u) { x = 1.0; }
  var y : f32 = -1.0; if (vi >= 2u)             { y = 1.0; }
  var o : VSOut;
  o.pos = vec4f(x, y, 0.0, 1.0);
  o.uv  = vec2f((x + 1.0) * 0.5, (y + 1.0) * 0.5);
  return o;
}
`;

/** Extracteur bloom 3D : luminance LDR, quart de résolution. */
export const bloomBright3Program = /* wgsl */`
@group(0) @binding(0) var samp : sampler;
@group(0) @binding(1) var tex  : texture_2d<f32>;
${FSQ3}
struct FOut { @location(0) col : vec4f };
@fragment
fn fs(in: VSOut) -> FOut {
  let uv = vec2f(in.uv.x, 1.0 - in.uv.y);
  let c = textureSampleLevel(tex, samp, uv, 0.0).rgb;
  let lum = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  let t = max(lum - 0.72, 0.0);
  return FOut(vec4f(c * (t / max(lum, 1e-4)) * 1.35, 1.0));
}`;

/** Flou gaussien RGB (séparé H/V). */
export const bloomBlur3Program = /* wgsl */`
struct Dir { off : vec2f, range : f32, amt : f32 };
@group(0) @binding(0) var samp : sampler;
@group(0) @binding(1) var tex  : texture_2d<f32>;
@group(0) @binding(2) var<uniform> D : Dir;
${FSQ3}
struct FOut { @location(0) col : vec4f };
@fragment
fn fs(in: VSOut) -> FOut {
  let uv = vec2f(in.uv.x, 1.0 - in.uv.y);
  var acc = vec3f(0.0);
  var wsum = 0.0;
  for (var k : i32 = -6; k <= 6; k++) {
    let fk = f32(k);
    let w = exp(-fk * fk * 0.12);
    acc += textureSampleLevel(tex, samp, uv + D.off * fk, 0.0).rgb * w;
    wsum += w;
  }
  return FOut(vec4f(acc / max(wsum, 1e-4), 1.0));
}`;

export const bloomComp3Program = /* wgsl */`
struct Dir { off : vec2f, range : f32, amt : f32 };
@group(0) @binding(0) var samp : sampler;
@group(0) @binding(1) var tex  : texture_2d<f32>;
@group(0) @binding(2) var<uniform> D : Dir;
${FSQ3}
struct FOut { @location(0) col : vec4f };
@fragment
fn fs(in: VSOut) -> FOut {
  let uv = vec2f(in.uv.x, 1.0 - in.uv.y);
  let b = textureSampleLevel(tex, samp, uv, 0.0).rgb;
  return FOut(vec4f(b * max(D.amt, 0.0) * 0.42, 1.0));
}`;

/** Accumulation temporelle LDR : clamp de voisinage + rejet de profondeur. */
export const temporalResolve3Program = /* wgsl */`
struct TemporalParams {
  historyWeight : f32,
  depthThreshold : f32,
  bodyCount : f32,
  previousBodyCount : f32,
  prevVp : mat4x4f,
  prevCam : vec4f,
};
struct R3P {
  vp     : mat4x4f,
  camPos : vec4f,
  right  : vec4f,
  up     : vec4f,
  fwd    : vec4f,
};
@group(0) @binding(0) var samp : sampler;
@group(0) @binding(1) var currentCol : texture_2d<f32>;
@group(0) @binding(2) var historyCol : texture_2d<f32>;
@group(0) @binding(3) var currentDepth : texture_2d<f32>;
@group(0) @binding(4) var historyDepth : texture_2d<f32>;
@group(0) @binding(5) var<uniform> T : TemporalParams;
@group(0) @binding(6) var<uniform> R : R3P;
@group(0) @binding(7) var<storage, read> currentBodies : array<vec4f>;
@group(0) @binding(8) var<storage, read> previousBodies : array<vec4f>;
${FSQ3}
struct FOut {
  @location(0) display : vec4f,
  @location(1) history : vec4f,
};
fn framebufferSize() -> vec2f {
  return max(round(vec2f(R.up.w, R.fwd.w)), vec2f(1.0));
}
fn currentRay(uvFb : vec2f) -> vec3f {
  let size = framebufferSize();
  let jitterPx = vec2f(R.up.w, R.fwd.w) - size;
  let jitterNdc = jitterPx * 2.0 / size;
  let ndc = vec2f(uvFb.x, 1.0 - uvFb.y) * 2.0 - 1.0 - jitterNdc;
  return normalize(
    R.fwd.xyz
    + R.right.xyz * ndc.x * R.camPos.w * R.right.w
    + R.up.xyz * ndc.y * R.camPos.w
  );
}
fn temporalBodyReactive(world : vec3f) -> f32 {
  let currentCount = min(u32(max(T.bodyCount, 0.0)), ${MAX_BODIES}u);
  let previousCount = min(u32(max(T.previousBodyCount, 0.0)), ${MAX_BODIES}u);
  let count = max(currentCount, previousCount);
  var reactive = 0.0;
  for (var i = 0u; i < count; i++) {
    let currentActive = i < currentCount;
    let previousActive = i < previousCount;
    let current = currentBodies[i * 4u];
    let previous = previousBodies[i * 4u];
    var proximity = 0.0;
    if (currentActive) {
      let visualRadius = abs(current.w) * select(1.35, 1.82, current.w > 0.0);
      proximity = max(proximity, 1.0 - smoothstep(
        visualRadius * 0.88, visualRadius * 1.14, length(world - current.xyz)
      ));
    }
    if (previousActive) {
      let visualRadius = abs(previous.w) * select(1.35, 1.82, previous.w > 0.0);
      proximity = max(proximity, 1.0 - smoothstep(
        visualRadius * 0.88, visualRadius * 1.14, length(world - previous.xyz)
      ));
    }
    var motion = select(1.0, 0.0, currentActive == previousActive);
    if (currentActive && previousActive) {
      var currentQ = currentBodies[i * 4u + 3u];
      var previousQ = previousBodies[i * 4u + 3u];
      currentQ *= inverseSqrt(max(dot(currentQ, currentQ), 1e-8));
      previousQ *= inverseSqrt(max(dot(previousQ, previousQ), 1e-8));
      let orientationDelta = sqrt(max(0.0, 1.0 - pow(abs(dot(currentQ, previousQ)), 2.0)));
      let poseDelta = length(current.xyz - previous.xyz)
        + max(abs(current.w), abs(previous.w)) * orientationDelta;
      motion = smoothstep(0.015, 0.65, poseDelta);
    }
    reactive = max(reactive, proximity * motion);
  }
  return clamp(reactive, 0.0, 1.0);
}
@fragment
fn fs(in: VSOut) -> FOut {
  let uv = vec2f(in.uv.x, 1.0 - in.uv.y);
  let dim = vec2f(textureDimensions(currentCol));
  let px = 1.0 / max(dim, vec2f(1.0));
  let c = textureSampleLevel(currentCol, samp, uv, 0.0);
  if (T.historyWeight <= 0.001) {
    let out = vec4f(c.rgb, 1.0);
    return FOut(out, out);
  }
  let cR = textureSampleLevel(currentCol, samp, uv + vec2f(px.x, 0.0), 0.0).rgb;
  let cL = textureSampleLevel(currentCol, samp, uv - vec2f(px.x, 0.0), 0.0).rgb;
  let cU = textureSampleLevel(currentCol, samp, uv + vec2f(0.0, px.y), 0.0).rgb;
  let cD = textureSampleLevel(currentCol, samp, uv - vec2f(0.0, px.y), 0.0).rgb;
  let lo = min(c.rgb, min(min(cR, cL), min(cU, cD)));
  let hi = max(c.rgb, max(max(cR, cL), max(cU, cD)));
  let d = textureSampleLevel(currentDepth, samp, uv, 0.0).r;
  // Une direction très lointaine permet aussi de stabiliser le décor et le ciel.
  let rayDistance = select(1000.0, d, d > 0.4);
  let world = R.camPos.xyz + currentRay(uv) * rayDistance;
  let prevClip = T.prevVp * vec4f(world, 1.0);
  let prevNdc = prevClip.xy / max(abs(prevClip.w), 1e-5);
  let prevUv = vec2f(prevNdc.x * 0.5 + 0.5, 0.5 - prevNdc.y * 0.5);
  let inBounds = prevClip.w > 0.0
    && all(prevUv >= vec2f(0.0))
    && all(prevUv <= vec2f(1.0));
  let h = textureSampleLevel(historyCol, samp, prevUv, 0.0);
  let hClamped = clamp(h.rgb, lo - vec3f(0.015), hi + vec3f(0.015));
  let hd = textureSampleLevel(historyDepth, samp, prevUv, 0.0).r;
  let bothEmpty = d <= 0.4 && hd <= 0.4;
  let bothWater = d > 0.4 && hd > 0.4;
  let expectedPrevDist = length(world - T.prevCam.xyz);
  let depthGate = max(T.depthThreshold, expectedPrevDist * 0.012);
  let sameSurface = bothWater && abs(expectedPrevDist - hd) < depthGate;
  let historyOk = inBounds && h.a > 0.5 && (bothEmpty || sameSurface);
  let contrast = length(hi - lo);
  let bodyReactive = temporalBodyReactive(world);
  let stableWeight = T.historyWeight * (1.0 - smoothstep(0.32, 1.10, contrast))
    * (1.0 - bodyReactive);
  let w = select(0.0, clamp(stableWeight, 0.0, 0.82), historyOk);
  let resolved = mix(c.rgb, hClamped, w);
  let out = vec4f(resolved, 1.0);
  return FOut(out, out);
}`;
