// V2-13 water surface, tier 1: screen-space fluid rendering over APIC particles, composited with an
// analytically ray-traced tank (tiled floor, glass walls, table, sky), in the spirit of Evan Wallace's WebGL Water.
// World units: metres, Y up. Particle buffer: 5 vec4 per particle, position in grid cells in the first.

struct Frame {
  view: mat4x4f,
  proj: mat4x4f,
  invView: mat4x4f,
  invProj: mat4x4f,
  eye: vec4f,       // xyz, debug view (0 none, 1 thickness, 2 depth coverage)
  viewport: vec4f,  // width, height, 1/width, 1/height (pixels)
  particle: vec4f,  // grid origin xyz (m), dx (m)
  sprite: vec4f,    // radius (m), thickness scale, near, far
  tankMin: vec4f,   // interior min (m), glass thickness (m)
  tankMax: vec4f,   // interior max (m), body slots
  sun: vec4f,       // direction towards the sun, intensity
  absorb: vec4f,    // absorption per metre (rgb), unused
  scatter: vec4f,   // in-scattered colour (rgb), strength
}

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> particles: array<vec4f>;

struct SpriteOut { @builtin(position) clip: vec4f, @location(0) uv: vec2f, @location(1) viewCenter: vec3f }

@vertex
fn spriteVs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> SpriteOut {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let corner = corners[v];
  let world = F.particle.xyz + particles[i * 5u].xyz * F.particle.w;
  let viewCenter = (F.view * vec4f(world, 1.0)).xyz;
  var out: SpriteOut;
  out.clip = F.proj * vec4f(viewCenter + vec3f(corner * F.sprite.x, 0.0), 1.0);
  out.uv = corner;
  out.viewCenter = viewCenter;
  return out;
}

struct DepthOut { @location(0) depth: f32, @builtin(frag_depth) fragDepth: f32 }

@fragment
fn depthFs(in: SpriteOut) -> DepthOut {
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0) { discard; }
  let viewPoint = in.viewCenter + vec3f(in.uv * F.sprite.x, sqrt(1.0 - r2) * F.sprite.x);
  let clip = F.proj * vec4f(viewPoint, 1.0);
  var out: DepthOut;
  out.depth = -viewPoint.z;
  out.fragDepth = clip.z / clip.w;
  return out;
}

@fragment
fn thicknessFs(in: SpriteOut) -> @location(0) vec4f {
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0) { discard; }
  return vec4f(2.0 * sqrt(1.0 - r2) * F.sprite.x * F.sprite.y, 0.0, 0.0, 0.0);
}

// ---------- depth smoothing: separable bilateral filter, kernel sized by the projected particle radius ----------
struct Pass { direction: vec4f } // xy direction, z = 1 for the vertical pass
@group(0) @binding(2) var depthIn: texture_2d<f32>;
@group(0) @binding(3) var depthOut: texture_storage_2d<r32float, write>;
@group(0) @binding(4) var<uniform> pass_: Pass;

@compute @workgroup_size(8, 8)
fn smoothDepth(@builtin(global_invocation_id) gid: vec3u) {
  let size = textureDimensions(depthIn);
  if (gid.x >= size.x || gid.y >= size.y) { return; }
  let center = textureLoad(depthIn, vec2i(gid.xy), 0).x;
  if (center >= F.sprite.w * 0.99) { textureStore(depthOut, vec2i(gid.xy), vec4f(center)); return; }
  let projected = F.sprite.x * F.proj[1][1] * 0.5 * F.viewport.y / center;
  let radius = i32(clamp(projected * 3.0, 2.0, 24.0));
  let sigma = max(f32(radius) * 0.5, 1.0);
  let range = F.sprite.x * 2.5;
  var sum = 0.0;
  var total = 0.0;
  for (var k = -radius; k <= radius; k++) {
    let q = clamp(vec2i(gid.xy) + k * vec2i(pass_.direction.xy), vec2i(0), vec2i(size) - 1);
    let d = textureLoad(depthIn, q, 0).x;
    if (d >= F.sprite.w * 0.99) { continue; }
    let spatial = exp(-f32(k * k) / (2.0 * sigma * sigma));
    let dz = (d - center) / range;
    let w = spatial * exp(-dz * dz);
    sum += d * w;
    total += w;
  }
  textureStore(depthOut, vec2i(gid.xy), vec4f(select(center, sum / total, total > 0.0)));
}

