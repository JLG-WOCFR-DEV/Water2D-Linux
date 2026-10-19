// P9: 48-byte GPU particle, 16-byte f32 CMY/salt sidecar. pack/unpack convert only at storage boundaries.
// Arithmetic remains f32; position, diagnostic and velocity xyz never pass through binary16.
struct Particle { pos: vec4f, vel: vec4f, c0: vec4f, c1: vec4f, c2: vec4f }
struct PackedParticle { pos: vec4f, vel: vec3f, c01: u32, cRest: vec4u }
@group(0) @binding(1) var<storage, read_write> particles: array<PackedParticle>;
fn loadParticle(i: u32) -> Particle {
  let p = particles[i];
  let a = unpack2x16float(p.c01); let b = unpack2x16float(p.cRest.x); let c = unpack2x16float(p.cRest.y);
  let d = unpack2x16float(p.cRest.z); let e = unpack2x16float(p.cRest.w);
  return Particle(p.pos, vec4f(p.vel, 0.0), vec4f(a, b.x, 0.0), vec4f(b.y, c, 0.0), vec4f(d, e.x, 0.0));
}
fn storeParticle(i: u32, p: Particle) {
  particles[i] = PackedParticle(p.pos, p.vel.xyz, pack2x16float(p.c0.xy),
    vec4u(pack2x16float(vec2f(p.c0.z, p.c1.x)), pack2x16float(p.c1.yz), pack2x16float(p.c2.xy), pack2x16float(vec2f(p.c2.z, 0.0))));
}
