import { expect, it } from 'vitest';
import { camBasis } from '../src/camera3d';
import { cameraRay, intersectPlane, projectRadialField, ThrowGesture, waterCameraDistance, WATER_WORLD_RECIPE, waveCompression } from '../src/next/water/interaction';
import { WATER_STEP } from '../src/next/water/runtime';
import { planTime } from '../src/next/contracts/time';
import { StirCommand3D } from '../src/stirCommand3d';

it('aims through the camera center and intersects a fixed grab plane without moving the camera', () => {
  const camera = camBasis(0.4, -0.35, 780, [0, 100, 0], null), ray = cameraRay(camera, 640, 360, 1280, 720);
  ray.direction.forEach((value, axis) => expect(value).toBeCloseTo(camera.fwd[axis], 12));
  const hit = intersectPlane(ray, [0, 100, 0], camera.fwd)!;
  hit.forEach((value, axis) => expect(value).toBeCloseTo([0, 100, 0][axis], 10));
  expect(intersectPlane({ eye: [0, 10, 0], direction: [1, 0, 0] }, [0, 0, 0], [0, 1, 0])).toBeNull();
  expect(intersectPlane({ eye: [0, 10, 0], direction: [0, 1, 0] }, [0, 0, 0], [0, 1, 0])).toBeNull();
});
it('keeps all vessel frame corners inside desktop and narrow portrait viewports', () => {
  for (const [width, height] of [[1280, 720], [320, 600], [390, 844]]) {
    const aspect = width / height, basis = camBasis(0.42, -0.36, 780, [0, 115, 0], null);
    const camera = camBasis(0.42, -0.36, waterCameraDistance(basis, aspect), [0, 115, 0], null);
    for (const x of [-250, 250]) for (const y of [-10, 325]) for (const z of [-250, 250]) {
      const relative = [x, y, z].map((value, axis) => value - camera.eye[axis]);
      const project = (axis: readonly number[]) => relative.reduce((sum, value, index) => sum + value * axis[index], 0);
      const depth = project(camera.fwd), tan = Math.tan(50 * Math.PI / 360);
      expect(depth).toBeGreaterThan(0);
      expect(Math.abs(project(camera.right)) / (depth * tan * aspect)).toBeLessThanOrEqual(0.900000001);
      expect(Math.abs(project(camera.up)) / (depth * tan)).toBeLessThanOrEqual(0.860000001);
    }
  }
});
it('projects a radial guide through the same camera ray used for interaction', () => {
  const camera = camBasis(0.42, -0.36, 780, [0, 115, 0], null);
  const center: [number, number, number] = [40, 150, 0];
  const marker = projectRadialField(camera, center, 80, 1280, 720);
  expect(marker).not.toBeNull();
  const ray = cameraRay(camera, marker!.x, marker!.y, 1280, 720);
  const hit = intersectPlane(ray, center, camera.fwd);
  expect(hit).not.toBeNull();
  hit!.forEach((value, axis) => expect(value).toBeCloseTo(center[axis], 9));
  expect(marker!.radius).toBeGreaterThan(0);
  expect(projectRadialField(camera, center, Infinity, 1280, 720)).toBeNull();
});
it('derives the same bounded throw from equivalent pointer paths at 30/60/120 Hz and does not throw a stale held ball', () => {
  const velocities = [30, 60, 120].map(hz => {
    const gesture = new ThrowGesture();
    for (let i = 0; i <= hz; i++) { const ms = i * 1000 / hz; gesture.add([ms * 0.1, ms * 0.2, -ms * 0.05], ms); }
    return gesture.velocity(1000);
  });
  for (const velocity of velocities) velocity.forEach((value, axis) => expect(value).toBeCloseTo([100, 200, -50][axis], 9));
  const gesture = new ThrowGesture(); gesture.add([0, 0, 0], 0); gesture.add([1000, 0, 0], 10);
  expect(Math.hypot(...gesture.velocity(10))).toBeCloseTo(650); expect(gesture.velocity(100)).toEqual([0, 0, 0]);
  expect(gesture.velocity(NaN)).toEqual([0, 0, 0]); gesture.add([NaN, 0, 0], 11); expect(gesture.velocity(10)[0]).toBe(650);
});
it('drives the piston by simulation time and uses an f32 fixed step while returning excess time intact', () => {
  expect(waveCompression(0, 12, 0.4)).toBe(0); expect(waveCompression(1.25, 12, 0.4)).toBeCloseTo(12);
  expect(waveCompression(2.5, 12, 0.4)).toBeCloseTo(0); expect(() => waveCompression(NaN, 12, 0.4)).toThrow();
  const plan = planTime(1, WATER_STEP, 8); if (!plan.ok) throw Error(plan.detail);
  expect(plan.value.substeps).toBe(8); expect(Math.fround(WATER_STEP)).toBe(WATER_STEP);
  expect(plan.value.encodedSeconds + plan.value.returnedSeconds).toBe(1);
  expect(WATER_STEP).toBeLessThanOrEqual(1 / 120);
});
it('reserves space around and below the vessel for spill support without changing the frozen scene contract', () => {
  const recipe = WATER_WORLD_RECIPE;
  for (let axis = 0; axis < 3; axis++) {
    expect(recipe.spillWorld.min[axis]).toBeLessThan(recipe.vessel.min[axis]);
    expect(recipe.spillWorld.max[axis]).toBeGreaterThan(recipe.vessel.max[axis]);
  }
  expect(recipe.legacyMetresPerWorldUnit).toBe(0.01);
});
it('preserves a 60-pixel stir across 30/60/120 Hz input partitions at the preview physics quantum', () => {
  for (const hz of [30, 60, 120]) {
    const stir = new StirCommand3D(); stir.begin(); let debt = 0, tick = 0;
    for (let frame = 0; frame < hz; frame++) {
      stir.addPixelDelta(60 / hz, 0, [1, 0, 0], [0, 1, 0]);
      const plan = planTime(debt + 1 / hz, WATER_STEP, 8); if (!plan.ok) throw Error(plan.detail);
      for (let step = 0; step < plan.value.substeps; step++) stir.consume(WATER_STEP, tick++);
      debt = plan.value.returnedSeconds;
    }
    stir.release(); stir.consume(WATER_STEP, tick);
    expect(stir.integratedPixels).toBeCloseTo(60, 10);
    expect(stir.integratedImpulse[0]).toBeCloseTo(480, 9);
    expect(stir.integratedImpulse.slice(1)).toEqual([0, 0]);
  }
});
