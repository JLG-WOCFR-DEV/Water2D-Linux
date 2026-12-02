/**
 * Real-Time 3D WebGPU Fluid Experiments Lab (`labo.html`).
 *
 * Runs 5 interactive 3D fluid mini-simulations at 60 FPS on WebGPU:
 *   0. Glass Pipes & Siphon (water descending through transparent borosilicate tubes)
 *   1. Multi-Tier Overflow Cascade Fountain
 *   2. Dynamic 8-Blade Waterwheel (2-way GPU hydrodynamic torque coupling)
 *   3. Anti-Gravity Double-Helix Vortex (exotic physics)
 *   4. Acoustic Levitation 0g Orbs (exotic physics)
 *
 * Pipeline:
 *   - Compute: 32^3 lock-free spatial hash grid + SPH/PBF pressure, cohesion & XSPH
 *     viscosity + analytic SDF collisions + GPU torque integration for the waterwheel.
 *   - Render: 3D SSFR (view-depth impostor + additive thickness + 2-pass narrow-range
 *     bilateral smoothing) + depth-layered transparent glass & opaque SDF shading
 *     with Cauchy RGB refraction, Beer-Lambert absorption, caustics, and ACES filmic.
 */

import {
  LAB_BOUNDS_MAX,
  LAB_BOUNDS_MIN,
  LAB_CELL_CAP,
  LAB_EXPERIMENTS,
  LAB_GRID_CELLS,
  LAB_GRID_DIM,
  LAB_MATERIALS,
  LAB_PARTICLE_COUNT,
  LAB_SCENE_SDF_WGSL,
  getExperimentSpec,
  getMaterialProfile,
  type LabExperimentId,
  type LabLightingId,
} from './waterLabSim';

