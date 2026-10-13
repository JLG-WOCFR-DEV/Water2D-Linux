import type { Sim3D } from '../../sim3d';
import { kBodyInt } from '../../shaders/3d/kernels';
import { MAX_BODIES_3 } from '../../shaders/3d/head';
import { FLEX_MU } from '../../flex';

type Vec3 = readonly [number, number, number];
export interface SphereContactBody {
  position: Vec3;
  velocity: Vec3;
  angularVelocity: Vec3;
  radius: number;
  densityRatio: number;
  held: boolean;
}

/** CPU reference for the preview's sphere-sphere contact law. The common
 * 4πρwater/3 factor cancels from inverse-mass weights and velocity updates. */
export function resolveMassAwareSphereContact3d(a: SphereContactBody, b: SphereContactBody,
  restitution = 0.04, friction = FLEX_MU) {
  if (![...a.position, ...a.velocity, ...a.angularVelocity, a.radius, a.densityRatio,
    ...b.position, ...b.velocity, ...b.angularVelocity, b.radius, b.densityRatio, restitution, friction].every(Number.isFinite)
    || a.radius < 8 || b.radius < 8 || a.densityRatio < 0.08 || b.densityRatio < 0.08
    || restitution < 0 || restitution > 1 || friction < 0) throw new RangeError('Invalid sphere contact');
  const positionA = [...a.position], positionB = [...b.position];
  const velocityA = [...a.velocity], velocityB = [...b.velocity];
  const angularA = [...a.angularVelocity], angularB = [...b.angularVelocity];
  const cross = (u: readonly number[], v: readonly number[]): [number, number, number] =>
    [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const delta = positionB.map((value, axis) => value - positionA[axis]);
  const distance = Math.hypot(...delta), minimum = a.radius + b.radius + 2;
  const result = (contact: boolean, normalImpulse = 0, frictionImpulse = 0) => ({
    contact, a: { ...a, position: positionA as [number, number, number], velocity: velocityA as [number, number, number],
      angularVelocity: angularA as [number, number, number] },
    b: { ...b, position: positionB as [number, number, number], velocity: velocityB as [number, number, number],
      angularVelocity: angularB as [number, number, number] },
    normalImpulse, frictionImpulse,
  });
  if (distance >= minimum) return result(false);
  const n = distance > 1e-6 ? delta.map(value => value / distance) : [1, 0, 0];
  const inverseA = a.held ? 0 : 1 / (a.densityRatio * a.radius ** 3);
  const inverseB = b.held ? 0 : 1 / (b.densityRatio * b.radius ** 3);
  const inverseSum = inverseA + inverseB;
  if (!inverseSum) return result(true);
  for (let axis = 0; axis < 3; axis++) {
    positionA[axis] -= n[axis] * (minimum - distance) * inverseA / inverseSum;
    positionB[axis] += n[axis] * (minimum - distance) * inverseB / inverseSum;
  }
  const relative = velocityB.map((value, axis) => value - velocityA[axis]);
  const normalSpeed = relative.reduce((sum, value, axis) => sum + value * n[axis], 0);
  if (normalSpeed >= 0) return result(true);
  const normalImpulse = -(1 + restitution) * normalSpeed / inverseSum;
  for (let axis = 0; axis < 3; axis++) {
    velocityA[axis] -= n[axis] * normalImpulse * inverseA;
    velocityB[axis] += n[axis] * normalImpulse * inverseB;
  }
  // The 2-unit contact padding is split across the two lever arms. Sphere
  // inertia uses the physical radius, so friction can transfer slip to spin.
  const armA = a.radius + 1, armB = b.radius + 1;
  const contactA = cross(angularA, n.map(value => value * armA))
    .map((value, axis) => velocityA[axis] + value);
  const contactB = cross(angularB, n.map(value => -value * armB))
    .map((value, axis) => velocityB[axis] + value);
  const relativeContact = contactB.map((value, axis) => value - contactA[axis]);
  const contactNormal = relativeContact.reduce((sum, value, axis) => sum + value * n[axis], 0);
  const tangent = relativeContact.map((value, axis) => value - n[axis] * contactNormal);
  const tangentialSpeed = Math.hypot(...tangent);
  const inverseInertiaA = inverseA / (0.4 * a.radius ** 2);
  const inverseInertiaB = inverseB / (0.4 * b.radius ** 2);
  const tangentInverse = inverseSum + armA ** 2 * inverseInertiaA + armB ** 2 * inverseInertiaB;
  const frictionImpulse = tangentialSpeed > 1e-6
    ? Math.min(friction * normalImpulse, tangentialSpeed / tangentInverse) : 0;
  if (frictionImpulse) {
    const impulse = tangent.map(value => -value * frictionImpulse / tangentialSpeed);
    const torqueA = cross(n.map(value => value * armA), impulse);
    const torqueB = cross(n.map(value => -value * armB), impulse);
    for (let axis = 0; axis < 3; axis++) {
      velocityA[axis] -= impulse[axis] * inverseA;
      velocityB[axis] += impulse[axis] * inverseB;
      angularA[axis] -= torqueA[axis] * inverseInertiaA;
      angularB[axis] += torqueB[axis] * inverseInertiaB;
    }
  }
  return result(true, normalImpulse, frictionImpulse);
}

const LEGACY_COLLISION_MARKER = '  // Solides entre eux (Macklin 2014, n ≤ 8).\n';
const MASS_AWARE_COLLISION_WGSL = /* wgsl */`
  // Next preview: sphere-reference mass is proportional to ratio * radius^3.
  // A grabbed body has zero inverse mass. Wall/grab impulses are external.
  for (var b = 0u; b < ${MAX_BODIES_3}u; b++) {
    if (b >= P.bodyN3) { break; }
    var bd = bState[b * 4u];
    var bm = bState[b * 4u + 1u];
    var bo = bState[b * 4u + 2u];
    let r = max(abs(bd.w), 8.0);
    for (var c = b + 1u; c < ${MAX_BODIES_3}u; c++) {
      if (c >= P.bodyN3) { break; }
      var cd = bState[c * 4u];
      var cm = bState[c * 4u + 1u];
      var co = bState[c * 4u + 2u];
      let rc = max(abs(cd.w), 8.0);
      let d = cd.xyz - bd.xyz;
      let dist = length(d);
      let n = select(vec3f(1.0, 0.0, 0.0), d / max(dist, 1e-6), dist > 1e-6);
      let minD = bodyExtent(safeNormalizeQuat(bState[b * 4u + 3u]), n, r, bd.w > 0.0)
        + bodyExtent(safeNormalizeQuat(bState[c * 4u + 3u]), -n, rc, cd.w > 0.0) + 2.0;
      if (dist < minD) {
        let invB = select(1.0 / (max(bm.w, 0.08) * r * r * r), 0.0, bCtl[b].w > 0.5);
        let invC = select(1.0 / (max(cm.w, 0.08) * rc * rc * rc), 0.0, bCtl[c].w > 0.5);
        let invSum = invB + invC;
        if (invSum > 0.0) {
          let pen = minD - dist;
          bd = vec4f(bd.xyz - n * pen * (invB / invSum), bd.w);
          cd = vec4f(cd.xyz + n * pen * (invC / invSum), cd.w);
          let vn = dot(cm.xyz - bm.xyz, n);
          if (vn < 0.0) {
            let jn = -(1.0 + 0.04) * vn / invSum;
            bm = vec4f(bm.xyz - n * jn * invB, bm.w);
            cm = vec4f(cm.xyz + n * jn * invC, cm.w);
            if (bd.w < 0.0 && cd.w < 0.0) {
              let armB = r + 1.0;
              let armC = rc + 1.0;
              let invIB = invB / (0.4 * r * r);
              let invIC = invC / (0.4 * rc * rc);
              let vContactB = bm.xyz + cross(bo.xyz, n * armB);
              let vContactC = cm.xyz + cross(co.xyz, -n * armC);
              let vrel = vContactC - vContactB;
              let vt = vrel - n * dot(vrel, n);
              let tangentSpeed = length(vt);
              if (tangentSpeed > 1e-6) {
                let tangentInverse = invSum + armB * armB * invIB + armC * armC * invIC;
                let jt = min(FLEX_MU * jn, tangentSpeed / tangentInverse);
                let tangentImpulse = -vt * (jt / tangentSpeed);
                bm = vec4f(bm.xyz - tangentImpulse * invB, bm.w);
                cm = vec4f(cm.xyz + tangentImpulse * invC, cm.w);
                bo = vec4f(bo.xyz - cross(n * armB, tangentImpulse) * invIB, bo.w);
                co = vec4f(co.xyz + cross(-n * armC, tangentImpulse) * invIC, co.w);
              }
            }
          }
          bState[c * 4u] = cd;
          bState[c * 4u + 1u] = cm;
          bState[c * 4u + 2u] = co;
        }
      }
    }
    bState[b * 4u] = bd;
    bState[b * 4u + 1u] = bm;
    bState[b * 4u + 2u] = bo;
  }`;

/** Keep the legacy integrator/bindings intact and replace only its pair-contact
 * tail for the opt-in next preview. Fail closed if the upstream shader moves. */
export function massAwareBodyIntegratorWgsl(): string {
  const start = kBodyInt.indexOf(LEGACY_COLLISION_MARKER);
  if (start < 0 || kBodyInt.indexOf(LEGACY_COLLISION_MARKER, start + 1) >= 0
    || !kBodyInt.endsWith('\n}')) throw new Error('Legacy body collision shader changed');
  return kBodyInt.slice(0, start) + MASS_AWARE_COLLISION_WGSL + '\n}';
}

/** Replace the pipeline on this Sim3D instance only; the legacy product keeps
 * its original kernel and all existing bind groups remain compatible. */
export async function installMassAwareBodyCollision(sim: Sim3D, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const source = massAwareBodyIntegratorWgsl();
  const module = sim.device.createShaderModule({ label: 'next.mass-aware-body-integrator', code: source });
  const info = await module.getCompilationInfo(); signal.throwIfAborted();
  const errors = info.messages.filter(message => message.type === 'error');
  if (errors.length) throw new Error(errors.map(error => `Body collision ${error.lineNum}:${error.linePos} ${error.message}`).join('\n'));
  const layout = sim.kBodyInt.layout;
  const pipe = await sim.device.createComputePipelineAsync({ label: 'next.mass-aware-body-integrator',
    layout: sim.device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    compute: { module, entryPoint: 'main' } });
  signal.throwIfAborted();
  sim.kBodyInt = { layout, pipe };
}
