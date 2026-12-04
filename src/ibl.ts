import { lightingSkyScale3D } from './lightingAmbiance3d';

/** IBL latlong procédural HDR (ciel + soleil + sol), baké en rgba16float. */

export const IBL_SPEC_W = 256;
export const IBL_SPEC_H = 128;
export const IBL_SPEC_MIP_COUNT = 5;
export const IBL_IRR_W = 64;
export const IBL_IRR_H = 32;
export const ATMOSPHERE_TURBIDITY = 2.6;

export interface IblSpecMip {
  data: Float32Array<ArrayBuffer>;
  width: number;
  height: number;
  roughness: number;
}

export function sunDirFromDeg(az: number, el: number): [number, number, number] {
  const a = (Number.isFinite(az) ? az : 129) * 0.01745329252;
  const e = (Number.isFinite(el) ? el : 59) * 0.01745329252;
  const ce = Math.cos(e);
  const x = ce * Math.cos(a), y = Math.sin(e), z = ce * Math.sin(a);
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

export function dirFromEquirect(u: number, v: number): [number, number, number] {
  const lon = (u - 0.5) * Math.PI * 2;
  const lat = (0.5 - v) * Math.PI;
  const cl = Math.cos(lat);
  const x = cl * Math.cos(lon), y = Math.sin(lat), z = cl * Math.sin(lon);
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

export function equirectFromDir(d: readonly [number, number, number]): [number, number] {
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  const x = d[0] / l, y = Math.min(1, Math.max(-1, d[1] / l)), z = d[2] / l;
  const u = 0.5 + Math.atan2(z, x) / (Math.PI * 2);
  const v = 0.5 - Math.asin(y) / Math.PI;
  return [u - Math.floor(u), Math.min(1, Math.max(0, v))];
}

function hash21(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / Math.max(e1 - e0, 1e-8)));
  return t * t * (3 - 2 * t);
}

