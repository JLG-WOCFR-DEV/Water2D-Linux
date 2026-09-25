import { describe, expect, it } from 'vitest';
import { camBasis, type Vec3 } from '../src/camera3d';
import {
  cameraMotionStep3D, moveCameraInTank3D, recenterCamera3D, setCameraMode3D, SwimMotion3D,
  aimUnderwaterSnell3D, SNELL_SWIM_PITCH_3D,
  adaptOverviewFraming3D, cssAspect3D, cssAspectChanged3D, shouldAdaptOverviewFraming3D,
  type CameraPose3D,
} from '../src/navigation3d';

const tank = { min: [-220, 0, -220], max: [220, 300, 220] };
const pose = (): CameraPose3D => ({ yaw: 0.6, pitch: -0.4, dist: 900, target: [0, 110, 0], flyEye: null });
const basis = (p: CameraPose3D) => camBasis(p.yaw, p.pitch, p.dist, p.target, p.flyEye);
const closeVector = (actual: number[], expected: number[]) => actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i], 8));

describe('navigation 3D indépendante du renderer', () => {
  it('préserve œil, regard et base sur 20 transitions orbite/nager depuis l’extérieur', () => {
    const p = pose(), before = basis(p);
    expect(Math.hypot(...before.eye)).toBeGreaterThan(600);
    for (let i = 0; i < 20; i++) {
      setCameraMode3D(p, 'swim');
      expect(p.flyEye).not.toBeNull();
      closeVector(basis(p).eye, before.eye);
      closeVector(basis(p).fwd, before.fwd);
      setCameraMode3D(p, 'orbit');
      expect(p.flyEye).toBeNull();
      closeVector(basis(p).eye, before.eye);
      closeVector(basis(p).up, before.up);
    }
  });

  it('conserve la nouvelle position immergée au retour en orbite', () => {
    const p = pose();
    setCameraMode3D(p, 'swim');
    p.flyEye = [30, 62, -80]; p.pitch = 0.2;
    const before = basis(p);
    setCameraMode3D(p, 'orbit');
    closeVector(basis(p).eye, before.eye);
    closeVector(basis(p).fwd, before.fwd);
    setCameraMode3D(p, 'orbit');
    closeVector(basis(p).eye, before.eye);
  });

  it('ne recadre pas une vue libre, une nage, ni un simple changement de DPR', () => {
    expect(cssAspect3D(1280, 720)).toBeCloseTo(16 / 9, 6);
    expect(cssAspectChanged3D({ width: 1280, height: 720 }, { width: 640, height: 360 })).toBe(false);
    expect(cssAspectChanged3D({ width: 1280, height: 720 }, { width: 390, height: 844 })).toBe(true);
    expect(cssAspectChanged3D(null, { width: 390, height: 844 })).toBe(true);
    expect(shouldAdaptOverviewFraming3D({ follow: 'overview', flyEye: null, cssChanged: true })).toBe(true);
    expect(shouldAdaptOverviewFraming3D({ follow: 'overview', flyEye: null, cssChanged: false })).toBe(false);
    expect(shouldAdaptOverviewFraming3D({ follow: 'free', flyEye: null, cssChanged: true })).toBe(false);
    expect(shouldAdaptOverviewFraming3D({ follow: 'overview', flyEye: [0, 40, 90], cssChanged: true })).toBe(false);
    const zoomed = pose();
    zoomed.dist = 220;
    const kept = zoomed.dist;
    expect(adaptOverviewFraming3D(zoomed, tank, 390 / 844, 'free')).toBe(false);
    expect(zoomed.dist).toBe(kept);
    const swim = pose();
    swim.flyEye = [10, 40, 80];
    expect(adaptOverviewFraming3D(swim, tank, 0.5, 'overview')).toBe(false);
    expect(swim.flyEye).toEqual([10, 40, 80]);
    const overview = pose();
    expect(adaptOverviewFraming3D(overview, tank, 390 / 844, 'overview')).toBe(true);
    expect(overview.flyEye).toBeNull();
    expect(overview.dist).not.toBe(900);
  });

  it.each([16 / 9, 1, 319 / 720])('recentre tout le bac dans le frustum, aspect %s', aspect => {
    const p = pose(); p.flyEye = [2000, 1600, 1400];
    recenterCamera3D(p, tank, aspect);
    const cam = basis(p), tanF = Math.tan(25 * Math.PI / 180);
    expect(p.flyEye).toBeNull();
    for (const x of [tank.min[0], tank.max[0]]) for (const y of [tank.min[1], tank.max[1]]) for (const z of [tank.min[2], tank.max[2]]) {
      const relative = [x, y, z].map((v, i) => v - cam.eye[i]);
      const dot = (v: number[]) => v.reduce((sum, value, i) => sum + value * relative[i], 0);
      expect(Math.abs(dot(cam.right) / (dot(cam.fwd) * tanF * aspect))).toBeLessThan(1);
      expect(Math.abs(dot(cam.up) / (dot(cam.fwd) * tanF))).toBeLessThan(1);
    }
  });

  it('bloque les quatre vitres, y compris une grande translation', () => {
    for (const axis of [0, 2]) for (const sign of [-1, 1]) {
      const delta: Vec3 = [0, 0, 0]; delta[axis] = sign * 2000;
      const next = moveCameraInTank3D([0, 80, 0], delta, tank);
      expect(Math.abs(next[axis])).toBeCloseTo(212, 3);
      expect(next[1]).toBe(80);
      const outside: Vec3 = [0, 80, 0]; outside[axis] = sign * 400;
      const into: Vec3 = [0, 0, 0]; into[axis] = -sign * 2000;
      expect(Math.abs(moveCameraInTank3D(outside, into, tank)[axis])).toBeCloseTo(228, 3);
    }
  });

  it('glisse le long du verre sans coller ou vibrer', () => {
    let eye: Vec3 = [200, 80, 0];
    for (let i = 0; i < 10; i++) eye = moveCameraInTank3D(eye, [10, 2, 5], tank);
    expect(eye[0]).toBeCloseTo(212, 3);
    expect(eye[1]).toBeCloseTo(100);
    expect(eye[2]).toBeCloseTo(50);
  });

  it('permet de passer au-dessus du bord puis de descendre sous l’eau', () => {
    let eye = moveCameraInTank3D([0, 350, 400], [0, 0, -400], tank);
    closeVector(eye, [0, 350, 0]);
    eye = moveCameraInTank3D(eye, [0, -280, 0], tank);
    closeVector(eye, [0, 70, 0]);
    expect(moveCameraInTank3D(eye, [0, -500, 0], tank)[1]).toBeGreaterThanOrEqual(8);
  });

  it('récupère une caméra sur une paroi sans autoriser NaN', () => {
    const next = moveCameraInTank3D([220, 80, 0], [NaN, 0, 10], tank);
    expect(next.every(Number.isFinite)).toBe(true);
    expect(Math.abs(next[0] - 220)).toBeGreaterThanOrEqual(8);
  });

  it('intègre la même accélération à 30, 60 et 144 Hz', () => {
    const integrate = (hz: number) => {
      let velocity: Vec3 = [0, 0, 0], position = 0;
      for (let i = 0; i < hz; i++) {
        const step = cameraMotionStep3D(velocity, [180, 0, 0], 1 / hz);
        velocity = step.velocity; position += step.delta[0];
      }
      return position;
    };
    expect(integrate(30)).toBeCloseTo(integrate(60), 8);
    expect(integrate(144)).toBeCloseTo(integrate(60), 8);
  });

  it('amortit la navigation et arrête immédiatement après annulation', () => {
    const motion = new SwimMotion3D(), cam = camBasis(0, 0, 900, [0, 0, 0], [0, 80, 100]);
    const a = motion.step([0, 80, 100], cam, new Set(['KeyW']), 1 / 60, tank);
    expect(a[2]).toBeLessThan(100);
    expect(a[2]).toBeGreaterThan(97);
    const b = motion.step(a, cam, new Set(), 1 / 60, tank);
    expect(b[2]).toBeLessThan(a[2]);
    motion.reset();
    closeVector(motion.step(b, cam, new Set(), 1 / 60, tank), b);
  });

  it('arrête un coin et une frame très longue sans traverser le verre', () => {
    const corner = moveCameraInTank3D([0, 80, 0], [4000, 0, 4000], tank);
    expect(corner[0]).toBeCloseTo(212, 3);
    expect(corner[2]).toBeCloseTo(212, 3);
    expect(corner[1]).toBe(80);
    const long = moveCameraInTank3D([-200, 80, 0], [8000, 0, 0], tank);
    expect(long[0]).toBeCloseTo(212, 3);
  });

  it('repousse une caméra restaurée dans un coin de paroi', () => {
    const next = moveCameraInTank3D([220, 8, 220], [0, 0, 0], tank);
    expect(next.every(Number.isFinite)).toBe(true);
    expect(Math.abs(next[0])).toBeLessThan(219);
    expect(next[1]).toBeGreaterThanOrEqual(8);
  });

  it('traverse l’emplacement d’un canard : pas de collision objet', () => {
    const next = moveCameraInTank3D([0, 80, -100], [0, 0, 200], tank);
    expect(next[2]).toBeCloseTo(100, 5);
    expect(next[0]).toBe(0);
  });

  it('vise la fenêtre sous la nappe sans téléporter, et ignore l’air', () => {
    const waterY = 150;
    const air = pose();
    expect(aimUnderwaterSnell3D(air, waterY)).toBe(false);
    expect(air.pitch).toBe(-0.4);
    const p: CameraPose3D = {
      yaw: 1.1, pitch: -0.5, dist: 400, target: [0, 40, 0], flyEye: [30, 42, 70],
    };
    const eyeBefore = p.flyEye!.slice();
    expect(aimUnderwaterSnell3D(p, waterY)).toBe(true);
    expect(p.flyEye).toEqual(eyeBefore);
    expect(p.pitch).toBeCloseTo(SNELL_SWIM_PITCH_3D, 5);
    const fwd = camBasis(p.yaw, p.pitch, p.dist, p.target, p.flyEye).fwd;
    expect(fwd[1]).toBeGreaterThan(0.3);
    setCameraMode3D(p, 'orbit');
    const after = camBasis(p.yaw, p.pitch, p.dist, p.target, p.flyEye);
    expect(after.eye[1]).toBeCloseTo(42, 5);
    expect(after.fwd[1]).toBeGreaterThan(0.3);
  });
});
