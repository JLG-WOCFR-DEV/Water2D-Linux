import { describe, expect, it } from 'vitest';
import { massAwareBodyIntegratorWgsl, resolveMassAwareSphereContact3d,
  type SphereContactBody } from '../src/next/water/massAwareBodyCollision';

const body = (position: [number, number, number], velocity: [number, number, number],
  densityRatio = 1, held = false): SphereContactBody => ({ position, velocity,
  angularVelocity: [0, 0, 0], radius: 22, densityRatio, held });
const mass = (item: SphereContactBody) => item.densityRatio * item.radius ** 3;
const inertia = (item: SphereContactBody) => 0.4 * mass(item) * item.radius ** 2;
const momentum = (a: SphereContactBody, b: SphereContactBody) => [0, 1, 2].map(axis =>
  mass(a) * a.velocity[axis] + mass(b) * b.velocity[axis]);
const energy = (a: SphereContactBody, b: SphereContactBody) => [a, b].reduce((sum, item) =>
  sum + 0.5 * mass(item) * item.velocity.reduce((square, value) => square + value * value, 0)
    + 0.5 * inertia(item) * item.angularVelocity.reduce((square, value) => square + value * value, 0), 0);
const angularMomentum = (a: SphereContactBody, b: SphereContactBody) => [a, b].reduce((sum, item) =>
  sum + mass(item) * (item.position[0] * item.velocity[1] - item.position[1] * item.velocity[0])
    + inertia(item) * item.angularVelocity[2], 0);

describe('next mass-aware body contact', () => {
  it.each([1, 2, 10])('conserves momentum and resolves the normal impulse for mass ratio 1:%i', ratio => {
    const a = body([0, 0, 0], [2, 0, 0]), b = body([43, 0, 0], [0, 0, 0], ratio);
    const before = momentum(a, b), initialEnergy = energy(a, b);
    const hit = resolveMassAwareSphereContact3d(a, b);
    expect(hit.contact).toBe(true);
    expect(hit.b.velocity[0] - hit.a.velocity[0]).toBeCloseTo(0.08, 10);
    for (let axis = 0; axis < 3; axis++)
      expect(momentum(hit.a, hit.b)[axis]).toBeCloseTo(before[axis], 7);
    expect(energy(hit.a, hit.b)).toBeLessThan(initialEnergy);
    expect(hit.a.position[0]).toBeCloseTo(-3 * ratio / (1 + ratio), 10);
    expect(hit.b.position[0]).toBeCloseTo(43 + 3 / (1 + ratio), 10);
  });

  it('turns oblique slip into spin while conserving linear and contact angular momentum', () => {
    const a = body([0, 0, 0], [2, 1, 0]), b = body([43, 0, 0], [0, 0, 0], 2);
    const smooth = resolveMassAwareSphereContact3d(a, b, 0.04, 0);
    const rough = resolveMassAwareSphereContact3d(a, b);
    const relativeY = (pair: typeof rough) => pair.b.velocity[1] - pair.a.velocity[1];
    expect(rough.frictionImpulse).toBeGreaterThan(0);
    expect(rough.a.angularVelocity[2]).toBeLessThan(0);
    expect(rough.b.angularVelocity[2]).toBeLessThan(0);
    expect(Math.abs(relativeY(rough))).toBeLessThan(Math.abs(relativeY(smooth)));
    expect(energy(rough.a, rough.b)).toBeLessThanOrEqual(energy(smooth.a, smooth.b));
    const corrected = { a: { ...a, position: rough.a.position }, b: { ...b, position: rough.b.position } };
    expect(angularMomentum(rough.a, rough.b)).toBeCloseTo(angularMomentum(corrected.a, corrected.b), 7);
    for (let axis = 0; axis < 3; axis++)
      expect(momentum(rough.a, rough.b)[axis]).toBeCloseTo(momentum(a, b)[axis], 7);
  });

  it('dissipates pre-existing contact spin without increasing total kinetic energy', () => {
    const a = { ...body([0, 0, 0], [2, 0, 0]), angularVelocity: [0, 0, 0.05] as const };
    const b = { ...body([43, 0, 0], [0, 0, 0]), angularVelocity: [0, 0, 0.05] as const };
    const smooth = resolveMassAwareSphereContact3d(a, b, 0.04, 0);
    const rough = resolveMassAwareSphereContact3d(a, b);
    expect(rough.frictionImpulse).toBeGreaterThan(0);
    expect(energy(rough.a, rough.b)).toBeLessThan(energy(smooth.a, smooth.b));
    const corrected = { a: { ...a, position: rough.a.position }, b: { ...b, position: rough.b.position } };
    expect(angularMomentum(rough.a, rough.b)).toBeCloseTo(angularMomentum(corrected.a, corrected.b), 7);
  });

  it('treats a grabbed ball as a fixed external constraint and resolves exact overlap', () => {
    const held = body([0, 0, 0], [0, 0, 0], 1, true), moving = body([43, 0, 0], [-2, 0, 0]);
    const hit = resolveMassAwareSphereContact3d(held, moving);
    expect(hit.a.position).toEqual([0, 0, 0]);
    expect(hit.a.velocity).toEqual([0, 0, 0]);
    expect(hit.a.angularVelocity).toEqual([0, 0, 0]);
    expect(hit.b.position[0]).toBeCloseTo(46, 10);
    expect(hit.b.velocity[0]).toBeCloseTo(0.08, 10);
    const overlap = resolveMassAwareSphereContact3d(body([0, 0, 0], [0, 0, 0]), body([0, 0, 0], [0, 0, 0]));
    expect(overlap.a.position[0]).toBe(-23);
    expect(overlap.b.position[0]).toBe(23);
  });

  it('replaces only the opt-in shader contact tail and keeps the legacy integrator', () => {
    const shader = massAwareBodyIntegratorWgsl();
    expect(shader).toContain('duckProxyDisplacement');
    expect(shader).toContain('bCtl[c].w > 0.5');
    expect(shader).toContain('jn = -(1.0 + 0.04) * vn / invSum');
    expect(shader).toContain('cross(bo.xyz, n * armB)');
    expect(shader).toContain('if (bd.w < 0.0 && cd.w < 0.0)');
    expect(shader).not.toContain('if (P.tension > 0.5)');
    expect(shader).not.toContain('let j = vn * 0.52');
  });
});
