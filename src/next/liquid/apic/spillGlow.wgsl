// K5: the light of the water spilled on the table (GlowField.ts holds that of the water in the vessel). One excitation per
// cell, raised by the speed of the water there and fading on its own: a splash lights up, spreads and goes dark. It is
// packed beside the mark of the covered cells, in the one buffer the renderer reads. The water reads none of it.
struct Params {
  size: vec4u,   // cells
  law: vec4f,    // share kept per quantum, speeds (m/s) where the light starts and where it is full, share covered per quantum
}
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> volume: array<u32>;
@group(0) @binding(2) var<storage, read> momentum: array<vec2i>; // units x 1/256 m/s
@group(0) @binding(3) var<storage, read_write> shown: array<u32>; // bit 0: covered; bits 8 to 31: excitation
const FULL = 16777215.0;
const DARK = 0.002;
@compute @workgroup_size(64)
fn exciteTable(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.size.x) { return; }
  let units = volume[id.x]; let covered = shown[id.x] & 1u;
  if (units == 0u) { shown[id.x] = covered; return; }
  let kept = f32(shown[id.x] >> 8u) / FULL * P.law.x;
  let push = smoothstep(P.law.y, P.law.z, length(vec2f(momentum[id.x])) / (256.0 * f32(units)));
  let light = kept + max(push - kept, 0.0) * P.law.w;
  shown[id.x] = covered | (u32(select(light, 0.0, light < DARK) * FULL) << 8u);
}