// ---------- composite ----------
@group(0) @binding(5) var smoothedDepth: texture_2d<f32>;
@group(0) @binding(6) var thickness: texture_2d<f32>;
struct Body { posRadius: vec4f, velocity: vec4f, props: vec4f, grabTarget: vec4f, colour: vec4f }
@group(0) @binding(7) var<storage, read> bodies: array<Body, 8>;

// Nearest rigid sphere along a ray: (t, index), t = 1e9 when none. Body data is in grid cells.
fn bodyHit(origin: vec3f, direction: vec3f) -> vec2f {
  var best = vec2f(1e9, -1.0);
  for (var i = 0u; i < u32(F.tankMax.w); i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5) { continue; }
    let c = F.particle.xyz + b.posRadius.xyz * F.particle.w;
    let r = b.posRadius.w * F.particle.w;
    let oc = origin - c;
    let half_b = dot(oc, direction);
    let disc = half_b * half_b - (dot(oc, oc) - r * r);
    if (disc < 0.0) { continue; }
    let t = -half_b - sqrt(disc);
    if (t > 1e-4 && t < best.x) { best = vec2f(t, f32(i)); }
  }
  return best;
}
fn shadeBody(index: u32, point: vec3f, direction: vec3f) -> vec3f {
  let b = bodies[index];
  let c = F.particle.xyz + b.posRadius.xyz * F.particle.w;
  let n = normalize(point - c);
  let sun = normalize(F.sun.xyz);
  let rim = pow(1.0 - max(dot(-direction, n), 0.0), 3.0) * 0.25;
  let specular = pow(max(dot(reflect(direction, n), sun), 0.0), 40.0) * 0.35 * F.sun.w;
  return b.colour.rgb * (0.30 + 0.70 * max(dot(n, sun), 0.0)) + vec3f(rim + specular);
}

@vertex
fn fullscreenVs(@builtin(vertex_index) v: u32) -> @builtin(position) vec4f {
  var points = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(points[v], 0.0, 1.0);
}

fn sky(direction: vec3f) -> vec3f {
  let t = clamp(direction.y * 0.5 + 0.5, 0.0, 1.0);
  var colour = mix(vec3f(0.86, 0.90, 0.95), vec3f(0.36, 0.55, 0.82), pow(t, 1.5));
  let sun = max(dot(direction, normalize(F.sun.xyz)), 0.0);
  colour += vec3f(1.0, 0.95, 0.85) * (pow(sun, 900.0) * 18.0 + pow(sun, 12.0) * 0.12) * F.sun.w;
  return colour;
}

fn lambert(normal: vec3f) -> f32 { return 0.35 + 0.65 * max(dot(normal, normalize(F.sun.xyz)), 0.0); }

// Slab test against an axis-aligned box: returns (tEnter, tExit).
fn boxHit(origin: vec3f, direction: vec3f, lo: vec3f, hi: vec3f) -> vec2f {
  let inv = 1.0 / direction;
  let t0 = (lo - origin) * inv;
  let t1 = (hi - origin) * inv;
  let tMin = min(t0, t1);
  let tMax = max(t0, t1);
  return vec2f(max(max(tMin.x, tMin.y), tMin.z), min(min(tMax.x, tMax.y), tMax.z));
}

fn tiles(p: vec3f) -> vec3f {
  let cell = fract(p.xz / 0.05);
  let grout = step(0.06, cell.x) * step(0.06, cell.y) * step(cell.x, 0.94) * step(cell.y, 0.94);
  let tone = 0.95 + 0.05 * sin(dot(floor(p.xz / 0.05), vec2f(12.9898, 78.233)));
  return mix(vec3f(0.55, 0.62, 0.66), vec3f(0.82, 0.90, 0.93) * tone, grout);
}

