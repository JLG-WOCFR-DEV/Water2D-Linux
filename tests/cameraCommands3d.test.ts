import { describe, expect, it } from 'vitest';
import { camBasis, type Vec3 } from '../src/camera3d';
import { applyCameraCommand3D, exitImmersion3D, focusObject3D } from '../src/cameraCommands3d';
import { setCameraMode3D, type CameraPose3D } from '../src/navigation3d';

const tank = { min: [-220, 0, -220], max: [220, 300, 220] };
const pose = (): CameraPose3D => ({ yaw: 0.6, pitch: -0.4, dist: 900, target: [0, 110, 0], flyEye: null });

describe('commandes caméra C7', () => {
  it('sort de l’immersion sans saut d’œil ni de regard', () => {
    const p = pose();
    setCameraMode3D(p, 'swim');
    p.flyEye = [40, 70, -60];
    const before = camBasis(p.yaw, p.pitch, p.dist, p.target, p.flyEye);
    exitImmersion3D(p);
    expect(p.flyEye).toBeNull();
    const after = camBasis(p.yaw, p.pitch, p.dist, p.target, p.flyEye);
    after.eye.forEach((v, i) => expect(v).toBeCloseTo(before.eye[i], 8));
    after.fwd.forEach((v, i) => expect(v).toBeCloseTo(before.fwd[i], 8));
  });

  it('cadre un objet depuis Nager en gardant l’œil', () => {
    const p = pose();
    setCameraMode3D(p, 'swim');
    p.flyEye = [0, 90, 200];
    const before = camBasis(p.yaw, p.pitch, p.dist, p.target, p.flyEye);
    const target: Vec3 = [12, 80, -8];
    focusObject3D(p, target, 30);
    expect(p.flyEye).toBeNull();
    const after = camBasis(p.yaw, p.pitch, p.dist, p.target, p.flyEye);
    after.eye.forEach((v, i) => expect(v).toBeCloseTo(before.eye[i], 5));
    const toTarget = [target[0] - after.eye[0], target[1] - after.eye[1], target[2] - after.eye[2]];
    const mag = Math.hypot(...toTarget);
    const aligned = (toTarget[0] * after.fwd[0] + toTarget[1] * after.fwd[1] + toTarget[2] * after.fwd[2]) / mag;
    expect(aligned).toBeGreaterThan(0.999);
  });

  it('recentre via la commande nommée', () => {
    const p = pose();
    p.flyEye = [400, 200, 400];
    applyCameraCommand3D(p, { kind: 'recenter' }, tank, 16 / 9);
    expect(p.flyEye).toBeNull();
    expect(p.dist).toBeGreaterThan(36);
  });
});
