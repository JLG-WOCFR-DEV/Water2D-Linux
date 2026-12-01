/** P11a experiment: nine signed 16-bit mantissas and one shared power-of-two scale in 20 bytes.
 * No product import. Canonical snapshots retain five vec4f; position, velocity and material bits are copied.
 * Packing semantics: W3C, WebGPU Shading Language, 2026-09-21, bitcast/integer shifts/floor,
 * https://www.w3.org/TR/2026/CRD-WGSL-20260921/ (consulted 2026-10-20).
 * For the tested nonzero tensor exponents (-40..40): |error| <= max|C|/32767. Bump the scale near each power-of-two boundary.
 * Tiny coefficients may round to zero. Long physical qualification is required, not just this local bound.
 */
export const PARTICLE_STRIDE_BYTES = 48;
export const SNAPSHOT_PARTICLE_STRIDE_BYTES = 80;
const lanes = [8, 9, 10, 12, 13, 14, 16, 17, 18] as const;
const scratch = new ArrayBuffer(4),
  scalar = new Float32Array(scratch),
  bits = new Uint32Array(scratch);
export function encodeC(values: readonly number[]): Uint32Array {
  const max = Math.max(...values.map(Math.abs));
  if (!Number.isFinite(max)) throw new RangeError('Experimental C codec requires finite coefficients');
  scalar[0] = max;
  let exponent = max === 0 ? 127 : Math.max(1, ((bits[0] >>> 23) & 255) - 14);
  bits[0] = exponent << 23;
  let scale = scalar[0];
  if (max > 32767 * scale) {
    exponent++;
    bits[0] = exponent << 23;
    scale = scalar[0];
  }
  const out = new Uint32Array(5);
  for (let j = 0; j < 9; j++) {
    const q = Math.max(
      -32767,
      Math.min(32767, Math.floor(Math.fround(Math.fround(values[j] / scale) + 0.5))),
    );
    out[j >> 1] |= (q & 65535) << (16 * (j & 1));
  }
  out[4] |= exponent << 16;
  return out;
}
export function decodeC(words: Uint32Array): number[] {
  bits[0] = (words[4] >>> 16) << 23;
  const scale = scalar[0];
  return Array.from({ length: 9 }, (_, j) => {
    const q = ((words[j >> 1] >>> (16 * (j & 1))) << 16) >> 16;
    return Math.fround(q * scale);
  });
}
export function packParticles(snapshot: ArrayBuffer): {
  particles: ArrayBuffer;
  scalars: Float32Array<ArrayBuffer>;
} {
  if (snapshot.byteLength % 80) throw new RangeError('Invalid particle snapshot');
  const src = new Uint32Array(snapshot),
    f = new Float32Array(snapshot),
    count = snapshot.byteLength / 80;
  const dst = new Uint32Array(count * 12),
    scalars = new Float32Array(count * 4),
    material = new Uint32Array(scalars.buffer);
  for (let i = 0; i < count; i++) {
    dst.set(src.subarray(i * 20, i * 20 + 7), i * 12);
    dst.set(encodeC(lanes.map((j) => f[i * 20 + j])), i * 12 + 7);
    for (let j = 0; j < 4; j++) material[i * 4 + j] = src[i * 20 + 7 + j * 4];
  }
  return { particles: dst.buffer, scalars };
}
export function unpackParticles(particles: ArrayBuffer, scalars: ArrayBuffer): ArrayBuffer {
  const count = particles.byteLength / 48;
  if (!Number.isInteger(count) || scalars.byteLength !== count * 16)
    throw new RangeError('Invalid packed particles');
  const src = new Uint32Array(particles),
    material = new Uint32Array(scalars),
    dst = new Uint32Array(count * 20),
    f = new Float32Array(dst.buffer);
  for (let i = 0; i < count; i++) {
    dst.set(src.subarray(i * 12, i * 12 + 7), i * 20);
    const c = decodeC(src.subarray(i * 12 + 7, i * 12 + 12));
    lanes.forEach((j, a) => {
      f[i * 20 + j] = c[a];
    });
    for (let j = 0; j < 4; j++) dst[i * 20 + 7 + j * 4] = material[i * 4 + j];
  }
  return dst.buffer;
}
