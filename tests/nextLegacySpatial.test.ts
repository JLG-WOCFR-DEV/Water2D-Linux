import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { calibrateLegacySceneSpatial } from '../src/next/scene-v2';
import { camBasis, clampFlyEye } from '../src/camera3d';

const example = (name: string) => readFileSync(new URL(`../docs/contracts/examples/c6/${name}`, import.meta.url), 'utf8');
const accepted = <T>(result: { ok: true; value: T } | { ok: false; detail: string }): T => {
  if (!result.ok) throw Error(result.detail);
  return result.value;
};

describe('RF-14 explicit historical spatial calibration', () => {
  it('maps the real 2D ball and fractional tank using the saved canvas coordinate system', () => {
    const original = example('valid-2d-ball.json');
    const scene = accepted(calibrateLegacySceneSpatial(original,
      { metresPerWorldUnit: 0.001, viewportWorldUnits: { width: 1280, height: 800 } }));
    // Sim.applyTank: floor=744, top=248, width=1203.2, center=640.
    expect(scene.tankBounds.min[0]).toBeCloseTo(0.0384, 12);
    expect(scene.tankBounds.min[1]).toBeCloseTo(0.056, 12);
    expect(scene.tankBounds.max[0]).toBeCloseTo(1.2416, 12);
    expect(scene.tankBounds.max[1]).toBeCloseTo(0.552, 12);
    expect(scene.tankBounds.min[2]).toBe(0);
    expect(scene.camera).toEqual({ id: 'legacy-camera', projection: 'orthographic-xy',
      centerMetres: [0.64, 0.4, 0], verticalSpanMetres: 0.8 });
    expect(scene.items).toEqual([{ id: 'body-1', kind: 'ball',
      positionMetres: [0.18, 0.71, 0], radiusMetres: 0.022, aimMetres: null }]);
    expect(JSON.parse(original).objects[0].position).toEqual([180, 90]);
  });
  it('preserves a saved 2D zoom and pan as an SI orthographic view', () => {
    const source = JSON.parse(example('valid-2d-ball.json'));
    source.camera = { kind: '2d', zoom: 2, cx: 100, cy: 200, panX: 10, panY: -30 };
    const scene = accepted(calibrateLegacySceneSpatial(JSON.stringify(source),
      { metresPerWorldUnit: 0.001, viewportWorldUnits: { width: 1280, height: 800 } }));
    const camera = scene.camera;
    if (!camera || !('projection' in camera)) throw Error('Expected an orthographic camera');
    expect(camera.projection).toBe('orthographic-xy');
    expect(camera.centerMetres[0]).toBeCloseTo(0.365, 12);
    expect(camera.centerMetres[1]).toBeCloseTo(0.485, 12);
    expect(camera.verticalSpanMetres).toBeCloseTo(0.4, 12);
  });
  it('scales the real 3D duck and tank without changing their relative geometry', () => {
    const scene = accepted(calibrateLegacySceneSpatial(example('valid-3d-duck.json'),
      { metresPerWorldUnit: 0.01 }));
    expect(scene.tankBounds).toEqual({ min: [-2.2, 0, -2.2], max: [2.2, 3, 2.2] });
    expect(scene.items[0]).toEqual(expect.objectContaining({ id: 'body-1', kind: 'duck', radiusMetres: 0.3, aimMetres: null }));
    expect(scene.items[0].positionMetres[0]).toBeCloseTo(0.12, 12);
    expect(scene.items[0].positionMetres[1]).toBeCloseTo(1.4, 12);
    expect(scene.items[0].positionMetres[2]).toBeCloseTo(-0.08, 12);
    expect(scene.legacyMetresPerWorldUnit).toBe(0.01);
  });
  it('treats a legacy light aim as a position through the 2D Y-axis reversal', () => {
    const source = JSON.parse(example('valid-2d-ball.json'));
    source.objects.push({ kind: 'light', id: 'lamp-1', position: [20, 30],
      aim: [20, 100], lightKind: 'spot', intensity: 1, cone: 32, color: [1, 1, 1] });
    const scene = accepted(calibrateLegacySceneSpatial(JSON.stringify(source),
      { metresPerWorldUnit: 0.001, viewportWorldUnits: { width: 1280, height: 800 } }));
    expect(scene.items[1]).toEqual(expect.objectContaining({ id: 'lamp-1', kind: 'light', radiusMetres: null }));
    expect(scene.items[1].positionMetres[1]).toBeCloseTo(0.77, 12);
    expect(scene.items[1].aimMetres?.[1]).toBeCloseTo(0.7, 12);
  });
  it('preserves the saved 3D orbit view direction, basis, FOV and clipping distances', () => {
    const source = JSON.parse(example('valid-3d-duck.json'));
    const view = source.camera;
    const scene = accepted(calibrateLegacySceneSpatial(JSON.stringify(source),
      { metresPerWorldUnit: 0.01 }));
    const camera = scene.camera;
    expect(camera).not.toBeNull();
    if (!camera || !('orientation' in camera)) throw Error('Expected a perspective camera');
    const basis = camBasis(view.yaw, view.pitch, view.dist, [view.tx, view.ty, view.tz], null);
    const rotate = (v: readonly number[]) => {
      const [x, y, z, w] = camera.orientation;
      const [vx, vy, vz] = v;
      const uv = [y * vz - z * vy, z * vx - x * vz, x * vy - y * vx];
      const uuv = [y * uv[2] - z * uv[1], z * uv[0] - x * uv[2], x * uv[1] - y * uv[0]];
      return v.map((component, axis) => component + 2 * (w * uv[axis] + uuv[axis]));
    };
    for (let axis = 0; axis < 3; axis++) {
      expect(camera.position[axis]).toBeCloseTo(basis.eye[axis] * 0.01, 11);
      expect(rotate([1, 0, 0])[axis]).toBeCloseTo(basis.right[axis], 11);
      expect(rotate([0, 1, 0])[axis]).toBeCloseTo(basis.up[axis], 11);
      expect(rotate([0, 0, -1])[axis]).toBeCloseTo(basis.fwd[axis], 11);
    }
    expect(camera.verticalFovRadians).toBeCloseTo(50 * Math.PI / 180, 12);
    expect(camera.nearMetres).toBeCloseTo(0.05, 12);
    expect(camera.farMetres).toBeCloseTo(60, 12);
  });

  it('uses the clamped legacy fly eye without changing the saved look direction', () => {
    const source = JSON.parse(example('valid-3d-duck.json'));
    source.camera.fly = true;
    source.camera.fx = 4000;
    source.camera.fy = 2;
    source.camera.fz = -12;
    const scene = accepted(calibrateLegacySceneSpatial(JSON.stringify(source),
      { metresPerWorldUnit: 0.01 }));
    const camera = scene.camera;
    if (!camera || !('position' in camera)) throw Error('Expected a perspective camera');
    expect(camera.position).toEqual(clampFlyEye([4000, 2, -12]).map(value => value * 0.01));
    expect(camera.position).not.toEqual([source.camera.tx, source.camera.ty, source.camera.tz]);
  });

  it('retains a v0 source as legacy and requires its historical mode', () => {
    const source = example('legacy-unversioned.json');
    expect(calibrateLegacySceneSpatial(source, { metresPerWorldUnit: 0.01 }).ok).toBe(false);
    const scene = accepted(calibrateLegacySceneSpatial(source,
      { metresPerWorldUnit: 0.01 }, { expectedMode: '3d' }));
    expect(scene.migratedFromUnversioned).toBe(true);
    expect(scene.items[0].positionMetres[1]).toBeCloseTo(1.4, 12);
  });
  it('refuses implicit scale/viewport and invalid geometry rather than creating an SI scene', () => {
    const source = example('valid-2d-ball.json');
    expect(calibrateLegacySceneSpatial(source, { metresPerWorldUnit: 0.001 })).toEqual(
      expect.objectContaining({ ok: false, code: 'invalid-input' }));
    expect(calibrateLegacySceneSpatial(source, { metresPerWorldUnit: 0 })).toEqual(
      expect.objectContaining({ ok: false, code: 'invalid-input' }));
    expect(calibrateLegacySceneSpatial(source, { metresPerWorldUnit: 0.001,
      viewportWorldUnits: { width: 20, height: 20 } })).toEqual(
      expect.objectContaining({ ok: false, code: 'invalid-input' }));
  });
});
