/** GPU ABI: position/diagnostic at 0, velocity xyz at 16, nine binary16 C values at 28..47.
 * Scalar CMY/salt remain f32 in a separate buffer (16 bytes/slot). The CPU snapshot ABI stays five vec4f.
 * WGSL pack2x16float/unpack2x16float: W3C, WGSL 2026-09-21, §§15.7.6/17.9.9, accessed 2026-10-19.
 * https://www.w3.org/TR/2026/CRD-WGSL-20260921/#pack2x16float-builtin
 * GPU rounding/denormal behaviour is device-dependent; CPU packing uses nearest-even and is tested separately.
 * 6 f32 + 9 f16 + 4 f16 already require 50 bytes before alignment: 48 bytes cannot hold all these fields.
 */
export const PARTICLE_STRIDE_BYTES = 48;
export const SNAPSHOT_PARTICLE_STRIDE_BYTES = 80;
const bits = new Uint32Array(1), floats = new Float32Array(bits.buffer);
export function toHalf(value: number): number {
  floats[0] = value;
  const word = bits[0], sign = word >>> 16 & 0x8000, exponent = (word >>> 23 & 255) - 127 + 15, fraction = word & 0x7fffff;
  if (exponent >= 31) return sign | 0x7c00 | (fraction && (word >>> 23 & 255) === 255 ? 0x200 : 0);
  if (exponent < -10) return sign;
  const mantissa = exponent <= 0 ? fraction | 0x800000 : fraction;
  const shift = exponent <= 0 ? 14 - exponent : 13, quotient = mantissa >>> shift, remainder = mantissa & (2 ** shift - 1);
  const rounded = quotient + Number(remainder > 2 ** (shift - 1) || remainder === 2 ** (shift - 1) && (quotient & 1) !== 0);
  return sign | (exponent <= 0 ? rounded : (exponent << 10) + rounded);
}
export function fromHalf(value: number): number {
  const sign = value & 0x8000 ? -1 : 1, exponent = value >>> 10 & 31, fraction = value & 1023;
  return sign * (exponent === 31 ? fraction ? NaN : Infinity : exponent ? 2 ** (exponent - 15) * (1 + fraction / 1024) : 2 ** -24 * fraction);
}
export function packParticles(snapshot: ArrayBuffer): { particles: ArrayBuffer; scalars: Float32Array<ArrayBuffer> } {
  if (snapshot.byteLength % SNAPSHOT_PARTICLE_STRIDE_BYTES) throw new RangeError('Invalid particle snapshot');
  const src = new Float32Array(snapshot), count = snapshot.byteLength / SNAPSHOT_PARTICLE_STRIDE_BYTES;
  const particles = new ArrayBuffer(count * PARTICLE_STRIDE_BYTES), dst = new Float32Array(particles), half = new Uint16Array(particles), scalars = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    dst.set(src.subarray(i * 20, i * 20 + 7), i * 12);
    for (let a = 0; a < 9; a++) half[i * 24 + 14 + a] = toHalf(src[i * 20 + 8 + Math.floor(a / 3) * 4 + a % 3]);
    for (let a = 0; a < 4; a++) scalars[i * 4 + a] = src[i * 20 + 7 + a * 4];
  }
  return { particles, scalars };
}
export function unpackParticles(particles: ArrayBuffer, scalars: ArrayBuffer): ArrayBuffer {
  const count = particles.byteLength / PARTICLE_STRIDE_BYTES;
  if (!Number.isInteger(count) || scalars.byteLength !== count * 16) throw new RangeError('Invalid packed particles');
  const src = new Float32Array(particles), half = new Uint16Array(particles), matter = new Float32Array(scalars), dst = new Float32Array(count * 20);
  for (let i = 0; i < count; i++) {
    dst.set(src.subarray(i * 12, i * 12 + 7), i * 20);
    for (let a = 0; a < 9; a++) dst[i * 20 + 8 + Math.floor(a / 3) * 4 + a % 3] = fromHalf(half[i * 24 + 14 + a]);
    for (let a = 0; a < 4; a++) dst[i * 20 + 7 + a * 4] = matter[i * 4 + a];
  }
  return dst.buffer;
}
