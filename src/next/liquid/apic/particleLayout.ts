/** Lossless GPU ABI: position/diagnostic at 0, velocity xyz at 16, nine f32 C coefficients at 28..63.
 * CMY/salt use a separate 16-byte f32 buffer. The canonical CPU snapshot remains five vec4f (80 bytes).
 * The 48-byte binary16 candidate failed qualified bucket/Eureka tolerances (P9 journal), so C stays f32.
 */
export const PARTICLE_STRIDE_BYTES = 64;
export const SNAPSHOT_PARTICLE_STRIDE_BYTES = 80;
const C_LANES = [8, 9, 10, 12, 13, 14, 16, 17, 18] as const;
export function packParticles(snapshot: ArrayBuffer): {
  particles: ArrayBuffer;
  scalars: Float32Array<ArrayBuffer>;
} {
  if (snapshot.byteLength % SNAPSHOT_PARTICLE_STRIDE_BYTES) throw new RangeError('Invalid particle snapshot');
  const src = new Uint32Array(snapshot),
    count = snapshot.byteLength / SNAPSHOT_PARTICLE_STRIDE_BYTES;
  const particles = new ArrayBuffer(count * PARTICLE_STRIDE_BYTES),
    dst = new Uint32Array(particles),
    scalars = new Float32Array(count * 4),
    scalarBits = new Uint32Array(scalars.buffer);
  for (let i = 0; i < count; i++) {
    dst.set(src.subarray(i * 20, i * 20 + 7), i * 16);
    C_LANES.forEach((lane, a) => {
      dst[i * 16 + 7 + a] = src[i * 20 + lane];
    });
    for (let a = 0; a < 4; a++) scalarBits[i * 4 + a] = src[i * 20 + 7 + a * 4];
  }
  return { particles, scalars };
}
export function unpackParticles(particles: ArrayBuffer, scalars: ArrayBuffer): ArrayBuffer {
  const count = particles.byteLength / PARTICLE_STRIDE_BYTES;
  if (!Number.isInteger(count) || scalars.byteLength !== count * 16)
    throw new RangeError('Invalid packed particles');
  const src = new Uint32Array(particles),
    matter = new Uint32Array(scalars),
    dst = new Uint32Array(count * 20);
  for (let i = 0; i < count; i++) {
    dst.set(src.subarray(i * 16, i * 16 + 7), i * 20);
    C_LANES.forEach((lane, a) => {
      dst[i * 20 + lane] = src[i * 16 + 7 + a];
    });
    for (let a = 0; a < 4; a++) dst[i * 20 + 7 + a * 4] = matter[i * 4 + a];
  }
  return dst.buffer;
}
