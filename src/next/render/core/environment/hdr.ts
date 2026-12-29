/**
 * Equirectangular HDR environment (phase 2): Radiance RGBE decoding and the diffuse irradiance of the map as nine
 * spherical-harmonic coefficients (Ramamoorthi & Hanrahan 2001). Pure functions; the renderer uploads the result.
 *
 * Direction convention (product, Y up): u = 0.5 + atan2(x, -z) / 2π, v = 0.5 - asin(y) / π. The panorama centre looks
 * along product -Z; this matches the Blender camera of artifacts/blender/atelier_env.py.
 */

export interface HdrImage {
  readonly width: number;
  readonly height: number;
  readonly rgb: Float32Array;
}

/** What an RGBE exponent multiplies its three bytes by: worked out once, not for each of two million texels. */
const RGBE_SCALES = Float64Array.from({ length: 256 }, (_, e) => 2 ** (e - 136));

/** Decodes a Radiance .hdr (32-bit_rle_rgbe, -Y H +X W), new-style RLE or flat scanlines. */
export function decodeRgbe(bytes: Uint8Array): HdrImage {
  let offset = 0;
  const line = () => {
    let end = offset;
    while (end < bytes.length && bytes[end] !== 0x0a) end++;
    const text = new TextDecoder().decode(bytes.subarray(offset, end));
    offset = end + 1;
    return text;
  };
  const magic = line();
  if (!magic.startsWith('#?')) throw new Error('Not a Radiance HDR file');
  for (let header = line(); header !== ''; header = line()) {
    if (header.startsWith('FORMAT=') && header !== 'FORMAT=32-bit_rle_rgbe')
      throw new Error(`Unsupported HDR format ${header}`);
    if (offset >= bytes.length) throw new Error('Truncated HDR header');
  }
  const size = /^-Y (\d+) \+X (\d+)$/.exec(line().trim());
  if (!size) throw new Error('Unsupported HDR orientation');
  const height = Number(size[1]),
    width = Number(size[2]);
  const rgb = new Float32Array(width * height * 3),
    scan = new Uint8Array(width * 4);
  for (let y = 0; y < height; y++) {
    const rle =
      width >= 8 &&
      width < 32768 &&
      bytes[offset] === 2 &&
      bytes[offset + 1] === 2 &&
      ((bytes[offset + 2] << 8) | bytes[offset + 3]) === width;
    if (rle) {
      offset += 4;
      for (let channel = 0; channel < 4; channel++) {
        for (let x = 0; x < width;) {
          let count = bytes[offset++];
          if (count > 128) {
            count -= 128;
            const value = bytes[offset++];
            for (let k = 0; k < count; k++) scan[x++ * 4 + channel] = value;
          } else {
            for (let k = 0; k < count; k++) scan[x++ * 4 + channel] = bytes[offset++];
          }
        }
      }
    } else {
      scan.set(bytes.subarray(offset, offset + width * 4));
      offset += width * 4;
    }
    if (offset > bytes.length) throw new Error('Truncated HDR data');
    for (let x = 0; x < width; x++) {
      const e = scan[x * 4 + 3],
        o = (y * width + x) * 3;
      if (e === 0) {
        rgb[o] = rgb[o + 1] = rgb[o + 2] = 0;
        continue;
      }
      const f = RGBE_SCALES[e];
      rgb[o] = scan[x * 4] * f;
      rgb[o + 1] = scan[x * 4 + 1] * f;
      rgb[o + 2] = scan[x * 4 + 2] * f;
    }
  }
  return { width, height, rgb };
}

/** Product direction of the centre of texel (x, y). */
export function texelDirection(
  x: number,
  y: number,
  width: number,
  height: number,
): [number, number, number] {
  const phi = ((x + 0.5) / width - 0.5) * 2 * Math.PI,
    theta = (0.5 - (y + 0.5) / height) * Math.PI;
  const c = Math.cos(theta);
  return [Math.sin(phi) * c, Math.sin(theta), -Math.cos(phi) * c];
}