const COMPUTE_WGSL = /* wgsl */`
struct SimParams {
  dt         : f32,
  time       : f32,
  flow       : f32,
  gravScale  : f32,
  expId      : u32,
  resetFlag  : u32,
  mouseOn    : u32,
  mouseMode  : u32,
  mousePos   : vec4f, // xyz world target, w radius
  mouseVel   : vec4f, // xyz velocity, w particleCount
  bmin       : vec4f,
  bmax       : vec4f,
};

struct WheelState {
  angle  : f32,
  omega  : f32,
  torque : f32,
  pad    : f32,
};

@group(0) @binding(0) var<uniform> P : SimParams;
@group(0) @binding(1) var<storage, read_write> posBuf     : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> velBuf     : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> cellCount  : array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> cellList   : array<u32>;
@group(0) @binding(5) var<storage, read_write> wheel      : WheelState;
@group(0) @binding(6) var<storage, read_write> torqueAcc  : array<atomic<i32>>;

const GRID_N : u32 = ${LAB_GRID_DIM}u;
const CELL_CAP : u32 = ${LAB_CELL_CAP}u;
const PARTICLE_N : u32 = ${LAB_PARTICLE_COUNT}u;
const H_RAD : f32 = 0.12;
const H2 : f32 = H_RAD * H_RAD;
const REST_DENS : f32 = 5.5;

${LAB_SCENE_SDF_WGSL}

fn hash11(n : f32) -> f32 {
  return fract(sin(n * 127.1 + 311.7) * 43758.5453123);
}

fn hash3(i : u32, salt : f32) -> vec3f {
  let fi = f32(i) + salt * 19.37;
  return vec3f(hash11(fi * 1.13), hash11(fi * 2.71 + 11.4), hash11(fi * 4.19 + 29.7));
}

fn worldToCell(p : vec3f) -> vec3i {
  let rel = (p - P.bmin.xyz) / max(P.bmax.xyz - P.bmin.xyz, vec3f(0.001));
  let c = vec3i(floor(rel * f32(GRID_N)));
  return clamp(c, vec3i(0), vec3i(i32(GRID_N) - 1));
}

fn cellIndex(c : vec3i) -> u32 {
  return u32(c.x) + u32(c.y) * GRID_N + u32(c.z) * GRID_N * GRID_N;
}

fn emitParticle(i : u32, salt : f32, initMode : bool) -> array<vec4f, 2> {
  let r = hash3(i, salt);
  let ang = r.x * 6.2831853;
  let rad = sqrt(r.y);
  var p = vec3f(0.0, 1.0, 0.0);
  var v = vec3f(0.0);
  var foam = 0.0;

  if (P.expId == 0u) {
    // 0: Glass Pipes & Siphon
    if (initMode && i < PARTICLE_N * 48u / 100u) {
      // Pre-fill catch basin slightly
      p = vec3f((r.x * 2.0 - 1.0) * 1.55, 0.12 + r.y * 0.24, (r.z * 2.0 - 1.0) * 0.92);
      v = vec3f(0.0);
    } else if (initMode && i < PARTICLE_N * 82u / 100u) {
      // Pre-fill along the S-pipe segments so flow is active immediately
      let segF = r.x * 3.999;
      let seg = min(u32(segF), 3u);
      let t = fract(segF);
      let a = pipeTubeCenter(seg);
      let b = pipeTubeCenter(seg + 1u);
      let dir = normalize(b - a);
      p = mix(a, b, t) + vec3f(cos(ang) * 0.11 * rad, (r.z - 0.5) * 0.10, sin(ang) * 0.11 * rad);
      v = dir * 1.85;
      foam = 0.22;
    } else {
      // Emit smoothly from upper faucet nozzle into glass funnel
      let nozR = 0.065 * rad;
      p = vec3f(-1.45 + cos(ang) * nozR, 3.06 - r.z * 0.14, -0.15 + sin(ang) * nozR);
      v = vec3f(0.18 + (r.x - 0.5) * 0.12, -1.65 - 0.45 * P.flow, (r.z - 0.5) * 0.12);
      foam = 0.30;
    }
  } else if (P.expId == 1u) {
    // 1: Multi-Tier Cascade Fountain
    if (initMode && i < PARTICLE_N * 36u / 100u) {
      let pr = sqrt(r.y) * 1.52;
      p = vec3f(cos(ang) * pr, 0.14 + r.z * 0.18, sin(ang) * pr);
      v = vec3f(0.0);
    } else if (initMode && i < PARTICLE_N * 62u / 100u) {
      let pr = 0.24 + sqrt(r.y) * 0.78;
      p = vec3f(cos(ang) * pr, 1.15 + r.z * 0.14, sin(ang) * pr);
      v = vec3f(cos(ang) * 0.55, -0.05, sin(ang) * 0.55);
    } else if (initMode && i < PARTICLE_N * 80u / 100u) {
      let pr = 0.18 + sqrt(r.y) * 0.36;
      p = vec3f(cos(ang) * pr, 1.84 + r.z * 0.12, sin(ang) * pr);
      v = vec3f(cos(ang) * 0.45, 0.05, sin(ang) * 0.45);
    } else {
      // Pressurized upward central fountain jet arching over upper bowl
      let jetR = 0.055 * rad;
      let spread = 0.52 + 0.48 * r.z;
      p = vec3f(cos(ang) * jetR, 2.16 + r.z * 0.12, sin(ang) * jetR);
      v = vec3f(cos(ang) * spread, 3.25 + 1.15 * P.flow + r.y * 0.55, sin(ang) * spread);
      foam = 0.32;
    }
  } else if (P.expId == 2u) {
    // 2: Dynamic Waterwheel
    if (initMode && i < PARTICLE_N * 45u / 100u) {
      p = vec3f((r.x * 2.0 - 1.0) * 1.55, 0.12 + r.y * 0.20, (r.z * 2.0 - 1.0) * 0.85);
      v = vec3f(0.0);
    } else if (initMode && i < PARTICLE_N * 72u / 100u) {
      let t = r.x;
      p = mix(vec3f(-1.45, 2.66, 0.0), vec3f(-0.38, 2.14, 0.0), t) + vec3f(0.0, r.y * 0.08, (r.z - 0.5) * 0.36);
      v = vec3f(1.8, -0.82, 0.0);
    } else {
      // Aqueduct inlet stream hitting wheel blades from top-left
      p = vec3f(-1.46 + r.x * 0.14, 2.66 + r.y * 0.10, (r.z - 0.5) * 0.34);
      v = vec3f(1.65 + 0.65 * P.flow, -0.58, (r.z - 0.5) * 0.08);
      foam = 0.28;
    }
  } else if (P.expId == 3u) {
    // 3: Anti-Gravity Double Helix
    if (initMode && i < PARTICLE_N * 35u / 100u) {
      let pr = 0.25 + rad * 1.25;
      p = vec3f(cos(ang) * pr, 0.14 + r.z * 0.14, sin(ang) * pr);
      v = vec3f(-sin(ang) * 0.9, 0.2, cos(ang) * 0.9);
    } else {
      let arm = select(0.0, 3.14159265, (i & 1u) == 1u);
      let h = select(0.18 + r.z * 0.22, 0.20 + r.z * 2.55, initMode);
      let spiral = h * 2.35 + arm + P.time * 1.4;
      let rHelix = mix(0.92, 0.52, clamp(h / 2.7, 0.0, 1.0));
      p = vec3f(cos(spiral) * rHelix, h, sin(spiral) * rHelix) + (r - 0.5) * 0.16;
      v = vec3f(-sin(spiral) * 1.7, 1.15, cos(spiral) * 1.7);
      foam = 0.35;
    }
  } else {
    // 4: Acoustic Levitation 0g Orbs (3 levitating liquid spheres)
    let orb = i % 3u;
    var c = vec3f(0.0, 1.55, 0.0);
    var orbR = 0.42;
    if (orb == 1u) { c = vec3f(0.95, 1.88, 0.25); orbR = 0.31; }
    else if (orb == 2u) { c = vec3f(-0.92, 1.24, -0.22); orbR = 0.31; }
    let phi = acos(clamp(1.0 - 2.0 * r.z, -1.0, 1.0));
    let rr = pow(r.y, 0.3333) * orbR;
    p = c + vec3f(sin(phi) * cos(ang), cos(phi), sin(phi) * sin(ang)) * rr;
    v = vec3f(-sin(ang) * 0.25, 0.0, cos(ang) * 0.25);
    foam = 0.12;
  }
  return array<vec4f, 2>(vec4f(p, foam), vec4f(v, REST_DENS));
}

@compute @workgroup_size(64)
fn kInit(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= PARTICLE_N) { return; }
  if (P.resetFlag == 0u) { return; }
  let res = emitParticle(i, f32(P.expId) * 7.13 + 1.0, true);
  posBuf[i] = res[0];
  velBuf[i] = res[1];
  if (i == 0u) {
    wheel.angle = 0.0;
    wheel.omega = select(0.0, -1.6, P.expId == 2u);
    wheel.torque = 0.0;
  }
}

@compute @workgroup_size(64)
fn kClearGrid(@builtin(global_invocation_id) gid : vec3u) {
  let c = gid.x;
  if (c < ${LAB_GRID_CELLS}u) {
    atomicStore(&cellCount[c], 0u);
  }
  if (c == 0u) {
    atomicStore(&torqueAcc[0], 0);
  }
}

@compute @workgroup_size(64)
fn kBuildGrid(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= PARTICLE_N) { return; }
  let p = posBuf[i].xyz;
  let cid = cellIndex(worldToCell(p));
  let slot = atomicAdd(&cellCount[cid], 1u);
  if (slot < CELL_CAP) {
    cellList[cid * CELL_CAP + slot] = i;
  }
}

@compute @workgroup_size(64)
fn kStepFluid(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= PARTICLE_N) { return; }
  var p4 = posBuf[i];
  var v4 = velBuf[i];
  var p = p4.xyz;
  var v = v4.xyz;
  var foam = p4.w;

  let c0 = worldToCell(p);
  var rho = 1.0;
  var fPress = vec3f(0.0);
  var fCoh = vec3f(0.0);
  var vAvg = vec3f(0.0);
  var wSum = 0.0;
  var nCount = 0u;

  for (var dz = -1; dz <= 1; dz++) {
    let cz = c0.z + dz;
    if (cz < 0 || cz >= i32(GRID_N)) { continue; }
    for (var dy = -1; dy <= 1; dy++) {
      let cy = c0.y + dy;
      if (cy < 0 || cy >= i32(GRID_N)) { continue; }
      for (var dx = -1; dx <= 1; dx++) {
        let cx = c0.x + dx;
        if (cx < 0 || cx >= i32(GRID_N)) { continue; }
        let cid = cellIndex(vec3i(cx, cy, cz));
        let cnt = min(atomicLoad(&cellCount[cid]), CELL_CAP);
        let base = cid * CELL_CAP;
        for (var k = 0u; k < cnt; k++) {
          let j = cellList[base + k];
          if (j == i) { continue; }
          let diff = p - posBuf[j].xyz;
          let r2 = dot(diff, diff);
          if (r2 >= H2 || r2 < 1e-8) { continue; }
          let r = sqrt(r2);
          let q = 1.0 - r / H_RAD;
          let q2 = q * q;
          rho += q2 * q;
          nCount++;

          let dir = diff / r;
          // Calibrated soft near-pressure + cohesive surface tension (no explosive popcorn!)
          let rep = q2 * 2.4 + q2 * q * 6.5;
          fPress += dir * rep;
          let cohMask = smoothstep(0.22, 0.62, r / H_RAD) * (1.0 - r / H_RAD);
          fCoh -= dir * cohMask;

          let vj = velBuf[j].xyz;
          vAvg += (vj - v) * q2;
          wSum += q2;
        }
      }
    }
  }

  // Clamp total neighbor pressure so dense streams never explode out of glass pipes
  let pressLen = length(fPress);
  if (pressLen > 18.0) { fPress *= 18.0 / pressLen; }
  let pressK = select(1.0, 0.65, P.expId >= 3u);
  let cohK = select(select(1.8, 2.6, P.expId == 0u), 5.5, P.expId == 4u);
  let viscK = select(0.28, 0.36, P.expId == 4u);

  var acc = fPress * pressK + fCoh * cohK;
  if (wSum > 1e-4) {
    v += (vAvg / (1.0 + wSum)) * viscK;
  }

  // Experiment-specific forces
  if (P.expId <= 2u) {
    acc.y -= 9.81 * P.gravScale;
    // Gentle guide inside glass pipe so water streams glide smoothly along the S-bends
    if (P.expId == 0u && p.y > 0.85 && p.x < 1.24) {
      let innerD = sdPipeInner(p);
      if (innerD < 0.12) {
        acc.x += 2.2;
      }
    }
  } else if (P.expId == 3u) {
    // Anti-gravity double helix vortex!
    let arm = select(0.0, 3.14159265, (i & 1u) == 1u);
    let hNorm = clamp(p.y / 2.65, 0.0, 1.0);
    let targetR = mix(0.88, 0.48, hNorm);
    let targetAng = p.y * 2.55 + arm + P.time * 1.5;
    let targetXZ = vec2f(cos(targetAng), sin(targetAng)) * targetR;
    let toRibbon = targetXZ - p.xz;
    let tang = normalize(vec2f(-p.z, p.x) + vec2f(1e-4, 0.0));
    acc.x += toRibbon.x * 16.0 + tang.x * 3.4;
    acc.z += toRibbon.y * 16.0 + tang.y * 3.4;
    // Upward anti-gravity lift inside the helix ribbons, descending gently on outer halo
    let rXZ = length(p.xz);
    let lift = mix(4.2, -3.5, smoothstep(1.05, 1.45, rXZ)) * (0.45 + 0.55 * P.flow);
    acc.y += lift;
    if (p.y > 2.65) {
      acc.y -= (p.y - 2.65) * 18.0;
    }
    v *= 0.985;
  } else {
    // 4: Acoustic Levitation 0g — 3 lush orbiting levitating liquid orbs!
    let cy = 1.55;
    let orb = i % 3u;
    var nodeTarget = vec3f(0.0, cy + 0.16 * sin(P.time * 1.4), 0.0);
    var orbShellR = 0.34;
    if (orb == 1u) {
      nodeTarget = vec3f(1.02 * cos(P.time * 0.6), cy + 0.34 + 0.14 * cos(P.time * 1.7), 1.02 * sin(P.time * 0.6));
      orbShellR = 0.25;
    } else if (orb == 2u) {
      nodeTarget = vec3f(-1.02 * cos(P.time * 0.6), cy - 0.28 + 0.14 * sin(P.time * 1.6), -1.02 * sin(P.time * 0.6));
      orbShellR = 0.25;
    }
    let toN = nodeTarget - p;
    let distN = length(toN) + 1e-4;
    // Soft hollow harmonic well: zero inward collapse inside orbShellR so liquid stays lush & wobbling!
    let radialErr = max(distN - orbShellR * 0.72, 0.0);
    let pull = min(14.0, 18.0 * radialErr);
    acc += (toN / distN) * pull;
    let relOrb = p - nodeTarget;
    acc += vec3f(-relOrb.z, 0.0, relOrb.x) * 2.2;
    v *= 0.982;
  }

  // Interactive 3D mouse wand (stir / slice / burst)
  if (P.mouseOn != 0u) {
    let toM = p - P.mousePos.xyz;
    let mDist = length(toM);
    let mRad = max(P.mousePos.w, 0.25);
    if (mDist < mRad) {
      let w = 1.0 - mDist / mRad;
      let w2 = w * w;
      if (P.mouseMode == 0u) {
        acc += P.mouseVel.xyz * w2 * 38.0 + normalize(toM + vec3f(0.0, 1e-4, 0.0)) * w2 * 8.5;
      } else {
        // Vortex / attract wand
        acc -= normalize(toM + vec3f(0.0, 1e-4, 0.0)) * w2 * 24.0;
      }
      foam = max(foam, w2 * 0.85);
    }
  }

  v += acc * P.dt;
  let maxSpd = 6.2;
  let spd = length(v);
  if (spd > maxSpd) { v = v * (maxSpd / spd); }
  p += v * P.dt;

  // Exact 2-iteration SDF solid & glass collision
  let wheelAng = wheel.angle;
  let pRad = 0.048;
  for (var it = 0u; it < 2u; it++) {
    let hit = evalSceneSdf(p, P.expId, wheelAng);
    if (hit.dist < pRad) {
      let n = sceneSdfNormal(p, P.expId, wheelAng);
      let pen = pRad - hit.dist;
      p += n * pen;

      // 2-way fluid <-> rotating waterwheel blade coupling!
      if (P.expId == 2u && hit.mat == 3u) {
        let wCenter = vec3f(0.12, 1.18, 0.0);
        let rW = p - wCenter;
        let vBlade = vec3f(-wheel.omega * rW.y, wheel.omega * rW.x, 0.0);
        let vRel = v - vBlade;
        let vn = dot(vRel, n);
        if (vn < 0.0) {
          let imp = -1.25 * vn;
          v += n * imp;
          // Tangential friction pulls particle with blade + transfers real hydrodynamic torque to wheel!
          let dv = n * imp;
          let torqueZ = -(rW.x * dv.y - rW.y * dv.x);
          atomicAdd(&torqueAcc[0], i32(clamp(torqueZ * 1000.0, -5000.0, 5000.0)));
          foam = max(foam, clamp(abs(vn) * 0.25, 0.0, 0.85));
        }
      } else {
        let vn = dot(v, n);
        if (vn < 0.0) {
          let bounce = select(0.12, 0.06, hit.mat == 1u);
          let dampT = select(0.985, 0.994, hit.mat == 1u); // Glass is extra slick!
          v = (v - n * vn) * dampT - n * vn * bounce;
          if (abs(vn) > 1.35) { foam = max(foam, clamp((abs(vn) - 1.2) * 0.35, 0.0, 0.9)); }
        }
      }
    }
  }

  // World safety floor & walls
  if (p.y < P.bmin.y + 0.05) { p.y = P.bmin.y + 0.05; if (v.y < 0.0) { v.y *= -0.15; v.x *= 0.94; v.z *= 0.94; } }
  if (p.y > P.bmax.y - 0.05) { p.y = P.bmax.y - 0.05; if (v.y > 0.0) { v.y *= -0.25; } }
  if (p.x < P.bmin.x + 0.06) { p.x = P.bmin.x + 0.06; if (v.x < 0.0) { v.x *= -0.25; } }
  if (p.x > P.bmax.x - 0.06) { p.x = P.bmax.x - 0.06; if (v.x > 0.0) { v.x *= -0.25; } }
  if (p.z < P.bmin.z + 0.06) { p.z = P.bmin.z + 0.06; if (v.z < 0.0) { v.z *= -0.25; } }
  if (p.z > P.bmax.z - 0.06) { p.z = P.bmax.z - 0.06; if (v.z > 0.0) { v.z *= -0.25; } }

  // Continuous closed-loop hydraulic recirculation for Pipes, Fountain & Waterwheel
  let flowActive = P.flow > 0.05 && P.expId <= 2u;
  if (flowActive) {
    let rCycle = hash11(f32(i) * 0.713 + P.time * 13.7);
    let inBasin = p.y < 0.34 && length(v) < 1.35;
    let outOfBounds = p.y < 0.08 && (abs(p.x) > 1.72 || abs(p.z) > 1.22);
    let rate = select(0.011, 0.024, P.expId == 1u) * P.flow;
    if (outOfBounds || (inBasin && rCycle < rate)) {
      let em = emitParticle(i, P.time * 17.3 + f32(i) * 0.01, false);
      p = em[0].xyz;
      v = em[1].xyz;
      foam = em[0].w;
    }
  } else if (P.expId == 3u && p.y > 2.85 && hash11(f32(i) + P.time * 9.3) < 0.04) {
    // Recycle top vortex halo gently back to the mirror pool rim
    let em = emitParticle(i, P.time * 11.7 + f32(i) * 0.03, false);
    p = vec3f(em[0].x * 1.15, 0.16, em[0].z * 1.15);
    v = em[1].xyz * 0.7;
  }

  // Update foam / aeration energy strictly on fast splashing impacts
  let turb = clamp((length(v) - 3.0) * 0.24, 0.0, 0.85) * select(0.25, 0.85, nCount < 6u);
  foam = clamp(max(foam - P.dt * 1.25, turb), 0.0, 0.9);

  posBuf[i] = vec4f(p, foam);
  velBuf[i] = vec4f(v, rho);
}

@compute @workgroup_size(1)
fn kStepWheel() {
  if (P.expId != 2u) { return; }
  let rawTorque = f32(atomicLoad(&torqueAcc[0])) * 0.001;
  let smoothT = mix(wheel.torque, rawTorque, 0.28);
  let inertia = 14.5;
  var omega = wheel.omega + (smoothT / inertia) * P.dt;
  // Bearing viscous damping + max realistic angular speed
  omega *= exp(-0.42 * P.dt);
  omega = clamp(omega, -6.5, 6.5);
  wheel.omega = omega;
  wheel.angle = (wheel.angle + omega * P.dt) % 6.2831853;
  wheel.torque = smoothT;
}
`;

