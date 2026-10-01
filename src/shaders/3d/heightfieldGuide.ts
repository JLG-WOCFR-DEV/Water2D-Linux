/** Shared local guide sampling for surface selection and kernel provenance.
 * Requires ENV and waveState bindings in the consuming shader. */
export const HEIGHTFIELD_GUIDE_WGSL = /* wgsl */`
fn hfAvailable() -> bool { return ENV.hf.x > 1.5; }
fn hfEnabled() -> bool { return hfAvailable() && ENV.hf.z > 0.5; }
fn hfHeightAt(xz : vec2f) -> f32 {
  let n = u32(ENV.hf.x);
  if (n < 2u) { return 0.0; }
  let spanX = max(ENV.bmax.x - ENV.bmin.x, 1.0);
  let spanZ = max(ENV.bmax.z - ENV.bmin.z, 1.0);
  let u = clamp((xz.x - ENV.bmin.x) / spanX, 0.0, 1.0);
  let v = clamp((xz.y - ENV.bmin.z) / spanZ, 0.0, 1.0);
  let fx = u * f32(n - 1u);
  let fz = v * f32(n - 1u);
  let x0 = min(u32(fx), n - 2u);
  let z0 = min(u32(fz), n - 2u);
  let tx = clamp(fx - f32(x0), 0.0, 1.0);
  let tz = clamp(fz - f32(z0), 0.0, 1.0);
  let h00 = waveState[z0 * n + x0].x;
  let h10 = waveState[z0 * n + x0 + 1u].x;
  let h01 = waveState[(z0 + 1u) * n + x0].x;
  let h11 = waveState[(z0 + 1u) * n + x0 + 1u].x;
  return mix(mix(h00, h10, tx), mix(h01, h11, tx), tz);
}
fn hfNormalAt(xz : vec2f) -> vec3f {
  let n = max(ENV.hf.x, 2.0);
  let e = max((ENV.bmax.x - ENV.bmin.x) / (n - 1.0), 1.0);
  let hL = hfHeightAt(xz - vec2f(e, 0.0));
  let hR = hfHeightAt(xz + vec2f(e, 0.0));
  let hD = hfHeightAt(xz - vec2f(0.0, e));
  let hU = hfHeightAt(xz + vec2f(0.0, e));
  return normalize(vec3f(hL - hR, 2.0 * e, hD - hU));
}
`;
