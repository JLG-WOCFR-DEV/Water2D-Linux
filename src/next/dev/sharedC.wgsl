// P11a isolated candidate. 48 bytes + 16-byte material sidecar; f32 arithmetic, 9 x signed16 + shared scale.
struct Particle { pos: vec4f, vel: vec4f, c0: vec4f, c1: vec4f, c2: vec4f }
struct PackedParticle { pos: vec4f, vel: vec3f, codes: array<u32, 5> }
@group(0) @binding(1) var<storage, read_write> particles: array<PackedParticle>;
fn loadParticle(i: u32) -> Particle {
  let p = particles[i];
  let scale = bitcast<f32>((p.codes[4] >> 16u) << 23u);
  var c: array<f32, 9>;
  for (var j = 0u; j < 9u; j++) {
    let q = bitcast<i32>((p.codes[j / 2u] >> (16u * (j & 1u))) << 16u) >> 16;
    c[j] = f32(q) * scale;
  }
  return Particle(p.pos, vec4f(p.vel, 0.0), vec4f(c[0], c[1], c[2], 0.0), vec4f(c[3], c[4], c[5], 0.0), vec4f(c[6], c[7], c[8], 0.0));
}
fn storeParticle(i: u32, p: Particle) {
  let c = array<f32, 9>(p.c0.x, p.c0.y, p.c0.z, p.c1.x, p.c1.y, p.c1.z, p.c2.x, p.c2.y, p.c2.z);
  var maximum = 0.0;
  for (var j = 0u; j < 9u; j++) { maximum = max(maximum, abs(c[j])); }
  var exponent = 127u;
  if (maximum > 0.0) { exponent = u32(max(1, i32((bitcast<u32>(maximum) >> 23u) & 255u) - 14)); }
  var scale = bitcast<f32>(exponent << 23u);
  if (maximum > 32767.0 * scale) { exponent++; scale = bitcast<f32>(exponent << 23u); }
  var words: array<u32, 5>;
  for (var j = 0u; j < 9u; j++) {
    let q = i32(clamp(floor(c[j] / scale + 0.5), -32767.0, 32767.0));
    words[j / 2u] |= (bitcast<u32>(q) & 65535u) << (16u * (j & 1u));
  }
  words[4] |= exponent << 16u;
  particles[i] = PackedParticle(p.pos, p.vel.xyz, words);
}