const DEPTH_THICK_WGSL = /* wgsl */`
struct RenderParams {
  viewProj   : mat4x4f,
  camPos     : vec4f, // xyz eye, w ptRadius
  camRight   : vec4f, // xyz right, w aspect
  camUp      : vec4f, // xyz up, w tanHalfFov
  camFwd     : vec4f, // xyz fwd, w time
  viewport   : vec4f, // w, h, expId, matId
  opt0       : vec4f, // sigmaR, sigmaG, sigmaB, ior
  opt1       : vec4f, // scatterR, scatterG, scatterB, f0
  opt2       : vec4f, // metallic, glowGain, lightMode, flow
};

@group(0) @binding(0) var<uniform> R : RenderParams;
@group(0) @binding(1) var<storage, read> posBuf : array<vec4f>;
@group(0) @binding(2) var<storage, read> velBuf : array<vec4f>;

struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) uv        : vec2f,
  @location(1) viewDepth : f32,
  @location(2) speed     : f32,
  @location(3) foam      : f32,
  @location(4) radWorld  : f32,
};

fn quadCorner(vi : u32) -> vec2f {
  if (vi == 1u || vi == 4u) { return vec2f( 1.0, -1.0); }
  if (vi == 2u || vi == 5u) { return vec2f(-1.0,  1.0); }
  if (vi == 3u)             { return vec2f( 1.0,  1.0); }
  return vec2f(-1.0, -1.0);
}

@vertex
fn vsDepth(@builtin(vertex_index) vi : u32, @builtin(instance_index) ii : u32) -> VSOut {
  let p4 = posBuf[ii];
  let v4 = velBuf[ii];
  let q = quadCorner(vi);
  let rad = R.camPos.w;
  let wp = p4.xyz + (R.camRight.xyz * q.x + R.camUp.xyz * q.y) * rad;
  let clip = R.viewProj * vec4f(wp, 1.0);
  let vd = dot(p4.xyz - R.camPos.xyz, R.camFwd.xyz);
  var o : VSOut;
  o.pos = clip;
  o.uv = q;
  o.viewDepth = vd;
  o.speed = length(v4.xyz);
  o.foam = p4.w;
  o.radWorld = rad;
  return o;
}

struct DepthOut {
  @builtin(frag_depth) z : f32,
  @location(0) col       : vec4f,
};

@fragment
fn fsDepth(in : VSOut) -> DepthOut {
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0) { discard; }
  let nz = sqrt(max(1.0 - r2, 0.0));
  let sphereD = max(in.viewDepth - nz * in.radWorld, 0.08);
  // Perspective depth in [0, 1] matching persp(near=0.1, far=40)
  let near = 0.1;
  let far = 40.0;
  let zNdc = (far * (sphereD - near)) / (sphereD * (far - near));
  var o : DepthOut;
  o.z = clamp(zNdc, 0.0, 1.0);
  o.col = vec4f(sphereD, in.speed, in.foam, 1.0);
  return o;
}

@vertex
fn vsThick(@builtin(vertex_index) vi : u32, @builtin(instance_index) ii : u32) -> VSOut {
  let p4 = posBuf[ii];
  let v4 = velBuf[ii];
  let q = quadCorner(vi);
  let rad = R.camPos.w * 1.45;
  let wp = p4.xyz + (R.camRight.xyz * q.x + R.camUp.xyz * q.y) * rad;
  var o : VSOut;
  o.pos = R.viewProj * vec4f(wp, 1.0);
  o.uv = q;
  o.viewDepth = dot(p4.xyz - R.camPos.xyz, R.camFwd.xyz);
  o.speed = length(v4.xyz);
  o.foam = p4.w;
  o.radWorld = rad;
  return o;
}

@fragment
fn fsThick(in : VSOut) -> @location(0) vec4f {
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0) { discard; }
  let th = exp(-r2 * 2.4) * 0.24;
  return vec4f(th, 0.0, 0.0, 1.0);
}
`;

const BLUR_WGSL = /* wgsl */`
struct BlurDir {
  texel : vec2f, // (dx, dy) in UV units
  range : f32,
  pad   : f32,
};

@group(0) @binding(0) var samp : sampler;
@group(0) @binding(1) var texIn : texture_2d<f32>;
@group(0) @binding(2) var<uniform> B : BlurDir;

struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) uv        : vec2f,
};

@vertex
fn vs(@builtin(vertex_index) vi : u32) -> VSOut {
  var x = -1.0; if (vi == 1u || vi == 3u) { x = 1.0; }
  var y = -1.0; if (vi >= 2u) { y = 1.0; }
  var o : VSOut;
  o.pos = vec4f(x, y, 0.0, 1.0);
  o.uv = vec2f((x + 1.0) * 0.5, 1.0 - (y + 1.0) * 0.5);
  return o;
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4f {
  let c = textureSampleLevel(texIn, samp, in.uv, 0.0);
  if (c.a < 0.5 || c.r <= 0.05) { return c; }
  let d0 = c.r;
  let lim = B.range;
  var sumD = d0;
  var sumSpd = c.g;
  var sumFoam = c.b;
  var wSum = 1.0;
  // Asymmetric narrow-range bilateral depth smoothing (6 taps each side for glassy sheet)
  let rad = clamp(4.8 / max(d0, 0.55), 1.0, 3.8);
  for (var k = 1; k <= 6; k++) {
    let fk = f32(k);
    let sp = exp(-fk * fk * 0.09);
    let off = B.texel * fk * rad;
    for (var s = -1; s <= 1; s += 2) {
      let sampV = textureSampleLevel(texIn, samp, in.uv + off * f32(s), 0.0);
      if (sampV.a < 0.5 || sampV.r <= 0.05) { continue; }
      let dz = sampV.r - d0;
      if (dz > lim) { continue; }
      let clampedD = max(sampV.r, d0 - lim);
      let fg = select(1.0, 0.35, sampV.r < d0 - lim);
      let rg = exp(-(clampedD - d0) * (clampedD - d0) / max(lim * lim * 0.45, 1e-5));
      let w = sp * rg * fg;
      sumD += clampedD * w;
      sumSpd += sampV.g * w;
      sumFoam += sampV.b * w;
      wSum += w;
    }
  }
  return vec4f(sumD / wSum, sumSpd / wSum, sumFoam / wSum, 1.0);
}
`;

