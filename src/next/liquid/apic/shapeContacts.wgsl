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

// Sample t of the pair (side-major, as the serial walk): a surface point of one body and its distance to the other.
fn pairSample(i: u32, j: u32, t: u32) -> vec4f {
  let side = t / SHAPE_SAMPLES;
  let source = select(i, j, side == 1u);
  let other = select(j, i, side == 1u);
  let body = bodies[source];
  let point = body.posRadius.xyz + quatRotate(poses[source].orientation, shapeSamples[shapeOf(source) * SHAPE_SAMPLES * 2u + 2u * (t % SHAPE_SAMPLES)].xyz - massOffset(source)) * body.posRadius.w;
  return vec4f(point, bodyDistance(other, point));
}

// P10: the 512 samples are searched by all lanes (apic3d.wgsl integrateBodies); the first sample of the serial walk
// with the least distance wins, as before. Every lane must call it.
fn deepestShapeContact(i: u32, j: u32, lane: u32) -> ShapeContact {
  let threshold = 0.0002 / P.hi.w;
  if (lane == 0u) { atomicStore(&contactKey, 0xffffffffu); atomicStore(&contactIndex, 0xffffffffu); }
  workgroupBarrier();
  var mine = threshold;
  var mineT = 0xffffffffu;
  for (var t = lane; t < 2u * SHAPE_SAMPLES; t += BODY_LANES) {
    let distance = pairSample(i, j, t).w;
    if (distance < mine) { mine = distance; mineT = t; }
  }
  if (mineT != 0xffffffffu) { atomicMin(&contactKey, orderKey(mine)); }
  workgroupBarrier();
  if (mineT != 0xffffffffu && orderKey(mine) == atomicLoad(&contactKey)) { atomicMin(&contactIndex, mineT); }
  workgroupBarrier();
  let t = atomicLoad(&contactIndex);
  workgroupBarrier();
  var contact = ShapeContact(vec3f(0.0), vec3f(0.0), threshold);
  if (t != 0xffffffffu) {
    let sample = pairSample(i, j, t);
    let side = t / SHAPE_SAMPLES;
    let outward = bodyNormal(select(j, i, side == 1u), sample.xyz);
    contact = ShapeContact(sample.xyz - 0.5 * sample.w * outward, select(-outward, outward, side == 1u), sample.w);
  }
  return contact;
}

// Rolling resistance between two bodies: the turning impulse that holds back their relative spin (rolled, for a pair).
fn pairRolled(i: u32, j: u32, spin: vec3f, inverseInertia: mat3x3f, support: f32) -> vec3f {
  let speed = length(spin);
  if (speed < 1e-6) { return vec3f(0.0); }
  let axis = spin / speed;
  let arm = min(rollingArm(i), rollingArm(j)) * min(bodies[i].posRadius.w, bodies[j].posRadius.w);
  return axis * min(speed / max(dot(axis, inverseInertia * axis), 1e-12), arm * support);
}

fn solveShapePair(i: u32, j: u32, lane: u32) {
  var bi = bodies[i]; var bj = bodies[j];
  let wheelI = isPinnedWheel(i); let wheelJ = isPinnedWheel(j);
  let wi = select(bi.props.x, 0.0, bi.props.z > 0.5 || wheelI);
  let wj = select(bj.props.x, 0.0, bj.props.z > 0.5 || wheelJ);
  let close = !(bi.velocity.w < 0.5 || bj.velocity.w < 0.5) &&
    !(length(bj.posRadius.xyz - bi.posRadius.xyz) > SHAPE_BOUND * (bi.posRadius.w + bj.posRadius.w)) && !(wi + wj <= 0.0);
  if (!uniformGate(close, lane)) { return; }
  let contact = deepestShapeContact(i, j, lane);
  var pi = poses[i]; var pj = poses[j];
  let touching = !(dot(contact.normal, contact.normal) < 0.5);
  if (touching) {
    let n = contact.normal;
    let depth = max(0.0, -contact.distance);
    bi.posRadius = vec4f(bi.posRadius.xyz - n * depth * wi / (wi + wj), bi.posRadius.w);
    bj.posRadius = vec4f(bj.posRadius.xyz + n * depth * wj / (wi + wj), bj.posRadius.w);
    let iiRaw = inverseInertiaWorld(pi, bi.posRadius.w);
    var ii = iiRaw * wi;
    if (wheelI) { ii = mat3x3f(vec3f(0.0), vec3f(0.0), vec3f(0.0, 0.0, iiRaw[2][2] * bi.props.x)); }
    let ijRaw = inverseInertiaWorld(pj, bj.posRadius.w);
    var ij = ijRaw * wj;
    if (wheelJ) { ij = mat3x3f(vec3f(0.0), vec3f(0.0), vec3f(0.0, 0.0, ijRaw[2][2] * bj.props.x)); }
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
      let turn = pairRolled(i, j, pj.angular.xyz - pi.angular.xyz, ii + ij, impulse);
      pi.angular = vec4f(pi.angular.xyz + ii * turn, pi.angular.w);
      pj.angular = vec4f(pj.angular.xyz - ij * turn, pj.angular.w);
    }
    if (wheelI) { pi.angular = vec4f(0.0, 0.0, pi.angular.z, pi.angular.w); }
    if (wheelJ) { pj.angular = vec4f(0.0, 0.0, pj.angular.z, pj.angular.w); }
  }
  // Every lane has read both bodies before lane 0 replaces them.
  workgroupBarrier();
  if (touching && lane == 0u) { bodies[i] = bi; bodies[j] = bj; poses[i] = pi; poses[j] = pj; }
  storageBarrier();
  if (!uniformGate(!wheelI && !wheelJ, lane)) { return; }
  solvePairRest(i, j, lane);
}

