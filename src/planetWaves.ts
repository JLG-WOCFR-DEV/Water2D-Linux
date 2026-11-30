// Spherical octahedral mapping & wave helpers for Mini-Planet Ocean + Water Ball.
// Keeps legacy Legendre table exports intact alongside real-time GPU octahedral PDE helpers.

export const ANGLES = 512;
export const TIMES = 512;
export const DURATION = 12;
export const PLANET_GRID_N = 192;

export function planetWaveTable(): Float32Array {
  const table = new Float32Array(ANGLES * TIMES);
  const modes = 32;
  for (let t = 0; t < TIMES; t++) {
    const age = DURATION * t / (TIMES - 1);
    const fade = Math.min(1, DURATION - age) * Math.exp(-0.24 * age);
    const weights = Array.from({ length: modes + 1 }, (_, l) => {
      const eigen = l * (l + 1);
      return (2 * l + 1) * Math.exp(-0.006 * eigen) * Math.cos(age * 1.1 * Math.sqrt(eigen)) * fade / 165;
    });
    for (let a = 0; a < ANGLES; a++) {
      const x = 2 * a / (ANGLES - 1) - 1;
      let prev = 1, curr = x, height = 0;
      for (let l = 1; l <= modes; l++) {
        height += weights[l] * curr;
        const next = ((2 * l + 1) * x * curr - l * prev) / (l + 1);
        prev = curr;
        curr = next;
      }
      table[t * ANGLES + a] = height;
    }
  }
  return table;
}

/** Encodes a unit 3D direction into octahedral UV in [0, 1]^2 (Cigolle et al. 2014). */
export function dirToOctUV(nx: number, ny: number, nz: number): [number, number] {
  const invL1 = 1 / Math.max(Math.abs(nx) + Math.abs(ny) + Math.abs(nz), 1e-8);
  let ox = nx * invL1;
  let oz = nz * invL1;
  if (ny < 0) {
    const tx = (1 - Math.abs(oz)) * (ox >= 0 ? 1 : -1);
    const tz = (1 - Math.abs(ox)) * (oz >= 0 ? 1 : -1);
    ox = tx;
    oz = tz;
  }
  return [ox * 0.5 + 0.5, oz * 0.5 + 0.5];
}

/** Decodes octahedral UV in [0, 1]^2 back to a unit 3D direction. */
export function octUVToDir(u: number, v: number): [number, number, number] {
  const ox = u * 2 - 1;
  const oz = v * 2 - 1;
  let x = ox;
  let z = oz;
  const y = 1 - Math.abs(x) - Math.abs(z);
  if (y < 0) {
    const tx = (1 - Math.abs(z)) * (x >= 0 ? 1 : -1);
    const tz = (1 - Math.abs(x)) * (z >= 0 ? 1 : -1);
    x = tx;
    z = tz;
  }
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

/** Seamless octahedral grid wrap for finite-difference PDE neighbors. */
export function octWrapIndex(ix: number, iy: number, n: number): [number, number] {
  let x = ix;
  let y = iy;
  const max = n - 1;
  if (x < 0) { x = -x - 1; y = max - y; }
  else if (x >= n) { x = 2 * n - 1 - x; y = max - y; }
  if (y < 0) { y = -y - 1; x = max - x; }
  else if (y >= n) { y = 2 * n - 1 - y; x = max - x; }
  return [Math.max(0, Math.min(max, x)), Math.max(0, Math.min(max, y))];
}

/** Shared WGSL octahedral mapping + seamless terrain & wave helpers. */
export const PLANET_OCT_WGSL = /* wgsl */`
const OCT_N : u32 = ${PLANET_GRID_N}u;

fn dirToOct(d : vec3f) -> vec2f {
  let l1 = max(abs(d.x) + abs(d.y) + abs(d.z), 1e-6);
  var p = d.xz / l1;
  if (d.y < 0.0) {
    let sx = select(-1.0, 1.0, p.x >= 0.0);
    let sz = select(-1.0, 1.0, p.y >= 0.0);
    p = vec2f((1.0 - abs(p.y)) * sx, (1.0 - abs(p.x)) * sz);
  }
  return p * 0.5 + 0.5;
}

fn octToDir(uv : vec2f) -> vec3f {
  let p = uv * 2.0 - 1.0;
  var n = vec3f(p.x, 1.0 - abs(p.x) - abs(p.y), p.y);
  if (n.y < 0.0) {
    let sx = select(-1.0, 1.0, n.x >= 0.0);
    let sz = select(-1.0, 1.0, n.z >= 0.0);
    n.x = (1.0 - abs(p.y)) * sx;
    n.z = (1.0 - abs(p.x)) * sz;
  }
  return normalize(n);
}

fn octWrap(ixIn : i32, iyIn : i32) -> vec2u {
  let n = i32(OCT_N);
  let maxI = n - 1;
  var x = ixIn;
  var y = iyIn;
  if (x < 0) { x = -x - 1; y = maxI - y; }
  else if (x >= n) { x = 2 * n - 1 - x; y = maxI - y; }
  if (y < 0) { y = -y - 1; x = maxI - x; }
  else if (y >= n) { y = 2 * n - 1 - y; x = maxI - x; }
  return vec2u(u32(clamp(x, 0, maxI)), u32(clamp(y, 0, maxI)));
}

fn hash31(p : vec3f) -> f32 {
  var q = fract(p * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

fn noise3(p : vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let n000 = hash31(i + vec3f(0.0, 0.0, 0.0));
  let n100 = hash31(i + vec3f(1.0, 0.0, 0.0));
  let n010 = hash31(i + vec3f(0.0, 1.0, 0.0));
  let n110 = hash31(i + vec3f(1.0, 1.0, 0.0));
  let n001 = hash31(i + vec3f(0.0, 0.0, 1.0));
  let n101 = hash31(i + vec3f(1.0, 0.0, 1.0));
  let n011 = hash31(i + vec3f(0.0, 1.0, 1.0));
  let n111 = hash31(i + vec3f(1.0, 1.0, 1.0));
  let nx00 = mix(n000, n100, u.x);
  let nx10 = mix(n010, n110, u.x);
  let nx01 = mix(n001, n101, u.x);
  let nx11 = mix(n011, n111, u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

fn fbm3(pIn : vec3f) -> f32 {
  var p = pIn;
  var acc = 0.0;
  var amp = 0.52;
  for (var i = 0; i < 4; i++) {
    acc += noise3(p) * amp;
    p = p * 2.08 + vec3f(13.7, 7.3, 19.1);
    amp *= 0.48;
  }
  return acc;
}

/** Continent & island elevation relative to sea level (negative = ocean depth, positive = land). */
fn planetElevation(dir : vec3f) -> f32 {
  let continents = fbm3(dir * 2.15 + vec3f(1.4, -0.7, 2.2));
  let islands = fbm3(dir * 5.6 + vec3f(-3.1, 2.4, 0.8)) * 0.28;
  let ridges = (1.0 - abs(noise3(dir * 4.2 + vec3f(4.2, 1.1, -2.5)) * 2.0 - 1.0)) * 0.16;
  return (continents + islands + ridges) - 0.72;
}
`;