function mix3(a: number[], b: number[], t: number): [number, number, number] {
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Couleur linéaire HDR, non clampée : le disque solaire dépasse 1. */
export function envColor(
  d: readonly [number, number, number],
  sun: readonly [number, number, number],
  keyI: number,
  fillI: number
): [number, number, number] {
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  const x = d[0] / l, y = d[1] / l, z = d[2] / l;
  const sl = Math.hypot(sun[0], sun[1], sun[2]) || 1;
  const sx = sun[0] / sl, sy = sun[1] / sl, sz = sun[2] / sl;
  const mu = Math.min(1, Math.max(-1, x * sx + y * sy + z * sz));
  const k = Math.max(keyI, 0);
  const f = Math.max(fillI, 0);
  const sunHeight = Math.min(1, Math.max(0, sy * 0.92 + 0.08));
  const up = Math.min(1, Math.max(0, y));

  // Approximation déterministe de diffusion atmosphérique : phase de Rayleigh
  // + lobe de Mie. Contrairement à l'ancien bruit nuageux, elle reste continue
  // sous reprojection et fournit un horizon commun à tous les renderers.
  const rayleighPhase = 0.75 * (1 + mu * mu);
  const g = 0.76;
  const miePhase = (1 - g * g) / Math.max(Math.pow(1 + g * g - 2 * g * mu, 1.5), 1e-4);
  const airMass = 1 / Math.max(0.10, up + 0.15 * Math.pow(93.885 - Math.acos(up) * 57.2958, -1.253));
  const haze = Math.min(1, (ATMOSPHERE_TURBIDITY - 1.5) * 0.16 * airMass);
  // Ciel architectural lumineux : zénith azur profond, horizon clair et coucher doré riche.
  const zenith = mix3([0.10, 0.22, 0.48], [0.09, 0.42, 0.92], sunHeight);
  const horizon = mix3([0.92, 0.42, 0.18], [0.70, 0.85, 0.97], sunHeight);
  const vertical = Math.pow(up, 0.42);
  let c = mix3(horizon, zenith, vertical);
  const rayleighTint: [number, number, number] = [0.18, 0.46, 0.96];
  const mieTint = mix3([1.0, 0.46, 0.18], [1.0, 0.84, 0.60], sunHeight);
  c[0] += rayleighTint[0] * rayleighPhase * (0.07 + 0.08 * f);
  c[1] += rayleighTint[1] * rayleighPhase * (0.07 + 0.08 * f);
  c[2] += rayleighTint[2] * rayleighPhase * (0.07 + 0.08 * f);
  const aureole = miePhase * haze * 0.022 * k;
  c[0] += mieTint[0] * aureole;
  c[1] += mieTint[1] * aureole;
  c[2] += mieTint[2] * aureole;

  // L5 : le ciel/sol suivent l’ambiance. Le disque solaire reste * clé seulement,
  // pour ne pas écraser midi ni noyer une lampe locale derrière un ciel trop clair.
  const skyScale = lightingSkyScale3D(Math.asin(Math.min(1, Math.max(-1, sy))) * 180 / Math.PI, k);
  c[0] *= skyScale;
  c[1] *= skyScale;
  c[2] *= skyScale;

  if (y < 0) {
    const ground = mix3([0.22, 0.23, 0.25], [0.46, 0.48, 0.50], sunHeight);
    const groundMix = smoothstep(0.06, -0.20, y);
    c = mix3(c, [ground[0] * skyScale, ground[1] * skyScale, ground[2] * skyScale], groundMix);
  }

  // Disque solaire élargi au minimum texel du latlong 256×128, toujours HDR.
  const disc = smoothstep(Math.cos(1.35 * Math.PI / 180), Math.cos(0.20 * Math.PI / 180), mu);
  c[0] += (9.8 * disc + 0.16 * Math.max(mu, 0)) * k;
  c[1] += (8.6 * disc + 0.13 * Math.max(mu, 0)) * k;
  c[2] += (6.6 * disc + 0.09 * Math.max(mu, 0)) * k;
  return [Math.max(0, c[0]), Math.max(0, c[1]), Math.max(0, c[2])];
}

export function float32ToFloat16Bits(value: number): number {
  const f32 = new Float32Array(1);
  const u32 = new Uint32Array(f32.buffer);
  f32[0] = value;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = ((x >>> 23) & 0xff) - 127;
  const mant = x & 0x7fffff;
  if (exp > 15) return sign | 0x7c00;
  if (exp > -15) return sign | ((exp + 15) << 10) | (mant >> 13);
  if (exp < -24) return sign;
  const half = (mant | 0x800000) >> (1 - exp - 14);
  return sign | half;
}

export function encodeRgba16Float(src: Float32Array): Uint16Array<ArrayBuffer> {
  const out = new Uint16Array(new ArrayBuffer(src.length * 2));
  for (let i = 0; i < src.length; i++) out[i] = float32ToFloat16Bits(src[i]);
  return out;
}

export interface EncodedRgba16Rows {
  data: Uint16Array<ArrayBuffer>;
  bytesPerRow: number;
}

/** Empaquette les lignes pour les copies WebGPU, y compris les petits mips. */
export function encodeRgba16FloatRows(
  src: Float32Array<ArrayBuffer>,
  width: number,
  height: number,
  rowAlignment = 256,
): EncodedRgba16Rows {
  if (src.length !== width * height * 4) throw new Error('IBL RGBA invalide');
  const tightBytes = width * 8;
  const alignment = Math.max(8, rowAlignment | 0);
  const bytesPerRow = Math.ceil(tightBytes / alignment) * alignment;
  const tight = encodeRgba16Float(src);
  if (bytesPerRow === tightBytes) return { data: tight, bytesPerRow };
  const rowWords = bytesPerRow / 2;
  const tightRowWords = width * 4;
  const data = new Uint16Array(new ArrayBuffer(rowWords * height * 2));
  for (let y = 0; y < height; y++) {
    data.set(tight.subarray(y * tightRowWords, (y + 1) * tightRowWords), y * rowWords);
  }
  return { data, bytesPerRow };
}

export function bakeIblSpec(
  az: number,
  el: number,
  keyI: number,
  fillI: number,
  w = IBL_SPEC_W,
  h = IBL_SPEC_H
): Float32Array<ArrayBuffer> {
  const sun = sunDirFromDeg(az, el);
  const out = new Float32Array(new ArrayBuffer(w * h * 16));
  for (let y = 0; y < h; y++){
    for (let x = 0; x < w; x++){
      const d = dirFromEquirect((x + 0.5) / w, (y + 0.5) / h);
      const c = envColor(d, sun, keyI, fillI);
      const i = (y * w + x) * 4;
      out[i] = Math.max(0, c[0]);
      out[i + 1] = Math.max(0, c[1]);
      out[i + 2] = Math.max(0, c[2]);
      out[i + 3] = 1;
    }
  }
  return out;
}

function sampleLatlong(
  src: Float32Array,
  sw: number,
  sh: number,
  d: readonly [number, number, number],
): [number, number, number] {
  const [u, v] = equirectFromDir(d);
  const x = u * sw - 0.5;
  const y = Math.min(sh - 1, Math.max(0, v * sh - 0.5));
  const xFloor = Math.floor(x);
  const x0 = ((xFloor % sw) + sw) % sw;
  const x1 = (x0 + 1) % sw;
  const y0 = Math.floor(y);
  const y1 = Math.min(sh - 1, y0 + 1);
  const fx = x - xFloor;
  const fy = y - y0;
  const at = (xx: number, yy: number, channel: number) => src[(yy * sw + xx) * 4 + channel];
  const out: [number, number, number] = [0, 0, 0];
  for (let channel = 0; channel < 3; channel++) {
    const a = at(x0, y0, channel), b = at(x1, y0, channel);
    const c = at(x0, y1, channel), e = at(x1, y1, channel);
    out[channel] = a + (b - a) * fx + (c - a) * fy + (a - b - c + e) * fx * fy;
  }
  return out;
}

function radicalInverseVdc(bitsIn: number): number {
  let bits = bitsIn >>> 0;
  bits = ((bits << 16) | (bits >>> 16)) >>> 0;
  bits = (((bits & 0x55555555) << 1) | ((bits & 0xaaaaaaaa) >>> 1)) >>> 0;
  bits = (((bits & 0x33333333) << 2) | ((bits & 0xcccccccc) >>> 2)) >>> 0;
  bits = (((bits & 0x0f0f0f0f) << 4) | ((bits & 0xf0f0f0f0) >>> 4)) >>> 0;
  bits = (((bits & 0x00ff00ff) << 8) | ((bits & 0xff00ff00) >>> 8)) >>> 0;
  return bits * 2.3283064365386963e-10;
}

/**
 * Préfiltre GGX déterministe pour les réflexions microfacettes. Le niveau 0
 * conserve le ciel HDR exact ; les suivants couvrent progressivement le verre,
 * l'eau agitée puis les matériaux rugueux.
 */
export function bakeIblSpecMipChain(
  base: Float32Array<ArrayBuffer>,
  sw = IBL_SPEC_W,
  sh = IBL_SPEC_H,
  mipCount = IBL_SPEC_MIP_COUNT,
  sampleCount = 32,
): IblSpecMip[] {
  if (base.length !== sw * sh * 4) throw new Error('IBL RGBA invalide');
  const levels = Math.max(1, Math.min(mipCount | 0, 1 + Math.floor(Math.log2(Math.max(sw, sh)))));
  const samples = Math.max(8, sampleCount | 0);
  const out: IblSpecMip[] = [{ data: base, width: sw, height: sh, roughness: 0 }];
  for (let level = 1; level < levels; level++) {
    const width = Math.max(1, sw >> level);
    const height = Math.max(1, sh >> level);
    const roughness = level / Math.max(1, levels - 1);
    const alpha = roughness * roughness;
    const alpha2 = alpha * alpha;
    const data = new Float32Array(new ArrayBuffer(width * height * 16));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const n = dirFromEquirect((x + 0.5) / width, (y + 0.5) / height);
        const up: [number, number, number] = Math.abs(n[1]) < 0.999 ? [0, 1, 0] : [1, 0, 0];
        const tx = up[1] * n[2] - up[2] * n[1];
        const ty = up[2] * n[0] - up[0] * n[2];
        const tz = up[0] * n[1] - up[1] * n[0];
        const tl = Math.hypot(tx, ty, tz) || 1;
        const tangent: [number, number, number] = [tx / tl, ty / tl, tz / tl];
        const bitangent: [number, number, number] = [
          n[1] * tangent[2] - n[2] * tangent[1],
          n[2] * tangent[0] - n[0] * tangent[2],
          n[0] * tangent[1] - n[1] * tangent[0],
        ];
        let ar = 0, ag = 0, ab = 0, weight = 0;
        for (let i = 0; i < samples; i++) {
          const xi0 = (i + 0.5) / samples;
          const xi1 = radicalInverseVdc(i);
          const phi = 2 * Math.PI * xi0;
          const cosTheta = Math.sqrt((1 - xi1) / Math.max(1 + (alpha2 - 1) * xi1, 1e-8));
          const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta));
          const hx = Math.cos(phi) * sinTheta;
          const hy = Math.sin(phi) * sinTheta;
          const hz = cosTheta;
          const h: [number, number, number] = [
            tangent[0] * hx + bitangent[0] * hy + n[0] * hz,
            tangent[1] * hx + bitangent[1] * hy + n[1] * hz,
            tangent[2] * hx + bitangent[2] * hy + n[2] * hz,
          ];
          const voh = Math.max(n[0] * h[0] + n[1] * h[1] + n[2] * h[2], 0);
          const lx = 2 * voh * h[0] - n[0];
          const ly = 2 * voh * h[1] - n[1];
          const lz = 2 * voh * h[2] - n[2];
          const ll = Math.hypot(lx, ly, lz) || 1;
          const light: [number, number, number] = [lx / ll, ly / ll, lz / ll];
          const nol = Math.max(n[0] * light[0] + n[1] * light[1] + n[2] * light[2], 0);
          if (nol <= 0) continue;
          const c = sampleLatlong(base, sw, sh, light);
          ar += c[0] * nol; ag += c[1] * nol; ab += c[2] * nol;
          weight += nol;
        }
        const o = (y * width + x) * 4;
        const inv = weight > 1e-6 ? 1 / weight : 0;
        data[o] = ar * inv;
        data[o + 1] = ag * inv;
        data[o + 2] = ab * inv;
        data[o + 3] = 1;
      }
    }
    out.push({ data, width, height, roughness });
  }
  return out;
}

