import { expect, it } from 'vitest';
import { packBodyNodeGpuParams, type BodyNodeGpuFixture } from '../src/next/mpm/bodyNodeGpu';

const fixture: BodyNodeGpuFixture = {
  width: 9, height: 9, channel: 0, origin: [-4, -4], dx: 1,
  massScale: 2 ** 20, impulseScale: 2 ** 18,
  maxContacts: 32, maxImpulse: 8, tangentialDrag: 0.25, contactBand: 0.1,
  body: { center: [0, 0], radius: 1, mass: 3, inertia: 1.5,
    velocity: [2, 0], angularVelocity: 0 },
};

it('packs the five aligned uniform vectors used by the GPU contact pass', () => {
  const bytes = packBodyNodeGpuParams(fixture);
  expect(bytes.byteLength).toBe(80);
  const view = new DataView(bytes);
  expect([0, 4, 8, 12].map(offset => view.getUint32(offset, true))).toEqual([9, 9, 0, 32]);
  expect([16, 20, 24, 28].map(offset => view.getFloat32(offset, true)))
    .toEqual([-4, -4, 1, 1]);
  expect([32, 36, 40, 44].map(offset => view.getFloat32(offset, true)))
    .toEqual([0, 0, 2, 0]);
  expect([64, 68, 72, 76].map(offset => view.getFloat32(offset, true)))
    .toEqual([2 ** 20, 2 ** 18, 0.25, 8]);
});

it('rejects an atomic sum that could overflow before any GPU dispatch', () => {
  expect(() => packBodyNodeGpuParams({ ...fixture, maxContacts: 256, maxImpulse: 16,
    impulseScale: 2 ** 20 })).toThrow('i32 impulse capacity');
  expect(() => packBodyNodeGpuParams({ ...fixture, contactBand: 3 }))
    .toThrow('shell or drag');
  expect(() => packBodyNodeGpuParams({ ...fixture, body: { ...fixture.body, mass: 0 } }))
    .toThrow('mass must be positive');
});