// The rest of the support. The deepest sample alone carried the weight: pushed out, it left every other sample of the
// base clear of the floor, so each substep kicked the body round that one point. A pebble at rest rocked at 0.5 rad/s,
// turned without end and pumped the water caught under it (0.5 m/s now and then). Among the samples within CONTACT_SKIN
// of the floor, the one that would sink deepest by the next substep: (speed to take off it in cells/s, sample).
const CONTACT_SKIN = 0.0005; // m
// Rolling resistance: a contact is a small patch, which holds back a turn by up to this share of the radius times the
// support. A ball keeps rolling; the others, drawn by samples 7 mm apart, would rock from one to the next for ever.
fn rollingArm(i: u32) -> f32 { return select(0.05, 0.002, shapeOf(i) == 0u); }
fn rolled(w: vec3f, inverseInertia: mat3x3f, support: f32) -> vec3f {
  let spin = length(w);
  if (spin < 1e-6) { return w; }
  return w * max(0.0, 1.0 - support * length(inverseInertia * (w / spin)) / spin);
}
// Speed and spin of body i once the point `arm` of its surface takes off `speed` along n (cells/s), with friction.
fn restedOn(i: u32, v0: vec3f, w0: vec3f, arm: vec3f, n: vec3f, speed: f32, inverseInertia: mat3x3f, r: f32) -> mat2x3f {
  let impulse = speed / (1.0 + dot(n, cross(inverseInertia * cross(arm, n), arm)));
  var v = v0 + impulse * n; var w = w0 + inverseInertia * cross(arm, impulse * n);
  let slip = v + cross(w, arm) - n * dot(v + cross(w, arm), n);
  let slipSpeed = length(slip);
  if (slipSpeed > 1e-6) {
    let t = slip / slipSpeed;
    let friction = min(slipSpeed / (1.0 + dot(t, cross(inverseInertia * cross(arm, t), arm))), CONTACT_FRICTION * impulse);
    v -= friction * t; w -= inverseInertia * cross(arm, friction * t);
  }
  return mat2x3f(v, rolled(w, inverseInertia, rollingArm(i) * r * impulse));
}
fn nextPastWall(lane: u32, i: u32, q: vec4f, x: vec3f, v: vec3f, w: vec3f, a: i32, sign: f32, wall: f32, r: f32, wallSpeed: f32) -> vec2f {
  if (lane == 0u) { atomicStore(&contactKey, 0u); atomicStore(&contactIndex, 0xffffffffu); }
  workgroupBarrier();
  var mine = 0.0;
  var mineK = 0u;
  for (var k = lane; k < SHAPE_SAMPLES; k += BODY_LANES) {
    let arm = contactOffset(i, q, k, r);
    let gap = max(sign * (x[a] + arm[a] - wall), 0.0);
    if (gap * P.hi.w > CONTACT_SKIN) { continue; }
    let closing = sign * (wallSpeed - v[a] - cross(w, arm)[a]) - gap / P.sim.x;
    if (closing > mine) { mine = closing; mineK = k; }
  }
  if (mine > 0.0) { atomicMax(&contactKey, bitcast<u32>(mine)); }
  workgroupBarrier();
  if (mine > 0.0 && bitcast<u32>(mine) == atomicLoad(&contactKey)) { atomicMin(&contactIndex, mineK); }
  workgroupBarrier();
  let hit = vec2f(bitcast<f32>(atomicLoad(&contactKey)), f32(atomicLoad(&contactIndex)));
  workgroupBarrier();
  return hit;
}

