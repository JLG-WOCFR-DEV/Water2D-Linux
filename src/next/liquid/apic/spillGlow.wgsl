// What each cell of the table remembers of its water, for the picture only: the water reads none of it. Packed beside the
// mark of the covered cells, in the one buffer the renderer reads.
//   A3b: how damp the wood is, whole under water, then drying at a steady pace once the water has drawn back.
//   K5: the light of the water (GlowField.ts holds that of the water in the vessel), raised by its speed and fading on its
//   own: a splash lights up, spreads and goes dark. Only once asked for.
struct Params {
  size: vec4u,   // cells, 1 with the light, damp lost per quantum (of DAMP), unused
  law: vec4f,    // share kept per quantum, speeds (m/s) where the light starts and where it is full, share covered per quantum
}
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> volume: array<u32>;
@group(0) @binding(2) var<storage, read> momentum: array<vec2i>; // units x 1/256 m/s
@group(0) @binding(3) var<storage, read_write> shown: array<u32>; // bit 0: covered; 1 to 15: damp; 16 to 31: light
const DAMP = 32767u;
const FULL = 65535.0;
const DARK = 0.002;
@compute @workgroup_size(64)
fn rememberTable(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.size.x) { return; }
  let units = volume[id.x]; let was = shown[id.x]; let covered = was & 1u;
  if (units == 0u) {
    let damp = (was >> 1u) & DAMP;
    if (was > 1u) { shown[id.x] = covered | ((damp - min(damp, P.size.z)) << 1u); }
    return;
  }
  var light = 0.0;
  if (P.size.y != 0u) {
    let kept = f32(was >> 16u) / FULL * P.law.x;
    let push = smoothstep(P.law.y, P.law.z, length(vec2f(momentum[id.x])) / (256.0 * f32(units)));
    light = kept + max(push - kept, 0.0) * P.law.w;
    if (light < DARK) { light = 0.0; }
  }
  shown[id.x] = covered | (DAMP << 1u) | (u32(light * FULL) << 16u);
}