// Background seen outside the tank (table plane and sky).
fn outside(origin: vec3f, direction: vec3f) -> vec3f {
  let tableY = F.tankMin.y - F.tankMin.w;
  if (direction.y < -1e-4) {
    let t = (tableY - origin.y) / direction.y;
    if (t > 0.0) {
      let p = origin + direction * t;
      let grain = 1.0;
      let shadow = select(1.0, 0.72, all(abs(p.xz - 0.5 * (F.tankMin.xz + F.tankMax.xz)) < 0.5 * (F.tankMax.xz - F.tankMin.xz) + 0.03));
      let fade = exp(-0.25 * t);
      return mix(sky(direction), vec3f(0.78, 0.75, 0.70) * grain * lambert(vec3f(0.0, 1.0, 0.0)) * shadow, fade);
    }
  }
  return sky(direction);
}

// Ray starting inside the tank interior: tiled floor, or through a glass wall to the outside.
fn insideTank(origin: vec3f, direction: vec3f) -> vec3f {
  let hit = boxHit(origin, direction, F.tankMin.xyz, F.tankMax.xyz);
  let body = bodyHit(origin, direction);
  if (body.y >= 0.0 && body.x < hit.y) { return shadeBody(u32(body.y), origin + direction * body.x, direction); }
  let p = origin + direction * hit.y;
  if (p.y <= F.tankMin.y + 1e-4) { return tiles(p) * lambert(vec3f(0.0, 1.0, 0.0)); }
  if (p.y >= F.tankMax.y - 1e-4) { return sky(direction); }
  return outside(p, direction) * vec3f(0.94, 0.97, 0.97); // through glass
}

// Camera ray without water: through the tank if it hits it, otherwise the room.
fn scene(origin: vec3f, direction: vec3f) -> vec3f {
  let hit = boxHit(origin, direction, F.tankMin.xyz, F.tankMax.xyz);
  let body = bodyHit(origin, direction);
  if (body.y >= 0.0 && (!(hit.x < hit.y && hit.y > 0.0) || body.x < hit.y)) {
    return shadeBody(u32(body.y), origin + direction * body.x, direction) * select(1.0, 0.96, hit.x > 0.0 && hit.x < body.x);
  }
  if (hit.x < hit.y && hit.y > 0.0) {
    let start = origin + direction * max(hit.x, 0.0);
    return insideTank(start + direction * 1e-4, direction) * select(1.0, 0.96, hit.x > 0.0);
  }
  return outside(origin, direction);
}

fn viewPosition(pixel: vec2f, depth: f32) -> vec3f {
  let ndc = vec2f(pixel.x * F.viewport.z * 2.0 - 1.0, 1.0 - pixel.y * F.viewport.w * 2.0);
  let farPoint = F.invProj * vec4f(ndc, 1.0, 1.0);
  let ray = farPoint.xyz / farPoint.w;
  return ray * (depth / -ray.z);
}

fn depthAt(pixel: vec2i) -> f32 {
  let size = vec2i(textureDimensions(smoothedDepth));
  return textureLoad(smoothedDepth, clamp(pixel, vec2i(0), size - 1), 0).x;
}

fn tonemap(colour: vec3f) -> vec3f {
  let x = colour * 0.9;
  let mapped = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  return pow(mapped, vec3f(1.0 / 2.2));
}