// The same between two bodies: the pair's sample within CONTACT_SKIN that closes fastest, held with friction and rolling
// resistance. A cube on a cube rocked at 0.8 rad/s, a pebble on a cube turned by 5 degrees a second.
fn solvePairRest(i: u32, j: u32, lane: u32) {
  let bi = bodies[i]; let bj = bodies[j]; let pi = poses[i]; let pj = poses[j];
  let wi = select(bi.props.x, 0.0, bi.props.z > 0.5); let wj = select(bj.props.x, 0.0, bj.props.z > 0.5);
  if (lane == 0u) { atomicStore(&contactKey, 0u); atomicStore(&contactIndex, 0xffffffffu); }
  workgroupBarrier();
  var mine = 0.0;
  var mineT = 0xffffffffu;
  for (var t = lane; t < 2u * SHAPE_SAMPLES; t += BODY_LANES) {
    let sample = pairSample(i, j, t);
    if (sample.w * P.hi.w > CONTACT_SKIN) { continue; }
    let outward = bodyNormal(select(j, i, t >= SHAPE_SAMPLES), sample.xyz);
    let n = select(-outward, outward, t >= SHAPE_SAMPLES);
    let relative = bj.velocity.xyz + cross(pj.angular.xyz, sample.xyz - bj.posRadius.xyz) -
      bi.velocity.xyz - cross(pi.angular.xyz, sample.xyz - bi.posRadius.xyz);
    let closing = -dot(relative, n) - max(sample.w, 0.0) / P.sim.x;
    if (closing > mine) { mine = closing; mineT = t; }
  }
  if (mineT != 0xffffffffu) { atomicMax(&contactKey, bitcast<u32>(mine)); }
  workgroupBarrier();
  if (mineT != 0xffffffffu && bitcast<u32>(mine) == atomicLoad(&contactKey)) { atomicMin(&contactIndex, mineT); }
  workgroupBarrier();
  let closing = bitcast<f32>(atomicLoad(&contactKey));
  let t = atomicLoad(&contactIndex);
  workgroupBarrier();
  let resting = t != 0xffffffffu && closing * P.hi.w < 0.2;
  if (resting && lane == 0u) {
    let sample = pairSample(i, j, t);
    let outward = bodyNormal(select(j, i, t >= SHAPE_SAMPLES), sample.xyz);
    let n = select(-outward, outward, t >= SHAPE_SAMPLES);
    let ri = sample.xyz - bi.posRadius.xyz; let rj = sample.xyz - bj.posRadius.xyz;
    let ii = inverseInertiaWorld(pi, bi.posRadius.w) * wi; let ij = inverseInertiaWorld(pj, bj.posRadius.w) * wj;
    let impulse = closing / (wi + wj + dot(n, cross(ii * cross(ri, n), ri) + cross(ij * cross(rj, n), rj)));
    var vi = bi.velocity.xyz - impulse * wi * n; var vj = bj.velocity.xyz + impulse * wj * n;
    var si = pi.angular.xyz - ii * cross(ri, impulse * n); var sj = pj.angular.xyz + ij * cross(rj, impulse * n);
    let relative = vj + cross(sj, rj) - vi - cross(si, ri);
    let slip = relative - n * dot(relative, n);
    let slipSpeed = length(slip);
    if (slipSpeed > 1e-6) {
      let along = slip / slipSpeed;
      let tangentMass = wi + wj + dot(along, cross(ii * cross(ri, along), ri) + cross(ij * cross(rj, along), rj));
      let friction = min(slipSpeed / tangentMass, CONTACT_FRICTION * impulse);
      vi += friction * wi * along; vj -= friction * wj * along;
      si += ii * cross(ri, friction * along); sj -= ij * cross(rj, friction * along);
    }
    let turn = pairRolled(i, j, sj - si, ii + ij, impulse);
    si += ii * turn; sj -= ij * turn;
    bodies[i].velocity = vec4f(vi, 1.0); bodies[j].velocity = vec4f(vj, 1.0);
    poses[i].angular = vec4f(si, pi.angular.w); poses[j].angular = vec4f(sj, pj.angular.w);
  }
  storageBarrier();
}

