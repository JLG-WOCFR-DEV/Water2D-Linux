/** Ciel / IBL partagés SSFR + heightfield. Le bake vit dans `ibl.ts`. */
import { AGX_TONEMAP_WGSL } from './ssfrOptics3d';

export const ENV_SKY_WGSL = /* wgsl */`
${AGX_TONEMAP_WGSL}
fn envLatlong(d : vec3f) -> vec2f {
  let n = normalize(d);
  let u = 0.5 + atan2(n.z, n.x) / 6.28318530718;
  let v = 0.5 - asin(clamp(n.y, -1.0, 1.0)) / 3.14159265359;
  return vec2f(u - floor(u), clamp(v, 0.0, 1.0));
}
fn envSunDir(azDeg : f32, elDeg : f32) -> vec3f {
  let az = azDeg * 0.01745329252;
  let el = elDeg * 0.01745329252;
  let ce = cos(el);
  return normalize(vec3f(ce * cos(az), sin(el), ce * sin(az)));
}
fn envSky(d : vec3f) -> vec3f {
  return textureSampleLevel(iblSpec, iblSamp, envLatlong(d), 0.0).rgb;
}
fn envSkyRough(d : vec3f, roughness : f32) -> vec3f {
  let lod = clamp(roughness, 0.0, 1.0) * 4.0;
  return textureSampleLevel(iblSpec, iblSamp, envLatlong(d), lod).rgb;
}
fn envIrr(d : vec3f) -> vec3f {
  return textureSampleLevel(iblIrr, iblSamp, envLatlong(d), 0.0).rgb;
}
fn envAces(x : vec3f) -> vec3f {
  return clamp((x * (2.51 * x + vec3f(0.03))) / (x * (2.43 * x + vec3f(0.59)) + vec3f(0.14)), vec3f(0.0), vec3f(1.0));
}
// Same AgX display transform as the SSFR/hybrid filmicOut, so switching the
// 3D renderer does not change the colour response of a scene.
fn envFilmic(hdr : vec3f) -> vec3f {
  return agxTonemap(hdr);
}
fn envEdgeAo(uv : vec2f) -> f32 {
  let edge = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  return mix(0.52, 1.0, smoothstep(0.0, 0.11, edge));
}
`;