const SHADE_WGSL = /* wgsl */`
struct RenderParams {
  viewProj   : mat4x4f,
  camPos     : vec4f,
  camRight   : vec4f,
  camUp      : vec4f,
  camFwd     : vec4f,
  viewport   : vec4f,
  opt0       : vec4f, // sigmaR, sigmaG, sigmaB, ior
  opt1       : vec4f, // scatterR, scatterG, scatterB, f0
  opt2       : vec4f, // metallic, glowGain, lightMode, flow
};

struct WheelState {
  angle  : f32,
  omega  : f32,
  torque : f32,
  pad    : f32,
};

@group(0) @binding(0) var<uniform> R : RenderParams;
@group(0) @binding(1) var samp : sampler;
@group(0) @binding(2) var texDepth : texture_2d<f32>;
@group(0) @binding(3) var texThick : texture_2d<f32>;
@group(0) @binding(4) var<storage, read> wheel : WheelState;

${LAB_SCENE_SDF_WGSL}

struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) uv        : vec2f,
};

@vertex
fn vs(@builtin(vertex_index) vi : u32) -> VSOut {
  var x = -1.0; if (vi == 1u || vi == 3u) { x = 1.0; }
  var y = -1.0; if (vi >= 2u) { y = 1.0; }
  var o : VSOut;
  o.pos = vec4f(x, y, 0.0, 1.0);
  o.uv = vec2f((x + 1.0) * 0.5, 1.0 - (y + 1.0) * 0.5);
  return o;
}

fn sunDir() -> vec3f {
  let lm = R.opt2.z;
  if (lm > 1.5) { return normalize(vec3f(-0.35, 0.72, 0.60)); } // night moon/spot
  if (lm > 0.5) { return normalize(vec3f(-0.82, 0.24, 0.52)); } // golden sunset
  return normalize(vec3f(0.48, 0.78, 0.40));                    // crisp studio day
}

fn sunColor() -> vec3f {
  let lm = R.opt2.z;
  if (lm > 1.5) { return vec3f(0.55, 0.78, 1.05); }
  if (lm > 0.5) { return vec3f(1.35, 0.76, 0.42); }
  return vec3f(1.18, 1.12, 1.02);
}

fn envSky(rd : vec3f) -> vec3f {
  let L = sunDir();
  let lm = R.opt2.z;
  let y = clamp(rd.y * 0.5 + 0.5, 0.0, 1.0);
  var sky = mix(vec3f(0.16, 0.24, 0.34), vec3f(0.58, 0.78, 0.96), smoothstep(0.08, 0.92, y));
  if (lm > 1.5) {
    sky = mix(vec3f(0.015, 0.028, 0.055), vec3f(0.05, 0.11, 0.22), smoothstep(0.05, 0.95, y));
  } else if (lm > 0.5) {
    sky = mix(vec3f(0.16, 0.09, 0.16), vec3f(0.95, 0.44, 0.24), smoothstep(0.10, 0.58, y));
    sky = mix(sky, vec3f(0.24, 0.38, 0.68), smoothstep(0.55, 0.96, y));
  }
  // Studio overhead softbox + crisp sun disc
  let softbox = smoothstep(0.58, 0.88, rd.y) * smoothstep(0.62, 0.08, abs(rd.x));
  let sunDisc = pow(max(dot(rd, L), 0.0), 220.0) * 4.5 + pow(max(dot(rd, L), 0.0), 16.0) * 0.28;
  let rim = pow(max(dot(rd, normalize(vec3f(-L.x, 0.25, -L.z))), 0.0), 10.0) * 0.30;
  let sbScale = select(0.58, 0.18, lm > 1.5);
  return sky + vec3f(1.0, 0.98, 0.95) * softbox * sbScale + sunColor() * sunDisc + vec3f(0.28, 0.68, 0.95) * rim;
}

fn causticPattern(p : vec2f, t : f32) -> f32 {
  let q1 = p * 3.8 + vec2f(t * 0.85, -t * 0.62);
  let q2 = p * 5.2 + vec2f(-t * 0.74, t * 0.91);
  let w1 = abs(sin(q1.x + cos(q1.y * 1.3)) * cos(q1.y - sin(q1.x * 1.1)));
  let w2 = abs(sin(q2.x * 1.15 - cos(q2.y)) * cos(q2.y * 1.2 + sin(q2.x)));
  let web = pow(clamp(1.0 - min(w1, w2), 0.0, 1.0), 3.2);
  return web;
}

fn shadeFloor(ro : vec3f, rd : vec3f, tMax : f32) -> vec4f {
  if (rd.y >= -1e-4) { return vec4f(envSky(rd), 1e5); }
  let t = (0.0 - ro.y) / rd.y;
  if (t < 0.01 || t > min(tMax, 28.0)) { return vec4f(envSky(rd), 1e5); }
  let hp = ro + rd * t;
  let lm = R.opt2.z;
  var base = vec3f(0.46, 0.51, 0.57);
  if (lm > 1.5) { base = vec3f(0.06, 0.09, 0.14); }
  else if (lm > 0.5) { base = vec3f(0.36, 0.29, 0.28); }
  let gridX = smoothstep(0.014, 0.032, abs(fract(hp.x * 1.25 + 0.5) - 0.5));
  let gridZ = smoothstep(0.014, 0.032, abs(fract(hp.z * 1.25 + 0.5) - 0.5));
  let tile = mix(0.84, 1.0, gridX * gridZ);
  let L = sunDir();
  var col = base * tile * (0.34 + 0.72 * max(L.y, 0.15));

  // Soft contact shadow under the apparatus
  let radApp = length(hp.xz);
  col *= mix(0.68, 1.0, smoothstep(0.4, 2.2, radApp));

  // Live dancing caustic webs under the basin/pool/waterwheel!
  let inCaustZone = 1.0 - smoothstep(1.35, 1.95, radApp);
  let cWeb = causticPattern(hp.xz, R.camFwd.w);
  let cWebR = causticPattern(hp.xz + vec2f(0.018, 0.0), R.camFwd.w);
  let cWebB = causticPattern(hp.xz - vec2f(0.018, 0.0), R.camFwd.w);
  let cRgb = vec3f(cWebR, cWeb, cWebB);
  let caustTint = select(vec3f(0.42, 0.88, 1.0), vec3f(0.20, 0.72, 1.35), R.opt2.y > 0.2);
  let caustGain = select(0.62, 0.22, R.opt2.x > 0.5);
  col += caustTint * cRgb * inCaustZone * caustGain * sunColor();

  let fog = 1.0 - exp(-t * 0.075);
  return vec4f(mix(col, envSky(rd), clamp(fog, 0.0, 1.0)), t);
}

fn shadeOpaqueMat(hp : vec3f, n : vec3f, rd : vec3f, mat : u32) -> vec3f {
  let L = sunDir();
  let V = -rd;
  let H = normalize(L + V);
  let NoL = max(dot(n, L), 0.0);
  let NoV = max(dot(n, V), 0.001);
  let NoH = max(dot(n, H), 0.0);
  var alb = vec3f(0.75);
  var rough = 0.45;
  var metal = 0.0;
  var emiss = vec3f(0.0);

  if (mat == 2u) {
    // Sculpted travertine / light architectural marble for fountain bowls & stands
    let vein = sin(hp.x * 9.0 + hp.y * 5.0 + cos(hp.z * 7.0)) * 0.05;
    alb = vec3f(0.76, 0.74, 0.70) + vec3f(vein);
    rough = 0.38;
    // Wet caustics shimmering on the submerged fountain marble!
    let cW = causticPattern(hp.xz * 1.4, R.camFwd.w);
    alb += vec3f(0.18, 0.42, 0.52) * cW * smoothstep(0.2, 0.9, n.y) * 0.55;
  } else if (mat == 3u) {
    // Warm varnished cedar wood & brushed brass for the dynamic waterwheel
    let radial = length(hp.xy - vec2f(0.12, 1.18));
    let isRim = radial > 0.62 || radial < 0.16;
    alb = select(vec3f(0.52, 0.30, 0.16), vec3f(0.76, 0.60, 0.28), isRim);
    rough = select(0.32, 0.22, isRim);
    metal = select(0.08, 0.82, isRim);
  } else if (mat == 4u) {
    // Brushed chrome nozzles / ultrasonic emitters / anti-gravity ring
    alb = vec3f(0.72, 0.78, 0.84);
    rough = 0.16;
    metal = 0.90;
    if (u32(R.viewport.z) >= 3u) {
      let rimGlow = pow(1.0 - NoV, 2.5);
      emiss = vec3f(0.16, 0.72, 1.15) * (0.45 + 0.85 * rimGlow);
    }
  }
  let F0 = mix(vec3f(0.04), alb, metal);
  let F = F0 + (vec3f(1.0) - F0) * pow(1.0 - NoV, 5.0);
  let diff = alb * (1.0 - metal) * (0.24 + 0.92 * NoL * sunColor());
  let specPow = mix(180.0, 18.0, rough);
  let spec = pow(NoH, specPow) * (1.8 - rough) * sunColor() * F;
  let refl = envSky(reflect(rd, n)) * F * (0.75 - rough * 0.45);
  return diff + spec + refl + emiss;
}

struct TraceRes {
  tOpaque : f32,
  matO    : u32,
  tGlass0 : f32,
  tGlass1 : f32,
};

/** Single-pass analytic raymarch finding nearest opaque solid AND nearest glass entry/exit. */
fn traceScene(ro : vec3f, rd : vec3f, tFloor : f32, expId : u32, wheelAng : f32) -> TraceRes {
  var res = TraceRes(tFloor, 0u, 1e5, 1e5);
  var t = 0.05;
  let tEnd = min(tFloor, 12.0);
  for (var step = 0u; step < 68u; step++) {
    let p = ro + rd * t;
    // Quick bounding sphere exit
    if (dot(p - vec3f(0.0, 1.5, 0.0), p - vec3f(0.0, 1.5, 0.0)) > 16.0 && t > 2.5) {
      break;
    }
    let h = evalSceneSdf(p, expId, wheelAng);
    if (h.dist < 0.004) {
      if (h.mat == 1u) {
        if (res.tGlass0 > 1e4) {
          res.tGlass0 = t;
          t += 0.085; // Step cleanly through thin glass wall to find fluid / far wall
          continue;
        } else if (res.tGlass1 > 1e4) {
          res.tGlass1 = t;
          t += 0.085;
          continue;
        }
        t += 0.05;
        continue;
      } else {
        res.tOpaque = t;
        res.matO = h.mat;
        break;
      }
    }
    t += clamp(h.dist * 0.85, 0.015, 0.35);
    if (t > tEnd) { break; }
  }
  return res;
}

fn compositeGlass(baseCol : vec3f, ro : vec3f, rd : vec3f, tGlass : f32, expId : u32, wheelAng : f32) -> vec3f {
  let hp = ro + rd * tGlass;
  var n = sceneSdfNormal(hp, expId, wheelAng);
  if (dot(n, rd) > 0.0) { n = -n; }
  let V = -rd;
  let L = sunDir();
  let NoV = clamp(dot(n, V), 0.0, 1.0);
  let F = 0.045 + 0.955 * pow(1.0 - NoV, 4.2);
  let refl = envSky(reflect(rd, n));
  let H = normalize(L + V);
  let spec = pow(max(dot(n, H), 0.0), 220.0) * 2.4 + pow(max(dot(n, H), 0.0), 24.0) * 0.14;
  // Subtle borosilicate green-cyan rim absorption
  let rimTint = mix(vec3f(0.95, 0.99, 0.99), vec3f(0.62, 0.90, 0.92), pow(1.0 - NoV, 2.0));
  var out = baseCol * rimTint;
  out = mix(out, refl, clamp(F * 0.72 + 0.05, 0.0, 0.88));
  out += sunColor() * spec;
  return out;
}

fn reconstructWorldPos(uv : vec2f, viewDepth : f32) -> vec3f {
  let ndcX = uv.x * 2.0 - 1.0;
  let ndcY = 1.0 - uv.y * 2.0;
  let tanF = R.camUp.w;
  let aspect = R.camRight.w;
  let ray = R.camFwd.xyz + R.camRight.xyz * (ndcX * tanF * aspect) + R.camUp.xyz * (ndcY * tanF);
  return R.camPos.xyz + ray * viewDepth;
}

fn depthNormal(uv : vec2f, d0 : f32) -> vec3f {
  let texel = vec2f(1.0 / R.viewport.x, 1.0 / R.viewport.y);
  let pC = reconstructWorldPos(uv, d0);
  let dR = textureSampleLevel(texDepth, samp, uv + vec2f(texel.x, 0.0), 0.0);
  let dL = textureSampleLevel(texDepth, samp, uv - vec2f(texel.x, 0.0), 0.0);
  let dU = textureSampleLevel(texDepth, samp, uv - vec2f(0.0, texel.y), 0.0);
  let dD = textureSampleLevel(texDepth, samp, uv + vec2f(0.0, texel.y), 0.0);

  let okR = dR.a > 0.5 && abs(dR.r - d0) < 0.35;
  let okL = dL.a > 0.5 && abs(dL.r - d0) < 0.35;
  let okU = dU.a > 0.5 && abs(dU.r - d0) < 0.35;
  let okD = dD.a > 0.5 && abs(dD.r - d0) < 0.35;

  var dx = R.camRight.xyz * 0.01;
  if (okR && okL) { dx = reconstructWorldPos(uv + vec2f(texel.x, 0.0), dR.r) - reconstructWorldPos(uv - vec2f(texel.x, 0.0), dL.r); }
  else if (okR) { dx = reconstructWorldPos(uv + vec2f(texel.x, 0.0), dR.r) - pC; }
  else if (okL) { dx = pC - reconstructWorldPos(uv - vec2f(texel.x, 0.0), dL.r); }

  var dy = R.camUp.xyz * 0.01;
  if (okU && okD) { dy = reconstructWorldPos(uv - vec2f(0.0, texel.y), dU.r) - reconstructWorldPos(uv + vec2f(0.0, texel.y), dD.r); }
  else if (okU) { dy = reconstructWorldPos(uv - vec2f(0.0, texel.y), dU.r) - pC; }
  else if (okD) { dy = pC - reconstructWorldPos(uv + vec2f(0.0, texel.y), dD.r); }

  let n = cross(dx, dy);
  let l = length(n);
  return select(-R.camFwd.xyz, n / l, l > 1e-7);
}

fn hash31Lab(p : vec3f) -> f32 {
  var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.x + q.y) * q.z);
}

fn noise3Lab(p : vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31Lab(i + vec3f(0.0,0.0,0.0)), hash31Lab(i + vec3f(1.0,0.0,0.0)), u.x),
        mix(hash31Lab(i + vec3f(0.0,1.0,0.0)), hash31Lab(i + vec3f(1.0,1.0,0.0)), u.x), u.y),
    mix(mix(hash31Lab(i + vec3f(0.0,0.0,1.0)), hash31Lab(i + vec3f(1.0,0.0,1.0)), u.x),
        mix(hash31Lab(i + vec3f(0.0,1.0,1.0)), hash31Lab(i + vec3f(1.0,1.0,1.0)), u.x), u.y),
    u.z
  );
}

fn acesFilmic(xIn : vec3f) -> vec3f {
  let x = max(xIn, vec3f(0.0));
  let mapped = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  return pow(mapped, vec3f(1.0 / 2.2));
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4f {
  let ndcX = in.uv.x * 2.0 - 1.0;
  let ndcY = 1.0 - in.uv.y * 2.0;
  let tanF = R.camUp.w;
  let aspect = R.camRight.w;
  let ro = R.camPos.xyz;
  let rayUnnorm = R.camFwd.xyz + R.camRight.xyz * (ndcX * tanF * aspect) + R.camUp.xyz * (ndcY * tanF);
  let rayLen = length(rayUnnorm);
  let rd = rayUnnorm / rayLen;
  let expId = u32(R.viewport.z);
  let wheelAng = wheel.angle;

  // 1. Background sky + architectural studio floor with caustics
  let floorRes = shadeFloor(ro, rd, 1e5);
  var bgCol = floorRes.rgb;
  let tFloor = floorRes.w;

  // 2. Raymarch scene SDF (opaque solids + front/back borosilicate glass walls)
  let tr = traceScene(ro, rd, tFloor, expId, wheelAng);
  if (tr.matO != 0u) {
    let hp = ro + rd * tr.tOpaque;
    let nO = sceneSdfNormal(hp, expId, wheelAng);
    bgCol = shadeOpaqueMat(hp, nO, rd, tr.matO);
  }

  // 3. Check SSFR fluid surface sample
  let fluidS = textureSampleLevel(texDepth, samp, in.uv, 0.0);
  let hasWater = fluidS.a > 0.5 && fluidS.r > 0.05;
  let waterDist = select(1e5, fluidS.r * rayLen, hasWater);
  let waterVisible = hasWater && waterDist < tr.tOpaque + 0.025;

  var col = bgCol;

  // Back glass layer (behind water)
  if (tr.tGlass1 < tr.tOpaque && (!waterVisible || tr.tGlass1 > waterDist)) {
    col = compositeGlass(col, ro, rd, tr.tGlass1, expId, wheelAng);
  }

  // 4. Ultra-realistic fluid shading (Fresnel, Cauchy RGB refraction, Beer-Lambert, SSS, Foam, Mercury/Biolum)
  if (waterVisible) {
    let wp = ro + rd * waterDist;
    var n = depthNormal(in.uv, fluidS.r);
    if (dot(n, -rd) < 0.0) { n = -n; }
    let V = -rd;
    let L = sunDir();
    let NoV = clamp(dot(n, V), 0.0, 1.0);
    let thick = clamp(textureSampleLevel(texThick, samp, in.uv, 0.0).r, 0.05, 4.5);
    let spd = fluidS.g;
    let foamVal = fluidS.b;

    let ior = R.opt0.w;
    let f0 = R.opt1.w;
    let metallic = R.opt2.x;
    let glowGain = R.opt2.y;
    let F = f0 + (1.0 - f0) * pow(1.0 - NoV, 5.0);

    // Reflection + sharp sun glints
    let reflDir = reflect(rd, n);
    let reflCol = envSky(reflDir);
    let H = normalize(L + V);
    let spec = pow(max(dot(n, H), 0.0), 260.0) * 3.8 + pow(max(dot(n, H), 0.0), 28.0) * 0.24;

    if (metallic > 0.5) {
      // Liquid Mercury Chrome: ultra-crisp metallic reflections + subtle liquid rim tint
      let chromeTint = mix(vec3f(0.84, 0.88, 0.94), vec3f(0.98, 0.99, 1.0), NoV);
      let floorRefl = shadeFloor(wp + n * 0.02, reflDir, 14.0).rgb;
      let envR = select(reflCol, floorRefl, reflDir.y < -0.02);
      col = envR * chromeTint * (0.72 + 0.35 * F) + sunColor() * spec * 1.15;
    } else {
      // Cauchy RGB chromatic refraction through the background / floor
      let etaR = 1.0 / max(ior - 0.008, 1.01);
      let etaG = 1.0 / ior;
      let etaB = 1.0 / (ior + 0.010);
      let rR = refract(rd, n, etaR);
      let rG = refract(rd, n, etaG);
      let rB = refract(rd, n, etaB);
      let bgR = shadeFloor(wp, select(reflDir, rR, dot(rR, rR) > 1e-4), 20.0).r;
      let bgG = shadeFloor(wp, select(reflDir, rG, dot(rG, rG) > 1e-4), 20.0).g;
      let bgB = shadeFloor(wp, select(reflDir, rB, dot(rB, rB) > 1e-4), 20.0).b;
      // Blend refracted floor/sky with true background behind the water so opaque objects refract cleanly
      let refrCol = mix(col, vec3f(bgR, bgG, bgB), select(0.72, 0.30, tr.matO != 0u));

      // Beer-Lambert volumetric absorption + deep turquoise subsurface scatter
      let beer = exp(-R.opt0.xyz * thick * 1.15);
      let sss = exp(-thick * 1.25) * pow(clamp(dot(V, -L + n * 0.45), 0.0, 1.0), 2.5);
      var waterBody = refrCol * beer + R.opt1.xyz * (vec3f(1.0) - beer) * (0.35 + 0.75 * max(L.y, 0.15));
      waterBody += R.opt1.xyz * sss * 0.85 * sunColor();

      // Delicate organic cellular foam strictly on turbulent impacts & crests
      let fp = wp * 11.0 + vec3f(R.camFwd.w * 1.4, -R.camFwd.w * 2.1, R.camFwd.w * 0.9);
      let foamNoise = noise3Lab(fp) * 0.62 + noise3Lab(fp * 2.3 + vec3f(4.1, 7.3, 2.9)) * 0.38;
      let foamMask = clamp((foamVal * 0.42 + smoothstep(3.2, 5.5, spd) * 0.34) * smoothstep(0.42, 0.80, foamNoise), 0.0, 0.48);

      // Optional bioluminescence driven by shear speed & aeration!
      var bioGlow = vec3f(0.0);
      if (glowGain > 0.05) {
        let energy = clamp(spd * 0.25 + foamVal * 0.55 + (1.0 - NoV) * 0.45, 0.0, 1.2);
        let pulse = 0.72 + 0.28 * sin(wp.y * 5.2 - R.camFwd.w * 4.0);
        bioGlow = mix(vec3f(0.02, 0.42, 0.95), vec3f(0.22, 0.92, 1.0), energy * 0.55) * energy * pulse * glowGain;
      }

      var wCol = mix(waterBody, reflCol, clamp(F * 0.92, 0.0, 0.95)) + sunColor() * spec * (0.45 + 0.85 * F);
      wCol = mix(wCol, vec3f(0.95, 0.98, 1.0) * (0.35 + 0.80 * sunColor()), foamMask * 0.65);
      wCol += bioGlow;
      col = wCol;
    }
  }

  // Front glass wall composites OVER the water so streams visibly flow INSIDE the glass tubes!
  if (tr.tGlass0 < tr.tOpaque && (!waterVisible || tr.tGlass0 < waterDist)) {
    col = compositeGlass(col, ro, rd, tr.tGlass0, expId, wheelAng);
  }

  return vec4f(acesFilmic(col), 1.0);
}
`;

