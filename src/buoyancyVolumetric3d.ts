/**
 * Multi-point volumetric Archimedes buoyancy, center-of-buoyancy righting
 * torque, and quadratic hydrodynamic drag solver for arbitrary 3D floating
 * bodies (ball, surfboard, duck, custom voxelized GLB proxies).
 *
 * Replaces single-point spherical submersion estimates with distributed volume
 * elements `(localPos, elemVolume)` evaluated against a dynamic free-surface
 * heightfield `waterHeightAt(x, z)` and fluid velocity `waterVelocityAt(x, z)`.
 */

import { DEFAULT_BALL_DISPLACEMENT_RATIO_3D } from './buoyancy';


export type Vec3 = readonly [number, number, number];
export type Quat = readonly [number, number, number, number]; // [x, y, z, w]

export interface BuoyancyVoxel3D {
  /** Position in body-local coordinates (centered at center of mass). */
  localPos: Vec3;
  /** Equivalent radius of the spherical sub-element for smooth waterline integration. */
  radius: number;
  /** Volume represented by this element (sum of all elements = body volume). */
  volume: number;
}

export interface RigidBodyProfile3D {
  kind: 'ball' | 'surfboard' | 'duck';
  /** Total geometric volume of the body. */
  volume: number;
  /** Relative density rho_body / rho_water (< 1 floats, > 1 sinks). */
  densityRatio: number;
  /** Principal moments of inertia divided by fluid density (local frame). */
  inertiaDiag: Vec3;
  /** Linear & quadratic drag coefficients. */
  /** Heave damping as a fraction of critical damping at the current waterline. */
  waterlineDamping: number;
  linearDrag: number;
  quadraticDrag: number;
  angularDrag: number;
  voxels: readonly BuoyancyVoxel3D[];
}

export interface RigidBodyState3D {
  position: [number, number, number];
  velocity: [number, number, number];
  quaternion: [number, number, number, number];
  angularVelocity: [number, number, number];
}

export interface FluidFieldSample3D {
  heightAt(x: number, z: number): number;
  velocityAt?(x: number, z: number): Vec3;
}

export interface BuoyancyWrench3D {
  force: [number, number, number];
  torque: [number, number, number];
  submergedVolume: number;
  submergedFraction: number;
  centerOfBuoyancyWorld: [number, number, number];
}