// A held body stops at the glass like any other (it went through it, up to a third of a radius from its centre). The hand
// keeps it from turning or bouncing: it only loses its speed into the contact.
fn solveShapeWalls(i: u32, lane: u32) {
  if (uniformGate(isPinnedWheel(i), lane)) { return; }
  var b = bodies[i]; var pose = poses[i];
  let movable = !(b.velocity.w < 0.5); let held = b.props.z > 0.5; let soft = shapeOf(i) == SOFT_SHAPE;
  let r = b.posRadius.w; let q = pose.orientation;
  let inverseInertia = inverseInertiaWorld(pose, r);
  var x = b.posRadius.xyz; var v = b.velocity.xyz; var w = pose.angular.xyz;
  for (var a = 0; a < 3; a++) { for (var side = 0; side < 2; side++) {
    if (USE_OPEN_TOP && a == 1 && side == 1) { continue; }
    var wall = select(P.lo[a], P.hi[a], side == 1);
    var wallSpeed = 0.0;
    if (USE_WAVE_MAKER && a == 0 && side == 0) { wall = W.z; wallSpeed = W.y; }
    let sign = select(1.0, -1.0, side == 1);
    if (!uniformGate(movable && !(sign * (x[a] - wall) > SHAPE_BOUND * r), lane)) { continue; }
    let hit = deepestPastWall(lane, i, q, x[a], a, sign, wall, r);
    if (hit.x > 0.0) {
      let depth = hit.x;
      let arm = contactOffset(i, q, u32(hit.y), r);
      x[a] += sign * depth;
      let n = sign * axisUnit(a);
      if (held) {
        v -= n * min(dot(v, n) - sign * wallSpeed, 0.0);
        if (soft) { pose = squeeze(pose, n, 0.0, dot(x - b.grabTarget.xyz, n) / r, r); }
      } else {
        w -= n * dot(w, n) * min(1.0, PIVOT_DAMPING * P.sim.x / 8.0);
        let normalSpeed = dot(v + cross(w, arm), n) - sign * wallSpeed;
        if (normalSpeed < 0.0) {
          let restitution = select(0.0, b.props.y, -normalSpeed * P.hi.w > 0.2);
          if (soft) { pose = squeeze(pose, n, -normalSpeed * P.hi.w, 0.0, r); }
          let impulse = -(1.0 + restitution) * normalSpeed / (1.0 + dot(n, cross(inverseInertia * cross(arm, n), arm)));
          v += impulse * n; w += inverseInertia * cross(arm, impulse * n);
          let slip = v + cross(w, arm) - n * dot(v + cross(w, arm), n);
          let speed = length(slip);
          if (speed > 1e-6) {
            let t = slip / speed;
            let friction = min(speed / (1.0 + dot(t, cross(inverseInertia * cross(arm, t), arm))), CONTACT_FRICTION * impulse);
            v -= friction * t; w -= inverseInertia * cross(arm, friction * t);
          }
          w = rolled(w, inverseInertia, rollingArm(i) * r * impulse);
        }
      }
    }
    if (!uniformGate(!held, lane)) { continue; }
    let next = nextPastWall(lane, i, q, x, v, w, a, sign, wall, r, wallSpeed);
    // A blow keeps its restitution: only what rests is held here.
    if (next.x > 0.0 && next.x * P.hi.w < 0.2) {
      let still = restedOn(i, v, w, contactOffset(i, q, u32(next.y), r), sign * axisUnit(a), next.x, inverseInertia, r);
      v = still[0]; w = still[1];
    }
  } }
  b.posRadius = vec4f(x, r); b.velocity = vec4f(v, 1.0);
  pose.angular = vec4f(w, pose.angular.w);
  // Every lane has read bodies[i] before lane 0 replaces it.
  workgroupBarrier();
  if (movable && lane == 0u) { bodies[i] = b; poses[i] = pose; }
  storageBarrier();
}

fn solveShapeContacts(lane: u32) {
  // A fixed eight sweeps propagate support from the floor through a stack. The workgroup atomics only pick the extreme sample: no lane-order dependence.
  for (var sweep = 0; sweep < 8; sweep++) {
    for (var i = 0u; i < P.flags.z; i++) { solveShapeWalls(i, lane); }
    if (USE_FIXED_OBSTACLES) { for (var i = 0u; i < P.flags.z; i++) { solveShapeFixed(i, lane); } }
    for (var i = 0u; i < P.flags.z; i++) { for (var j = i + 1u; j < P.flags.z; j++) { solveShapePair(i, j, lane); } }
  }
}