@fragment
fn compositeFs(@builtin(position) fragment: vec4f) -> @location(0) vec4f {
  let pixel = vec2i(fragment.xy);
  let ndc = vec2f(fragment.x * F.viewport.z * 2.0 - 1.0, 1.0 - fragment.y * F.viewport.w * 2.0);
  let farWorld = F.invView * (F.invProj * vec4f(ndc, 1.0, 1.0));
  let direction = normalize(farWorld.xyz / farWorld.w - F.eye.xyz);
  var colour = scene(F.eye.xyz, direction);
  let depth = depthAt(pixel);
  if (F.eye.w > 0.5) {
    let value = select(f32(depth < F.sprite.w * 0.99), textureLoad(thickness, pixel, 0).x * 2.5, F.eye.w < 1.5);
    return vec4f(vec3f(clamp(value, 0.0, 1.0)), 1.0);
  }
  let tankHit = boxHit(F.eye.xyz, direction, F.tankMin.xyz - F.tankMin.w, F.tankMax.xyz + vec3f(F.tankMin.w, 0.0, F.tankMin.w));
  let frontBody = bodyHit(F.eye.xyz, direction);
  let waterDistance = select(1e9, length(viewPosition(fragment.xy, depth)), depth < F.sprite.w * 0.99);
  if (depth < F.sprite.w * 0.99 && frontBody.x > waterDistance) {
    let p = viewPosition(fragment.xy, depth);
    // normal from the smoothed depth, choosing the smaller one-sided difference on each axis
    let px = viewPosition(fragment.xy + vec2f(1.0, 0.0), depthAt(pixel + vec2i(1, 0))) - p;
    let nx = p - viewPosition(fragment.xy - vec2f(1.0, 0.0), depthAt(pixel - vec2i(1, 0)));
    let py = viewPosition(fragment.xy + vec2f(0.0, 1.0), depthAt(pixel + vec2i(0, 1))) - p;
    let ny = p - viewPosition(fragment.xy - vec2f(0.0, 1.0), depthAt(pixel - vec2i(0, 1)));
    let dx = select(nx, px, abs(px.z) < abs(nx.z));
    let dy = select(ny, py, abs(py.z) < abs(ny.z));
    var viewNormal = normalize(cross(dy, dx));
    if (viewNormal.z < 0.0) { viewNormal = -viewNormal; }
    let world = (F.invView * vec4f(p, 1.0)).xyz;
    var normal = normalize((F.invView * vec4f(viewNormal, 0.0)).xyz);
    var cosine = clamp(dot(-direction, normal), 0.0, 1.0);
    var fresnel = 0.02 + 0.98 * pow(1.0 - cosine, 5.0);
    // Water resting against a glass pane: the interface is water-glass, not water-air. A parallel pane does not
    // change the direction from air to water, and its small reflection is drawn with the glass below.
    let interior = boxHit(F.eye.xyz, direction, F.tankMin.xyz, F.tankMax.xyz);
    if (interior.x > 0.0 && interior.x < interior.y) {
      // which pane did the camera ray cross, and is the water point resting against that pane?
      let entry = F.eye.xyz + direction * interior.x;
      let toLo = abs(entry - F.tankMin.xyz);
      let toHi = abs(F.tankMax.xyz - entry);
      var pane = vec3f(0.0);
      var gap = 1e9;
      if (min(toLo.x, toHi.x) < 1e-3) { pane = vec3f(select(1.0, -1.0, toLo.x < toHi.x), 0.0, 0.0); gap = abs(world.x - entry.x); }
      else if (min(toLo.z, toHi.z) < 1e-3) { pane = vec3f(0.0, 0.0, select(1.0, -1.0, toLo.z < toHi.z)); gap = abs(world.z - entry.z); }
      if (gap < 1.5 * F.particle.w) {
        normal = pane;
        cosine = 1.0;
        fresnel = 0.0;
      }
    }
    let reflected = reflect(direction, normal);
    let refracted = refract(direction, normal, 1.0 / 1.333);
    let pathLength = max(textureLoad(thickness, pixel, 0).x, 0.0);
    let transmittance = exp(-F.absorb.rgb * pathLength);
    let behind = insideTank(world + refracted * 1e-3, select(direction, refracted, length(refracted) > 0.0));
    let body = behind * transmittance + F.scatter.rgb * F.scatter.w * (1.0 - transmittance.g);
    let specular = pow(max(dot(reflected, normalize(F.sun.xyz)), 0.0), 600.0) * 6.0 * F.sun.w;
    colour = mix(body, sky(reflected), fresnel) + vec3f(specular);
    if (tankHit.x > 0.0 && tankHit.x < tankHit.y) { colour *= 0.96; }
  }
  // glass: faint reflection on the front pane and a slim dark frame along the tank edges
  if (tankHit.x > 0.0 && tankHit.x < tankHit.y) {
    let q = F.eye.xyz + direction * tankHit.x;
    let lo = F.tankMin.xyz - F.tankMin.w;
    let hi = F.tankMax.xyz + vec3f(F.tankMin.w, 0.0, F.tankMin.w);
    let near = min(abs(q - lo), abs(hi - q));
    let edgeAxes = vec3f(step(near, vec3f(0.006)));
    if (edgeAxes.x + edgeAxes.y + edgeAxes.z >= 2.0) { colour = vec3f(0.12, 0.14, 0.16); }
    else { colour = colour + sky(reflect(direction, vec3f(0.0, 0.0, 1.0))) * 0.035; }
  }
  return vec4f(tonemap(colour), 1.0);
}
