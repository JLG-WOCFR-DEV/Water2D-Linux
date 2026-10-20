// P9: 64-byte lossless f32 record, plus a separate 16-byte f32 CMY/salt sidecar.
struct Particle { pos: vec4f, vel: vec4f, c0: vec4f, c1: vec4f, c2: vec4f }
struct PackedParticle { pos: vec4f, vel: vec3f, c00: f32, cRest: array<f32, 8> }
@group(0) @binding(1) var<storage, read_write> particles: array<PackedParticle>;
fn loadParticle(i: u32) -> Particle {
  let p = particles[i];
  return Particle(p.pos, vec4f(p.vel, 0.0), vec4f(p.c00, p.cRest[0], p.cRest[1], 0.0),
    vec4f(p.cRest[2], p.cRest[3], p.cRest[4], 0.0), vec4f(p.cRest[5], p.cRest[6], p.cRest[7], 0.0));
}
fn storeParticle(i: u32, p: Particle) {
  particles[i] = PackedParticle(p.pos, p.vel.xyz, p.c0.x, array<f32, 8>(p.c0.y, p.c0.z, p.c1.x, p.c1.y, p.c1.z, p.c2.x, p.c2.y, p.c2.z));
}
