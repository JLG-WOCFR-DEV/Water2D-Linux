// ---------- R5: foam as one layer (after Akinci et al. 2013, "Screen space foam rendering") ----------
// The foam patches are not blended one over another, which showed each patch's outline: their light and coverage are
// summed into one buffer, and the composite turns the summed coverage into opacity, 1 - exp(-k c). Overlapping patches
// then merge with no seam, thin foam stays lace and piled-up foam goes solid white.
@group(0) @binding(48) var foamLayer: texture_2d<f32>; // summed foam light (rgb) and coverage (a)
@group(0) @binding(49) var foamNearest: texture_2d<f32>; // distance from the eye to the nearest foam (m), FOAM_NONE where none
const FOAM_NONE = 60000.0; // m, beyond any scene (and within half floats)
const FOAM_OPACITY = 1.6; // per unit of summed coverage (visual choice: one fresh patch alone covers about three quarters)
struct FoamOut { @location(0) layer: vec4f, @location(1) nearest: f32 }
@fragment
fn foamSplatFs(in: SpriteOut) -> FoamOut {
  if (in.style.x != 1.0) { discard; }
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0 || spriteHidden(in)) { discard; }
  let layer = foamPatch(in, r2, normalize(F.eye.xyz - in.world));
  if (layer.a < 0.004) { discard; }
  return FoamOut(layer, select(FOAM_NONE, distance(F.eye.xyz, in.world), layer.a > 0.05)); // the nearest wins (min blend)
}
// Opacity of the foam layer at a pixel for a thing `seen` metres from the eye: the foam hides it only from behind.
fn foamCover(pixel: vec2i, seen: f32) -> f32 {
  if (seen <= textureLoad(foamNearest, pixel, 0).x) { return 0.0; }
  return 1.0 - exp(-FOAM_OPACITY * F.styleWater.w * textureLoad(foamLayer, pixel, 0).a);
}
@fragment
fn foamShadeFs(@builtin(position) fragment: vec4f) -> @location(0) vec4f {
  let summed = textureLoad(foamLayer, vec2i(fragment.xy), 0);
  if (summed.a < 1e-3) { discard; }
  // Thin foam lets a subtle aqua tint from the water beneath bleed through; piled-up foam turns crisp creamy white.
  let tint = mix(vec3f(0.84, 0.94, 0.98), vec3f(1.0), smoothstep(0.15, 0.9, summed.a));
  return vec4f((summed.rgb / summed.a) * tint, 1.0 - exp(-FOAM_OPACITY * F.styleWater.w * summed.a));
}

