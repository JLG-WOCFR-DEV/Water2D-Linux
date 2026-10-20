// P5: fixed-order surface/SDF contacts. Included after apic3d.wgsl; used only by USE_SHAPE_DYNAMICS.
// Impulse effective mass and Coulomb friction: D. Baraff, Rigid Body Simulation II—Nonpenetration Constraints,
// CMU / SIGGRAPH course notes, 1997, https://www.cs.cmu.edu/~baraff/sigcourse/notesd2.pdf (consulted 2026-10-18).
// Restitution and mu=0.4 are the existing S2 wall parameters; 0.2 mm is a numerical contact skin, not a material property.
struct ShapeContact { point: vec3f, normal: vec3f, distance: f32 }

// Fixed six-point ambient liquid stencil, outside the traction extension band. MAC trilinear interpolation.
fn shapeAmbientVelocity(center: vec3f, reach: f32) -> vec3f {
  var sum = vec3f(0.0); var total = vec3f(0.0);
  for (var direction = 0; direction < 3; direction++) { for (var side = -1; side <= 1; side += 2) {
    let point = center + f32(side) * reach * axisUnit(direction);
    for (var a = 0; a < 3; a++) {
      let p = point - 0.5 + 0.5 * axisUnit(a); let base = vec3i(floor(p)); let f = fract(p);
      for (var z = 0; z < 2; z++) { for (var y = 0; y < 2; y++) { for (var x = 0; x < 2; x++) {
        let n = base + vec3i(x, y, z);
        if (!insideFace(n)) { continue; }
        let face = faceVel[faceIndex(n)];
        if ((u32(face.w) & (1u << u32(a))) == 0u) { continue; }
        let weight = select(1.0 - f.x, f.x, x == 1) * select(1.0 - f.y, f.y, y == 1) * select(1.0 - f.z, f.z, z == 1);
        sum[a] += weight * face[a]; total[a] += weight;
      } } }
    }
  } }
  return sum / max(total, vec3f(1e-6));
}

fn deepestShapeContact(i: u32, j: u32) -> ShapeContact {
  var contact = ShapeContact(vec3f(0.0), vec3f(0.0), 0.0002 / P.hi.w);
  for (var side = 0; side < 2; side++) {
    let source = select(i, j, side == 1);
    let other = select(j, i, side == 1);
    let body = bodies[source];
    let base = shapeOf(source) * SHAPE_SAMPLES * 2u;
    for (var k = 0u; k < SHAPE_SAMPLES; k++) {
      let point = body.posRadius.xyz + quatRotate(poses[source].orientation, shapeSamples[base + 2u * k].xyz - massOffset(source)) * body.posRadius.w;
      let distance = bodyDistance(other, point);
      if (distance < contact.distance) {
        let outward = bodyNormal(other, point);
        contact = ShapeContact(point - 0.5 * distance * outward, select(-outward, outward, side == 1), distance);
      }
    }
  }
  return contact;
}

fn solveShapePair(i: u32, j: u32) {
  var bi = bodies[i]; var bj = bodies[j];
  if (bi.velocity.w < 0.5 || bj.velocity.w < 0.5) { return; }
  if (length(bj.posRadius.xyz - bi.posRadius.xyz) > SHAPE_BOUND * (bi.posRadius.w + bj.posRadius.w)) { return; }
  let wi = select(bi.props.x, 0.0, bi.props.z > 0.5);
  let wj = select(bj.props.x, 0.0, bj.props.z > 0.5);
  if (wi + wj <= 0.0) { return; }
  let contact = deepestShapeContact(i, j);
  if (dot(contact.normal, contact.normal) < 0.5) { return; }
  let n = contact.normal;
  let depth = max(0.0, -contact.distance);
  bi.posRadius = vec4f(bi.posRadius.xyz - n * depth * wi / (wi + wj), bi.posRadius.w);
  bj.posRadius = vec4f(bj.posRadius.xyz + n * depth * wj / (wi + wj), bj.posRadius.w);
  var pi = poses[i]; var pj = poses[j];
  let ii = inverseInertiaWorld(pi, bi.posRadius.w) * wi;
  let ij = inverseInertiaWorld(pj, bj.posRadius.w) * wj;
  let ri = contact.point - bi.posRadius.xyz; let rj = contact.point - bj.posRadius.xyz;
  var relative = bj.velocity.xyz + cross(pj.angular.xyz, rj) - bi.velocity.xyz - cross(pi.angular.xyz, ri);
  let approach = dot(relative, n);
  if (approach < 0.0) {
    // Low-speed contacts support weight without restitution micro-bounces.
    let restitution = select(0.0, min(bi.props.y, bj.props.y), -approach * P.hi.w > 0.2);
    let effective = wi + wj + dot(n, cross(ii * cross(ri, n), ri) + cross(ij * cross(rj, n), rj));
    let impulse = -(1.0 + restitution) * approach / effective;
    bi.velocity = vec4f(bi.velocity.xyz - impulse * wi * n, 1.0);
    bj.velocity = vec4f(bj.velocity.xyz + impulse * wj * n, 1.0);
    pi.angular = vec4f(pi.angular.xyz - ii * cross(ri, impulse * n), pi.angular.w);
    pj.angular = vec4f(pj.angular.xyz + ij * cross(rj, impulse * n), pj.angular.w);
    relative = bj.velocity.xyz + cross(pj.angular.xyz, rj) - bi.velocity.xyz - cross(pi.angular.xyz, ri);
    let slip = relative - n * dot(relative, n);
    let speed = length(slip);
    if (speed > 1e-6) {
      let t = slip / speed;
      let tangentMass = wi + wj + dot(t, cross(ii * cross(ri, t), ri) + cross(ij * cross(rj, t), rj));
      let friction = min(speed / tangentMass, CONTACT_FRICTION * impulse);
      bi.velocity = vec4f(bi.velocity.xyz + friction * wi * t, 1.0);
      bj.velocity = vec4f(bj.velocity.xyz - friction * wj * t, 1.0);
      pi.angular = vec4f(pi.angular.xyz + ii * cross(ri, friction * t), pi.angular.w);
      pj.angular = vec4f(pj.angular.xyz - ij * cross(rj, friction * t), pj.angular.w);
    }
  }
  bodies[i] = bi; bodies[j] = bj; poses[i] = pi; poses[j] = pj;
}