/**
 * Irradiance SH: nine RGB coefficients already convolved with the clamped cosine and divided by π, so that
 * `evalIrradianceSh(sh, n)` is the outgoing radiance of a white Lambertian surface with normal n.
 * `stride` subsamples texels (weights stay exact solid angles).
 */
export function irradianceSh(image: HdrImage, stride = 4): Float32Array {
  const { width, height, rgb } = image,
    sh = new Float64Array(27);
  const a = [
    Math.PI,
    (2 * Math.PI) / 3,
    (2 * Math.PI) / 3,
    (2 * Math.PI) / 3,
    Math.PI / 4,
    Math.PI / 4,
    Math.PI / 4,
    Math.PI / 4,
    Math.PI / 4,
  ];
  for (let y = 0; y < height; y += stride) {
    const theta = (0.5 - (y + 0.5) / height) * Math.PI;
    const solid = Math.cos(theta) * (Math.PI / height) * ((2 * Math.PI) / width) * stride * stride;
    for (let x = 0; x < width; x += stride) {
      const basis = shBasis(texelDirection(x, y, width, height)),
        o = (y * width + x) * 3;
      for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) sh[k * 3 + c] += rgb[o + c] * basis[k] * solid;
    }
  }
  const out = new Float32Array(36); // nine vec4 for the uniform buffer
  for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) out[k * 4 + c] = (sh[k * 3 + c] * a[k]) / Math.PI;
  return out;
}

export function shBasis([x, y, z]: readonly number[]): number[] {
  return [
    0.282095,
    0.488603 * y,
    0.488603 * z,
    0.488603 * x,
    1.092548 * x * y,
    1.092548 * y * z,
    0.315392 * (3 * z * z - 1),
    1.092548 * x * z,
    0.546274 * (x * x - y * y),
  ];
}

export function evalIrradianceSh(sh: Float32Array, normal: readonly number[]): [number, number, number] {
  const basis = shBasis(normal),
    out: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) out[c] += sh[k * 4 + c] * basis[k];
  return out;
}

// Shared by every call: two arrays made per value cost three seconds of each opening (29 December, 6 M values).
const oneFloat = new Float32Array(1),
  oneFloatBits = new Uint32Array(oneFloat.buffer);
/** IEEE 754 binary16 bits of a float, round to nearest even; for rgba16float uploads. */
export function toHalf(value: number): number {
  oneFloat[0] = value;
  const bits = oneFloatBits[0];
  const sign = (bits >>> 16) & 0x8000,
    exponent = (bits >>> 23) & 0xff,
    mantissa = bits & 0x7fffff;
  if (exponent === 0xff) return sign | 0x7c00 | (mantissa ? 0x200 : 0);
  const e = exponent - 127 + 15;
  if (e >= 0x1f) return sign | 0x7c00;
  if (e <= 0) {
    if (e < -10) return sign;
    const m = (mantissa | 0x800000) >> (1 - e);
    return sign | ((m + 0xfff + ((m >> 13) & 1)) >> 13);
  }
  const rounded = mantissa + 0xfff + ((mantissa >> 13) & 1);
  return rounded & 0x800000 ? sign | ((e + 1) << 10) : sign | (e << 10) | (rounded >> 13);
}

/** RGB float image to RGBA half-float texels (alpha 1). */
export function toRgbaHalf(image: HdrImage): Uint16Array {
  const out = new Uint16Array(image.width * image.height * 4),
    one = toHalf(1);
  for (let i = 0; i < image.width * image.height; i++) {
    out[i * 4] = toHalf(image.rgb[i * 3]);
    out[i * 4 + 1] = toHalf(image.rgb[i * 3 + 1]);
    out[i * 4 + 2] = toHalf(image.rgb[i * 3 + 2]);
    out[i * 4 + 3] = one;
  }
  return out;
}