export function bakeIblIrr(
  spec: Float32Array,
  sw: number,
  sh: number,
  w = IBL_IRR_W,
  h = IBL_IRR_H
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(new ArrayBuffer(w * h * 16));
  const sample = (u: number, v: number): [number, number, number] => {
    const x = (u - Math.floor(u)) * sw;
    const y = Math.min(sh - 1.001, Math.max(0, v * sh));
    const x0 = Math.floor(x) % sw, x1 = (x0 + 1) % sw;
    const y0 = Math.floor(y), y1 = Math.min(sh - 1, y0 + 1);
    const fx = x - Math.floor(x), fy = y - y0;
    const at = (xx: number, yy: number) => {
      const o = (yy * sw + xx) * 4;
      return [spec[o], spec[o + 1], spec[o + 2]] as [number, number, number];
    };
    const a = at(x0, y0), b = at(x1, y0), c = at(x0, y1), d = at(x1, y1);
    return [
      a[0] + (b[0] - a[0]) * fx + (c[0] - a[0]) * fy + (a[0] - b[0] - c[0] + d[0]) * fx * fy,
      a[1] + (b[1] - a[1]) * fx + (c[1] - a[1]) * fy + (a[1] - b[1] - c[1] + d[1]) * fx * fy,
      a[2] + (b[2] - a[2]) * fx + (c[2] - a[2]) * fy + (a[2] - b[2] - c[2] + d[2]) * fx * fy
    ];
  };
  for (let y = 0; y < h; y++){
    for (let x = 0; x < w; x++){
      const n = dirFromEquirect((x + 0.5) / w, (y + 0.5) / h);
      let ax = 0, ay = 0, az = 0, wt = 0;
      const up: [number, number, number] = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const tx = n[1] * up[2] - n[2] * up[1];
      const ty = n[2] * up[0] - n[0] * up[2];
      const tz = n[0] * up[1] - n[1] * up[0];
      const tl = Math.hypot(tx, ty, tz) || 1;
      const t0: [number, number, number] = [tx / tl, ty / tl, tz / tl];
      const b0: [number, number, number] = [
        n[1] * t0[2] - n[2] * t0[1],
        n[2] * t0[0] - n[0] * t0[2],
        n[0] * t0[1] - n[1] * t0[0]
      ];
      for (let k = 0; k < 24; k++){
        const u1 = hash21(k + 0.3, y + 1.7);
        const u2 = hash21(k + 2.1, x + 4.2);
        const r = Math.sqrt(u1);
        const phi = u2 * Math.PI * 2;
        const lx = r * Math.cos(phi), ly = r * Math.sin(phi), lz = Math.sqrt(Math.max(0, 1 - u1));
        const wx = t0[0] * lx + b0[0] * ly + n[0] * lz;
        const wy = t0[1] * lx + b0[1] * ly + n[1] * lz;
        const wz = t0[2] * lx + b0[2] * ly + n[2] * lz;
        const ndl = Math.max(wx * n[0] + wy * n[1] + wz * n[2], 0);
        const uv = equirectFromDir([wx, wy, wz]);
        const s = sample(uv[0], uv[1]);
        ax += s[0] * ndl; ay += s[1] * ndl; az += s[2] * ndl;
        wt += ndl;
      }
      const inv = wt > 1e-4 ? 1 / wt : 0;
      const i = (y * w + x) * 4;
      out[i] = ax * inv;
      out[i + 1] = ay * inv;
      out[i + 2] = az * inv;
      out[i + 3] = 1;
    }
  }
  return out;
}