function add3(a: Vec3, b: Vec3): [number, number, number] {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub3(a: Vec3, b: Vec3): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross3(a: Vec3, b: Vec3): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function normalizeQuat(q: Quat): [number, number, number, number] {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!(len > 1e-10)) return [0, 0, 0, 1];
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

export function rotateByQuat(q: Quat, v: Vec3): [number, number, number] {
  const [qx, qy, qz, qw] = normalizeQuat(q);
  const tx = 2 * (qy * v[2] - qz * v[1]);
  const ty = 2 * (qz * v[0] - qx * v[2]);
  const tz = 2 * (qx * v[1] - qy * v[0]);
  return [
    v[0] + qw * tx + (qy * tz - qz * ty),
    v[1] + qw * ty + (qz * tx - qx * tz),
    v[2] + qw * tz + (qx * ty - qy * tx),
  ];
}

export function rotateByQuatInverse(q: Quat, v: Vec3): [number, number, number] {
  const [qx, qy, qz, qw] = normalizeQuat(q);
  return rotateByQuat([-qx, -qy, -qz, qw], v);
}

/**
 * Exact submerged volume fraction of a sphere of radius `r` centered at `cy`
 * below a free-surface plane `waterY` (spherical cap formula: V(h) = π h² (3r - h) / 3).
 */
export function sphericalCapSubmergedFraction(cy: number, r: number, waterY: number): number {
  if (!(r > 1e-8)) return cy < waterY ? 1 : 0;
  const h = waterY - (cy - r); // depth of bottom of sphere below waterline
  if (h <= 0) return 0;
  if (h >= 2 * r) return 1;
  const u = h / r; // in (0, 2)
  return (u * u * (3 - u)) / 4;
}

/**
 * Exact center-of-buoyancy vertical offset relative to sphere center `cy`
 * for a partially submerged sphere of radius `r` (centroid of spherical cap).
 */
export function sphericalCapCentroidOffsetY(cy: number, r: number, waterY: number): number {
  const h = waterY - (cy - r);
  if (h <= 0) return -r;
  if (h >= 2 * r) return 0;
  // Centroid of spherical cap of height h measured from sphere center (pointing downward):
  // y_c = -r + h * (8r - 3h) / (4 * (3r - h))
  const denom = Math.max(4 * (3 * r - h), 1e-8);
  return -r + (h * (8 * r - 3 * h)) / denom;
}

/** Builds a calibrated multi-point buoyancy profile for a ball, surfboard, or duck. */
export function createBodyBuoyancyProfile(
  kind: 'ball' | 'surfboard' | 'duck',
  scale = 30,
  densityRatio?: number,
): RigidBodyProfile3D {
  const s = Math.max(4, Number.isFinite(scale) ? scale : 30);
  if (kind === 'ball') {
    const vol = (4 / 3) * Math.PI * s * s * s;
    const rho = densityRatio ?? DEFAULT_BALL_DISPLACEMENT_RATIO_3D;
    const mass = vol * rho;
    const I = 0.4 * mass * s * s;
    return {
      kind,
      volume: vol,
      densityRatio: rho,
      inertiaDiag: [I, I, I],
      waterlineDamping: 0.30,
      linearDrag: 1.8,
      quadraticDrag: 0.47,
      angularDrag: 2.4,
      voxels: [{ localPos: [0, 0, 0], radius: s, volume: vol }],
    };
  }

  if (kind === 'surfboard') {
    // Long, flat board (length 3.2s along Z, width 1.1s along X, thickness 0.24s along Y)
    const length = 3.2 * s;
    const width = 1.1 * s;
    const thickness = 0.24 * s;
    const vol = length * width * thickness * 0.82; // tapered nose/tail planform
    const rho = densityRatio ?? 0.32;
    const mass = vol * rho;
    // Box-equivalent principal moments of inertia
    const Ix = (mass * (thickness * thickness + length * length)) / 12;
    const Iy = (mass * (width * width + length * length)) / 12;
    const Iz = (mass * (width * width + thickness * thickness)) / 12;
    const nx = 3;
    const nz = 7;
    const raw: { localPos: Vec3; radius: number; weight: number }[] = [];
    let weightSum = 0;
    for (let iz = 0; iz < nz; iz++) {
      const tz = (iz / (nz - 1)) * 2 - 1; // -1..1
      const taper = Math.max(0.28, 1 - 0.55 * tz * tz);
      for (let ix = 0; ix < nx; ix++) {
        const tx = (ix / (nx - 1)) * 2 - 1;
        const x = tx * (width * 0.42) * taper;
        const z = tz * (length * 0.45);
        // Subtle rocker curvature: nose and tail curve slightly upward (+Y)
        const y = 0.08 * s * tz * tz;
        raw.push({ localPos: [x, y, z], radius: thickness * 0.55, weight: taper });
        weightSum += taper;
      }
    }
    const voxels: BuoyancyVoxel3D[] = raw.map((e) => ({
      localPos: e.localPos,
      radius: e.radius,
      volume: (vol * e.weight) / weightSum,
    }));
    return {
      kind,
      volume: vol,
      densityRatio: rho,
      inertiaDiag: [Ix, Iy, Iz],
      waterlineDamping: 0.27,
      linearDrag: 2.2,
      quadraticDrag: 0.72,
      angularDrag: 3.6,
      voxels,
    };
  }

  // Rubber duck: center of mass sits low in the weighted keel (y = 0), while
  // the buoyant hull, wide flanks, chest, tail, and head sit above/around y = 0,
  // giving genuine metacentric & low-CoM self-righting hydrostatic stability.
  const vol = (4 / 3) * Math.PI * s * s * s * 0.56;
  const rho = densityRatio ?? 0.55;
  const mass = vol * rho;
  const I = 0.45 * mass * s * s;
  const parts: { localPos: Vec3; radius: number; weight: number }[] = [
    // Wide buoyant hull slightly above weighted keel CoM (self-righting!)
    { localPos: [0, 0.14 * s, 0.0], radius: 0.55 * s, weight: 0.34 },
    { localPos: [0, 0.18 * s, 0.42 * s], radius: 0.42 * s, weight: 0.20 },
    { localPos: [0, 0.18 * s, -0.45 * s], radius: 0.38 * s, weight: 0.16 },
    // Wide buoyant side flanks produce strong metacentric roll restoring torque
    { localPos: [0.46 * s, 0.20 * s, 0.0], radius: 0.34 * s, weight: 0.11 },
    { localPos: [-0.46 * s, 0.20 * s, 0.0], radius: 0.34 * s, weight: 0.11 },
    // Elevated head
    { localPos: [0, 0.68 * s, 0.46 * s], radius: 0.34 * s, weight: 0.08 },
  ];
  const voxels: BuoyancyVoxel3D[] = parts.map((p) => ({
    localPos: p.localPos,
    radius: p.radius,
    volume: vol * p.weight,
  }));
  return {
    kind: 'duck',
    volume: vol,
    densityRatio: rho,
    inertiaDiag: [I, I * 0.9, I * 0.85],
    waterlineDamping: 0,
    linearDrag: 2.0,
    quadraticDrag: 0.55,
    angularDrag: 3.2,
    voxels,
  };
}

/**
 * Evaluates net Archimedes buoyancy + gravity + hydrodynamic drag force and
 * torque on a rigid body in a dynamic heightfield (`gravity > 0`, +Y is up).
 */
export function computeVolumetricBuoyancyWrench(
  profile: RigidBodyProfile3D,
  state: RigidBodyState3D,
  fluid: FluidFieldSample3D,
  gravity: number,
  fluidDensity = 1.0,
  dt = 0,
): BuoyancyWrench3D {
  const g = Math.max(0, Number.isFinite(gravity) ? gravity : 0);
  const rhoW = Math.max(1e-6, Number.isFinite(fluidDensity) ? fluidDensity : 1);
  const mass = profile.volume * profile.densityRatio * rhoW;

  let fx = 0;
  let fy = -mass * g;
  let fz = 0;
  let tx = 0;
  let ty = 0;
  let tz = 0;

  let submergedVolume = 0;
  let cobX = 0;
  let cobY = 0;
  let cobZ = 0;

  for (const vox of profile.voxels) {
    const rWorld = rotateByQuat(state.quaternion, vox.localPos);
    const wx = state.position[0] + rWorld[0];
    const wy = state.position[1] + rWorld[1];
    const wz = state.position[2] + rWorld[2];

    const waterY = fluid.heightAt(wx, wz);
    const frac = sphericalCapSubmergedFraction(wy, vox.radius, waterY);
    if (frac <= 0) continue;

    const vSub = vox.volume * frac;
    submergedVolume += vSub;

    // Application point includes exact spherical-cap vertical centroid shift
    const capOffY = sphericalCapCentroidOffsetY(wy, vox.radius, waterY);
    const appWorld: [number, number, number] = [wx, wy + capOffY, wz];
    const lever = sub3(appWorld, state.position);

    cobX += appWorld[0] * vSub;
    cobY += appWorld[1] * vSub;
    cobZ += appWorld[2] * vSub;

    // Archimedes upward buoyant force: F_b = +rho_water * V_sub * g
    const buoyY = rhoW * vSub * g;

    // Local point velocity: v_point = v_cm + omega × lever
    const omegaCrossR = cross3(state.angularVelocity, lever);
    const pointVel = add3(state.velocity, omegaCrossR);
    const fluidVel = fluid.velocityAt ? fluid.velocityAt(wx, wz) : ([0, 0, 0] as const);
    const relVel = sub3(pointVel, fluidVel);
    const relSpeed = Math.hypot(relVel[0], relVel[1], relVel[2]);

    // Hydrodynamic drag scaled by submerged volume fraction (linear + quadratic)
    const dragFactor =
      (profile.linearDrag + profile.quadraticDrag * relSpeed * 0.015) *
      (vSub / Math.max(profile.volume, 1e-6)) *
      mass;
    const dragX = -relVel[0] * dragFactor;
    // d(Vsub/V)/d(depth) gives the waterplane stiffness per unit weight.
    // Apply the damping at the same lever as buoyancy to damp pitch and roll too.
    const u = Math.min(2, Math.max(0, (waterY - wy + vox.radius) / vox.radius));
    const stiffness = g * 0.75 * u * (2 - u) / (profile.densityRatio * vox.radius);
    const criticalRate = 2 * profile.waterlineDamping * Math.sqrt(stiffness);
    const momentArm = rotateByQuatInverse(state.quaternion, [-lever[2], 0, lever[0]]);
    const inverseEffectiveMass = 1 + momentArm.reduce((sum, arm, axis) =>
      sum + arm * arm * profile.volume * profile.densityRatio / profile.inertiaDiag[axis], 0);
    const waterlineRate = Math.min(criticalRate, 1 / Math.max(dt * inverseEffectiveMass, 1e-6));
    const dragY = -relVel[1] * dragFactor - pointVel[1] * mass * vox.volume / profile.volume * waterlineRate;
    const dragZ = -relVel[2] * dragFactor;

    const elemF: [number, number, number] = [dragX, buoyY + dragY, dragZ];
    fx += elemF[0];
    fy += elemF[1];
    fz += elemF[2];

    const elemT = cross3(lever, elemF);
    tx += elemT[0];
    ty += elemT[1];
    tz += elemT[2];
  }

  const submergedFraction = Math.min(1, submergedVolume / Math.max(profile.volume, 1e-8));

  // Rotational water damping proportional to submersion
  const angDamp = profile.angularDrag * submergedFraction * rhoW;
  const omegaLocal = rotateByQuatInverse(state.quaternion, state.angularVelocity);
  const dampTorqueLocal: Vec3 = [
    -omegaLocal[0] * profile.inertiaDiag[0] * angDamp,
    -omegaLocal[1] * profile.inertiaDiag[1] * angDamp,
    -omegaLocal[2] * profile.inertiaDiag[2] * angDamp,
  ];
  const dampTorqueWorld = rotateByQuat(state.quaternion, dampTorqueLocal);
  tx += dampTorqueWorld[0];
  ty += dampTorqueWorld[1];
  tz += dampTorqueWorld[2];

  const centerOfBuoyancyWorld: [number, number, number] =
    submergedVolume > 1e-8
      ? [cobX / submergedVolume, cobY / submergedVolume, cobZ / submergedVolume]
      : [...state.position];

  return {
    force: [fx, fy, fz],
    torque: [tx, ty, tz],
    submergedVolume,
    submergedFraction,
    centerOfBuoyancyWorld,
  };
}

/** Symplectic Euler integration step for rigid body buoyancy dynamics. */
export function stepVolumetricBuoyancy(
  profile: RigidBodyProfile3D,
  state: RigidBodyState3D,
  fluid: FluidFieldSample3D,
  gravity: number,
  dt: number,
  fluidDensity = 1.0,
): BuoyancyWrench3D {
  const wrench = computeVolumetricBuoyancyWrench(profile, state, fluid, gravity, fluidDensity, dt);
  if (!(dt > 0) || !Number.isFinite(dt)) return wrench;

  const mass = Math.max(1e-6, profile.volume * profile.densityRatio * fluidDensity);
  state.velocity[0] += (wrench.force[0] / mass) * dt;
  state.velocity[1] += (wrench.force[1] / mass) * dt;
  state.velocity[2] += (wrench.force[2] / mass) * dt;

  state.position[0] += state.velocity[0] * dt;
  state.position[1] += state.velocity[1] * dt;
  state.position[2] += state.velocity[2] * dt;

  // Transform torque to body-local principal axes, divide by inertia, transform back
  const torqueLocal = rotateByQuatInverse(state.quaternion, wrench.torque);
  const alphaLocal: Vec3 = [
    torqueLocal[0] / Math.max(profile.inertiaDiag[0] * fluidDensity, 1e-6),
    torqueLocal[1] / Math.max(profile.inertiaDiag[1] * fluidDensity, 1e-6),
    torqueLocal[2] / Math.max(profile.inertiaDiag[2] * fluidDensity, 1e-6),
  ];
  const alphaWorld = rotateByQuat(state.quaternion, alphaLocal);
  state.angularVelocity[0] += alphaWorld[0] * dt;
  state.angularVelocity[1] += alphaWorld[1] * dt;
  state.angularVelocity[2] += alphaWorld[2] * dt;

  // Exponential map quaternion integration: dq = [axis*sin(theta/2), cos(theta/2)]
  const wx = state.angularVelocity[0];
  const wy = state.angularVelocity[1];
  const wz = state.angularVelocity[2];
  const speed = Math.hypot(wx, wy, wz);
  if (speed > 1e-8) {
    const halfAngle = Math.min(speed * dt, 0.5) * 0.5;
    const s = Math.sin(halfAngle) / speed;
    const c = Math.cos(halfAngle);
    const [qx, qy, qz, qw] = normalizeQuat(state.quaternion);
    const dx = wx * s;
    const dy = wy * s;
    const dz = wz * s;
    const next = normalizeQuat([
      c * qx + qw * dx + (dy * qz - dz * qy),
      c * qy + qw * dy + (dz * qx - dx * qz),
      c * qz + qw * dz + (dx * qy - dy * qx),
      c * qw - (dx * qx + dy * qy + dz * qz),
    ]);
    state.quaternion[0] = next[0];
    state.quaternion[1] = next[1];
    state.quaternion[2] = next[2];
    state.quaternion[3] = next[3];
  }

  return wrench;
}
