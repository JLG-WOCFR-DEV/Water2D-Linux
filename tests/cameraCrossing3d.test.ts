import { describe, expect, it } from 'vitest';
import { cameraApplication3dHarness } from './helpers/cameraApplication3dHarness';
import type { CameraBasis3D } from '../src/camera3d';
import type { CameraPose3D } from '../src/navigation3d';

const pose = (height: number): CameraPose3D => ({
  yaw: 2.4, pitch: -1.1, dist: 400, target: [0, 110, 0], flyEye: [30, height, 70],
});
const expectOrientation = (actual: CameraBasis3D, before: CameraBasis3D) => {
  for (const axis of ['fwd', 'right', 'up'] as const) {
    actual[axis].forEach((value, index) => expect(value, `${axis}[${index}]`).toBeCloseTo(before[axis][index], 10));
  }
};

describe('application camera crossing preserves the intentional view', () => {
  it('continues descending with forward held after entering the water', () => {
    const app = cameraApplication3dHarness(pose(160));
    app.mode('swim');app.keys.add('KeyW');
    let crossed = false;
    for (let frame = 0; frame < 45; frame++) {
      const before = app.camera.flyEye![1];
      app.step(1000 / 60);
      const after = app.camera.flyEye![1];
      crossed ||= after < 142;
      expect(after, `height at frame ${frame}`).toBeLessThanOrEqual(before);
    }
    expect(crossed).toBe(true);
  });
  it('keeps the view while descending, resurfacing, and descending again', () => {
    const app = cameraApplication3dHarness(pose(160));
    app.mode('swim');
    const before = app.basis();
    for (const [key, below] of [['KeyE', true], ['KeyQ', false], ['KeyE', true]] as const) {
      app.keys.clear(); app.keys.add(key);
      const reached = () => below ? app.camera.flyEye![1] < 130 : app.camera.flyEye![1] > 170;
      for (let frame = 0; frame < 120 && !reached(); frame++) {
        app.step(1000 / 60);
        expectOrientation(app.basis(), before);
      }
      expect(reached()).toBe(true);
    }
  });

  it('keeps the view when entering swim already underwater', () => {
    const initial = pose(80);
    const app = cameraApplication3dHarness(initial);
    app.mode('orbit');
    const before = app.basis();
    app.mode('swim');
    expectOrientation(app.basis(), before);
    app.basis().eye.forEach((value, index) => expect(value).toBeCloseTo(before.eye[index], 10));
  });
});