function buildPersp(fovYRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovYRad * 0.5);
  const out = new Float32Array(16);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = far / (near - far);
  out[11] = -1;
  out[14] = (far * near) / (near - far);
  return out;
}

function mulMat4(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[r + k * 4] * b[k + c * 4];
      out[c * 4 + r] = s;
    }
  }
  return out;
}

async function start(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#labCanvas')!;
  const statusEl = document.querySelector<HTMLElement>('#labStatus')!;
  const fpsEl = document.querySelector<HTMLElement>('#labFps')!;
  const expBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-exp]'));
  const matSel = document.querySelector<HTMLSelectElement>('#labMaterial')!;
  const lightSel = document.querySelector<HTMLSelectElement>('#labLight')!;
  const flowInput = document.querySelector<HTMLInputElement>('#labFlow')!;
  const gravInput = document.querySelector<HTMLInputElement>('#labGrav')!;
  const pauseBtn = document.querySelector<HTMLButtonElement>('#labPause')!;
  const resetBtn = document.querySelector<HTMLButtonElement>('#labReset')!;
  const burstBtn = document.querySelector<HTMLButtonElement>('#labBurst')!;

  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) {
    statusEl.textContent = 'WebGPU est requis pour exécuter le Labo d’expériences 3D.';
    return;
  }
  const device = await adapter.requestDevice();
  const ctx = canvas.getContext('webgpu')!;
  const format = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: 'opaque' });

  // Compile shader modules & assert zero WGSL errors
  const modCompute = device.createShaderModule({ label: 'waterLab.compute', code: COMPUTE_WGSL });
  const modDepth = device.createShaderModule({ label: 'waterLab.depthThick', code: DEPTH_THICK_WGSL });
  const modBlur = device.createShaderModule({ label: 'waterLab.blur', code: BLUR_WGSL });
  const modShade = device.createShaderModule({ label: 'waterLab.shade', code: SHADE_WGSL });
  for (const [label, mod] of [
    ['compute', modCompute],
    ['depthThick', modDepth],
    ['blur', modBlur],
    ['shade', modShade],
  ] as const) {
    const info = await mod.getCompilationInfo();
    for (const msg of info.messages) {
      if (msg.type === 'error') throw new Error(`WGSL ${label} ${msg.lineNum}:${msg.linePos} ${msg.message}`);
    }
  }

  // GPU Buffers (allocated once, zero per-frame allocations)
  const posBuf = device.createBuffer({
    size: LAB_PARTICLE_COUNT * 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const velBuf = device.createBuffer({
    size: LAB_PARTICLE_COUNT * 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const cellCountBuf = device.createBuffer({
    size: LAB_GRID_CELLS * 4,
    usage: GPUBufferUsage.STORAGE,
  });
  const cellListBuf = device.createBuffer({
    size: LAB_GRID_CELLS * LAB_CELL_CAP * 4,
    usage: GPUBufferUsage.STORAGE,
  });
  const wheelBuf = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const torqueAccBuf = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.STORAGE,
  });
  const simUniBuf0 = device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const simUniBuf1 = device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const renderUniBuf = device.createBuffer({ size: 192, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const blurHBuf = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const blurVBuf = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });

  // Explicit compute layout shared by all 5 compute kernels
  const compLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
    ],
  });
  const compPipeLayout = device.createPipelineLayout({ bindGroupLayouts: [compLayout] });
  const makeComp = (entryPoint: string) => device.createComputePipelineAsync({
    layout: compPipeLayout,
    compute: { module: modCompute, entryPoint },
  });
  const [pipeInit, pipeClear, pipeBuild, pipeStep, pipeWheel] = await Promise.all([
    makeComp('kInit'),
    makeComp('kClearGrid'),
    makeComp('kBuildGrid'),
    makeComp('kStepFluid'),
    makeComp('kStepWheel'),
  ]);

  const makeCompBg = (uni: GPUBuffer) => device.createBindGroup({
    layout: compLayout,
    entries: [
      { binding: 0, resource: { buffer: uni } },
      { binding: 1, resource: { buffer: posBuf } },
      { binding: 2, resource: { buffer: velBuf } },
      { binding: 3, resource: { buffer: cellCountBuf } },
      { binding: 4, resource: { buffer: cellListBuf } },
      { binding: 5, resource: { buffer: wheelBuf } },
      { binding: 6, resource: { buffer: torqueAccBuf } },
    ],
  });
  const bgComp0 = makeCompBg(simUniBuf0);
  const bgComp1 = makeCompBg(simUniBuf1);

  // Render Pipelines
  const pipeDepth = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module: modDepth, entryPoint: 'vsDepth' },
    fragment: { module: modDepth, entryPoint: 'fsDepth', targets: [{ format: 'rgba16float' }] },
    primitive: { topology: 'triangle-list' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
  });
  const pipeThick = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module: modDepth, entryPoint: 'vsThick' },
    fragment: {
      module: modDepth,
      entryPoint: 'fsThick',
      targets: [{
        format: 'r16float',
        blend: {
          color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
          alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
        },
      }],
    },
    primitive: { topology: 'triangle-list' },
  });
  const pipeBlur = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module: modBlur, entryPoint: 'vs' },
    fragment: { module: modBlur, entryPoint: 'fs', targets: [{ format: 'rgba16float' }] },
    primitive: { topology: 'triangle-strip' },
  });
  const pipeShade = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module: modShade, entryPoint: 'vs' },
    fragment: { module: modShade, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-strip' },
  });

  const bgDepth = device.createBindGroup({
    layout: pipeDepth.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: renderUniBuf } },
      { binding: 1, resource: { buffer: posBuf } },
      { binding: 2, resource: { buffer: velBuf } },
    ],
  });
  const bgThick = device.createBindGroup({
    layout: pipeThick.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: renderUniBuf } },
      { binding: 1, resource: { buffer: posBuf } },
      { binding: 2, resource: { buffer: velBuf } },
    ],
  });

  // Offscreen render targets & pre-allocated bind groups (rebuilt ONLY on resize)
  let rtW = 0;
  let rtH = 0;
  let texDepthA: GPUTexture | null = null;
  let texDepthB: GPUTexture | null = null;
  let texZ: GPUTexture | null = null;
  let texThick: GPUTexture | null = null;
  let viewDepthA!: GPUTextureView;
  let viewDepthB!: GPUTextureView;
  let viewZ!: GPUTextureView;
  let viewThick!: GPUTextureView;
  let bgBlurH!: GPUBindGroup;
  let bgBlurV!: GPUBindGroup;
  let bgShade!: GPUBindGroup;

  function ensureRenderTargets(w: number, h: number): void {
    if (w === rtW && h === rtH && texDepthA) return;
    rtW = w;
    rtH = h;
    texDepthA?.destroy();
    texDepthB?.destroy();
    texZ?.destroy();
    texThick?.destroy();
    texDepthA = device.createTexture({
      size: [w, h],
      format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    texDepthB = device.createTexture({
      size: [w, h],
      format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    texZ = device.createTexture({
      size: [w, h],
      format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    texThick = device.createTexture({
      size: [w, h],
      format: 'r16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    viewDepthA = texDepthA.createView();
    viewDepthB = texDepthB.createView();
    viewZ = texZ.createView();
    viewThick = texThick.createView();

    bgBlurH = device.createBindGroup({
      layout: pipeBlur.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: sampler },
        { binding: 1, resource: viewDepthA },
        { binding: 2, resource: { buffer: blurHBuf } },
      ],
    });
    bgBlurV = device.createBindGroup({
      layout: pipeBlur.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: sampler },
        { binding: 1, resource: viewDepthB },
        { binding: 2, resource: { buffer: blurVBuf } },
      ],
    });
    bgShade = device.createBindGroup({
      layout: pipeShade.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: renderUniBuf } },
        { binding: 1, resource: sampler },
        { binding: 2, resource: viewDepthA },
        { binding: 3, resource: viewThick },
        { binding: 4, resource: { buffer: wheelBuf } },
      ],
    });
    device.queue.writeBuffer(blurHBuf, 0, new Float32Array([1 / w, 0, 0.38, 0]));
    device.queue.writeBuffer(blurVBuf, 0, new Float32Array([0, 1 / h, 0.38, 0]));
  }

  // Interactive Scene State
  const qs = new URLSearchParams(location.search);
  let exp = getExperimentSpec(qs.get('exp'));
  let mat = getMaterialProfile(qs.get('mat') ?? exp.defaultMaterial);
  let lightMode: LabLightingId = (qs.get('light') as LabLightingId) || exp.defaultLighting;
  if (!['studio', 'sunset', 'night'].includes(lightMode)) lightMode = exp.defaultLighting;

  let camYaw = exp.defaultYaw;
  let camPitch = exp.defaultPitch;
  let camDist = exp.defaultDist;
  let camTarget: [number, number, number] = [...exp.defaultTarget];
  let flow = exp.defaultFlow;
  let gravScale = exp.defaultGravity;
  let paused = false;
  let resetPending = true;
  let burstFrames = 0;

  const syncUi = () => {
    for (const b of expBtns) {
      b.setAttribute('aria-pressed', String(b.dataset.exp === exp.id));
    }
    matSel.value = mat.id;
    lightSel.value = lightMode;
    flowInput.value = String(flow);
    gravInput.value = String(gravScale);
    pauseBtn.textContent = paused ? 'Reprendre' : 'Pause';
    pauseBtn.setAttribute('aria-pressed', String(paused));
    statusEl.textContent = `${exp.label} — ${exp.description}`;
  };

  const selectExperiment = (id: LabExperimentId) => {
    exp = getExperimentSpec(id);
    mat = getMaterialProfile(exp.defaultMaterial);
    lightMode = exp.defaultLighting;
    camYaw = exp.defaultYaw;
    camPitch = exp.defaultPitch;
    camDist = exp.defaultDist;
    camTarget = [...exp.defaultTarget];
    flow = exp.defaultFlow;
    gravScale = exp.defaultGravity;
    resetPending = true;
    const url = new URL(location.href);
    url.searchParams.set('exp', exp.id);
    history.replaceState({}, '', url.pathname + url.search);
    syncUi();
  };

  syncUi();

  for (const b of expBtns) {
    b.addEventListener('click', () => {
      const id = b.dataset.exp as LabExperimentId | undefined;
      if (id && LAB_EXPERIMENTS.some((e) => e.id === id)) selectExperiment(id);
    });
  }
  matSel.addEventListener('change', () => {
    const found = LAB_MATERIALS.find((m) => m.id === matSel.value);
    if (found) mat = found;
  });
  lightSel.addEventListener('change', () => {
    if (lightSel.value === 'studio' || lightSel.value === 'sunset' || lightSel.value === 'night') {
      lightMode = lightSel.value;
    }
  });
  flowInput.addEventListener('input', () => { flow = Number(flowInput.value); });
  gravInput.addEventListener('input', () => { gravScale = Number(gravInput.value); });
  pauseBtn.addEventListener('click', () => { paused = !paused; syncUi(); });
  resetBtn.addEventListener('click', () => { resetPending = true; });
  burstBtn.addEventListener('click', () => { burstFrames = 20; });

  // Camera & 3D pointer interaction
  const fovDeg = 42;
  const tanHalfFov = Math.tan((fovDeg * Math.PI) / 360);

  const camBasis = () => {
    const cp = Math.cos(camPitch), sp = Math.sin(camPitch);
    const cy = Math.cos(camYaw), sy = Math.sin(camYaw);
    const eye: [number, number, number] = [
      camTarget[0] + camDist * cp * sy,
      camTarget[1] - camDist * sp,
      camTarget[2] + camDist * cp * cy,
    ];
    const fwd: [number, number, number] = [-cp * sy, sp, -cp * cy];
    const right: [number, number, number] = [cy, 0, -sy];
    const up: [number, number, number] = [
      right[1] * fwd[2] - right[2] * fwd[1],
      right[2] * fwd[0] - right[0] * fwd[2],
      right[0] * fwd[1] - right[1] * fwd[0],
    ];
    return { eye, fwd, right, up };
  };

  let dragMode: 'none' | 'orbit' | 'wand' = 'none';
  let lastX = 0;
  let lastY = 0;
  let mouseOn = 0;
  let mouseMode = 0;
  const mouseWorld: [number, number, number] = [0, 1.5, 0];
  const mouseVel: [number, number, number] = [0, 0, 0];

  const updateWandRay = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(rect.width, 1);
    const h = Math.max(rect.height, 1);
    const ndcX = ((clientX - rect.left) / w) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / h) * 2;
    const aspect = w / h;
    const { eye, fwd, right, up } = camBasis();
    let rdx = fwd[0] + right[0] * ndcX * tanHalfFov * aspect + up[0] * ndcY * tanHalfFov;
    let rdy = fwd[1] + right[1] * ndcX * tanHalfFov * aspect + up[1] * ndcY * tanHalfFov;
    let rdz = fwd[2] + right[2] * ndcX * tanHalfFov * aspect + up[2] * ndcY * tanHalfFov;
    const rl = Math.hypot(rdx, rdy, rdz) || 1;
    rdx /= rl; rdy /= rl; rdz /= rl;
    // Intersect camera plane passing through camTarget
    const denom = rdx * fwd[0] + rdy * fwd[1] + rdz * fwd[2];
    const t = Math.abs(denom) > 1e-4
      ? ((camTarget[0] - eye[0]) * fwd[0] + (camTarget[1] - eye[1]) * fwd[1] + (camTarget[2] - eye[2]) * fwd[2]) / denom
      : camDist;
    const nx = eye[0] + rdx * t;
    const ny = eye[1] + rdy * t;
    const nz = eye[2] + rdz * t;
    mouseVel[0] = Math.max(-4, Math.min(4, (nx - mouseWorld[0]) * 18));
    mouseVel[1] = Math.max(-4, Math.min(4, (ny - mouseWorld[1]) * 18));
    mouseVel[2] = Math.max(-4, Math.min(4, (nz - mouseWorld[2]) * 18));
    mouseWorld[0] = nx;
    mouseWorld[1] = ny;
    mouseWorld[2] = nz;
  };

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    lastX = e.clientX;
    lastY = e.clientY;
    if (e.button === 2 || e.shiftKey) {
      dragMode = 'orbit';
    } else {
      dragMode = 'wand';
      mouseOn = 1;
      mouseMode = e.altKey ? 1 : 0;
      updateWandRay(e.clientX, e.clientY);
      mouseVel[0] = 0; mouseVel[1] = 0; mouseVel[2] = 0;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (dragMode === 'orbit') {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      camYaw -= dx * 0.007;
      camPitch = Math.max(-1.25, Math.min(0.45, camPitch - dy * 0.006));
      lastX = e.clientX;
      lastY = e.clientY;
    } else if (dragMode === 'wand') {
      updateWandRay(e.clientX, e.clientY);
    }
  });
  const endDrag = () => {
    dragMode = 'none';
    mouseOn = 0;
    mouseVel[0] = 0; mouseVel[1] = 0; mouseVel[2] = 0;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    camDist = Math.max(2.6, Math.min(9.5, camDist * (1 + e.deltaY * 0.001)));
  }, { passive: false });

  // Pre-allocated typed views for uniform writes (zero GC churn)
  const simBufArr = new ArrayBuffer(128);
  const simF32 = new Float32Array(simBufArr);
  const simU32 = new Uint32Array(simBufArr);
  const renF32 = new Float32Array(48);

  const pWg = Math.ceil(LAB_PARTICLE_COUNT / 64);
  const gWg = Math.ceil(LAB_GRID_CELLS / 64);

  let simTime = 0;
  let lastNow = performance.now();
  let fpsFrames = 0;
  let fpsTimer = lastNow;

  const frame = (now: number) => {
    const dtReal = Math.min(0.033, Math.max(0.004, (now - lastNow) / 1000));
    lastNow = now;
    fpsFrames++;
    if (now - fpsTimer >= 500) {
      const fps = Math.round((fpsFrames * 1000) / (now - fpsTimer));
      fpsEl.textContent = `${fps} FPS · ${LAB_PARTICLE_COUNT} part.`;
      fpsFrames = 0;
      fpsTimer = now;
    }

    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ensureRenderTargets(w, h);

    const enc = device.createCommandEncoder();
    const substeps = paused ? 0 : 2;
    const subDt = Math.min(0.0095, dtReal * 0.5);
    const effFlow = burstFrames > 0 ? Math.min(2.6, flow + 1.4) : flow;
    if (burstFrames > 0) burstFrames--;

    const writeSimUni = (buf: GPUBuffer, doReset: boolean, tNow: number) => {
      simF32[0] = subDt;
      simF32[1] = tNow;
      simF32[2] = effFlow;
      simF32[3] = gravScale;
      simU32[4] = exp.index;
      simU32[5] = doReset ? 1 : 0;
      simU32[6] = mouseOn;
      simU32[7] = mouseMode;
      simF32[8] = mouseWorld[0];
      simF32[9] = mouseWorld[1];
      simF32[10] = mouseWorld[2];
      simF32[11] = 0.62;
      simF32[12] = mouseVel[0];
      simF32[13] = mouseVel[1];
      simF32[14] = mouseVel[2];
      simF32[15] = LAB_PARTICLE_COUNT;
      simF32[16] = LAB_BOUNDS_MIN[0];
      simF32[17] = LAB_BOUNDS_MIN[1];
      simF32[18] = LAB_BOUNDS_MIN[2];
      simF32[19] = 0;
      simF32[20] = LAB_BOUNDS_MAX[0];
      simF32[21] = LAB_BOUNDS_MAX[1];
      simF32[22] = LAB_BOUNDS_MAX[2];
      simF32[23] = 0;
      device.queue.writeBuffer(buf, 0, simBufArr);
    };

    const didReset = resetPending;
    if (resetPending) {
      writeSimUni(simUniBuf0, true, simTime);
      const cp = enc.beginComputePass();
      cp.setPipeline(pipeInit);
      cp.setBindGroup(0, bgComp0);
      cp.dispatchWorkgroups(pWg);
      cp.end();
      resetPending = false;
    }

    for (let s = 0; !didReset && s < substeps; s++) {
      simTime += subDt;
      const uBuf = s === 0 ? simUniBuf0 : simUniBuf1;
      const bg = s === 0 ? bgComp0 : bgComp1;
      writeSimUni(uBuf, false, simTime);
      const cp = enc.beginComputePass();
      cp.setBindGroup(0, bg);
      cp.setPipeline(pipeClear);
      cp.dispatchWorkgroups(gWg);
      cp.setPipeline(pipeBuild);
      cp.dispatchWorkgroups(pWg);
      cp.setPipeline(pipeStep);
      cp.dispatchWorkgroups(pWg);
      cp.setPipeline(pipeWheel);
      cp.dispatchWorkgroups(1);
      cp.end();
    }

    // Build camera matrices & render uniforms
    const aspect = w / h;
    const { eye, fwd, right, up } = camBasis();
    const V = new Float32Array(16);
    V[0] = right[0]; V[1] = up[0]; V[2] = -fwd[0]; V[3] = 0;
    V[4] = right[1]; V[5] = up[1]; V[6] = -fwd[1]; V[7] = 0;
    V[8] = right[2]; V[9] = up[2]; V[10] = -fwd[2]; V[11] = 0;
    V[12] = -(right[0] * eye[0] + right[1] * eye[1] + right[2] * eye[2]);
    V[13] = -(up[0] * eye[0] + up[1] * eye[1] + up[2] * eye[2]);
    V[14] = fwd[0] * eye[0] + fwd[1] * eye[1] + fwd[2] * eye[2];
    V[15] = 1;
    const Pmat = buildPersp((fovDeg * Math.PI) / 180, aspect, 0.1, 40.0);
    const VP = mulMat4(Pmat, V);
    renF32.set(VP, 0);
    renF32[16] = eye[0]; renF32[17] = eye[1]; renF32[18] = eye[2]; renF32[19] = 0.068;
    renF32[20] = right[0]; renF32[21] = right[1]; renF32[22] = right[2]; renF32[23] = aspect;
    renF32[24] = up[0]; renF32[25] = up[1]; renF32[26] = up[2]; renF32[27] = tanHalfFov;
    renF32[28] = fwd[0]; renF32[29] = fwd[1]; renF32[30] = fwd[2]; renF32[31] = simTime;
    renF32[32] = w; renF32[33] = h; renF32[34] = exp.index; renF32[35] = mat.index;
    renF32[36] = mat.sigmaRgb[0]; renF32[37] = mat.sigmaRgb[1]; renF32[38] = mat.sigmaRgb[2]; renF32[39] = mat.ior;
    renF32[40] = mat.scatterRgb[0]; renF32[41] = mat.scatterRgb[1]; renF32[42] = mat.scatterRgb[2]; renF32[43] = mat.f0;
    renF32[44] = mat.metallic;
    renF32[45] = mat.glowGain;
    renF32[46] = lightMode === 'night' ? 2 : lightMode === 'sunset' ? 1 : 0;
    renF32[47] = effFlow;
    device.queue.writeBuffer(renderUniBuf, 0, renF32);

    // Pass 1: SSFR Particle Depth
    const pDepth = enc.beginRenderPass({
      colorAttachments: [{ view: viewDepthA, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
      depthStencilAttachment: { view: viewZ, depthClearValue: 1.0, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    pDepth.setPipeline(pipeDepth);
    pDepth.setBindGroup(0, bgDepth);
    pDepth.draw(6, LAB_PARTICLE_COUNT);
    pDepth.end();

    // Pass 2: SSFR Additive Volumetric Thickness
    const pThick = enc.beginRenderPass({
      colorAttachments: [{ view: viewThick, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
    });
    pThick.setPipeline(pipeThick);
    pThick.setBindGroup(0, bgThick);
    pThick.draw(6, LAB_PARTICLE_COUNT);
    pThick.end();

    // Pass 3 & 4: 4× Narrow-Range Bilateral Depth Smoothing (H + V) for silky continuous glass liquid
    for (let it = 0; it < 4; it++) {
      const pBlurH = enc.beginRenderPass({
        colorAttachments: [{ view: viewDepthB, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
      });
      pBlurH.setPipeline(pipeBlur);
      pBlurH.setBindGroup(0, bgBlurH);
      pBlurH.draw(4);
      pBlurH.end();

      const pBlurV = enc.beginRenderPass({
        colorAttachments: [{ view: viewDepthA, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
      });
      pBlurV.setPipeline(pipeBlur);
      pBlurV.setBindGroup(0, bgBlurV);
      pBlurV.draw(4);
      pBlurV.end();
    }

    // Pass 5: Physical Optical Shading + Layered Borosilicate Glass + Caustics
    const pShade = enc.beginRenderPass({
      colorAttachments: [{
        view: ctx.getCurrentTexture().createView(),
        clearValue: { r: 0.02, g: 0.03, b: 0.05, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    pShade.setPipeline(pipeShade);
    pShade.setBindGroup(0, bgShade);
    pShade.draw(4);
    pShade.end();

    device.queue.submit([enc.finish()]);
    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

start().catch((err) => {
  const el = document.querySelector<HTMLElement>('#labStatus');
  if (el) el.textContent = `Erreur WebGPU : ${err instanceof Error ? err.message : String(err)}`;
  console.error(err);
});