fn solveShapeWalls(i: u32) {
  var b = bodies[i]; var pose = poses[i];
  if (b.velocity.w < 0.5 || b.props.z > 0.5) { return; }
  let r = b.posRadius.w; let q = pose.orientation;
  let inverseInertia = inverseInertiaWorld(pose, r);
  var x = b.posRadius.xyz; var v = b.velocity.xyz; var w = pose.angular.xyz;
  let base = shapeOf(i) * SHAPE_SAMPLES * 2u;
  for (var a = 0; a < 3; a++) { for (var side = 0; side < 2; side++) {
    if (USE_OPEN_TOP && a == 1 && side == 1) { continue; }
    var wall = select(P.lo[a], P.hi[a], side == 1);
    var wallSpeed = 0.0;
    if (USE_WAVE_MAKER && a == 0 && side == 0) { wall = W.z; wallSpeed = W.y; }
    let sign = select(1.0, -1.0, side == 1);
    if (sign * (x[a] - wall) > SHAPE_BOUND * r) { continue; }
    var depth = 0.0; var arm = vec3f(0.0);
    for (var k = 0u; k < SHAPE_SAMPLES; k++) {
      let offset = quatRotate(q, shapeSamples[base + 2u * k].xyz - massOffset(i)) * r;
      let penetration = sign * (wall - (x[a] + offset[a]));
      if (penetration > depth) { depth = penetration; arm = offset; }
    }
    if (depth <= 0.0) { continue; }
    x[a] += sign * depth;
    let n = sign * axisUnit(a);
    w -= n * dot(w, n) * min(1.0, PIVOT_DAMPING * P.sim.x / 8.0);
    let normalSpeed = dot(v + cross(w, arm), n) - sign * wallSpeed;
    if (normalSpeed >= 0.0) { continue; }
    let restitution = select(0.0, b.props.y, -normalSpeed * P.hi.w > 0.2);
    let impulse = -(1.0 + restitution) * normalSpeed / (1.0 + dot(n, cross(inverseInertia * cross(arm, n), arm)));
    v += impulse * n; w += inverseInertia * cross(arm, impulse * n);
    let slip = v + cross(w, arm) - n * dot(v + cross(w, arm), n);
    let speed = length(slip);
    if (speed > 1e-6) {
      let t = slip / speed;
      let friction = min(speed / (1.0 + dot(t, cross(inverseInertia * cross(arm, t), arm))), CONTACT_FRICTION * impulse);
      v -= friction * t; w -= inverseInertia * cross(arm, friction * t);
    }
  } }
  b.posRadius = vec4f(x, r); b.velocity = vec4f(v, 1.0);
  pose.angular = vec4f(w, pose.angular.w); bodies[i] = b; poses[i] = pose;
}

fn solveShapeContacts() {
  // A fixed eight sweeps propagate support from the floor through a stack. No atomics or thread-order dependence.
  for (var sweep = 0; sweep < 8; sweep++) {
    for (var i = 0u; i < P.flags.z; i++) { solveShapeWalls(i); }
    for (var i = 0u; i < P.flags.z; i++) { for (var j = i + 1u; j < P.flags.z; j++) { solveShapePair(i, j); } }
  }
}
