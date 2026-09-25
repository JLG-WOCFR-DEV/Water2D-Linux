import { camBasis, clampFlyEye, type CameraBasis3D, type Vec3 } from './camera3d';

/** Pitch Lundin / `cameraangle=underwater` : sous-face au centre, un peu de fond. */
export const SNELL_SWIM_PITCH_3D = 0.36;
export const SNELL_SHEET_MARGIN_3D = 8;

export interface CameraPose3D {
  yaw: number;
  pitch: number;
  dist: number;
  target: Vec3;
  flyEye: Vec3 | null;
}
export interface CameraTank3D { min: readonly number[]; max: readonly number[]; }
export type CameraMode3D = 'orbit' | 'swim';
export const CAMERA_MOVE_CODES_3D = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight',
]);

/** Change de représentation, pas de point de vue. Valable même hors du bac. */
export function setCameraMode3D(pose: CameraPose3D, mode: CameraMode3D): void {
  if ((pose.flyEye !== null) === (mode === 'swim')) return;
  const { eye, fwd } = camBasis(pose.yaw, pose.pitch, pose.dist, pose.target, pose.flyEye);
  if (mode === 'swim') {
    pose.flyEye = [...eye] as Vec3;
  } else {
    // Même œil, même regard et même distance focale : pas de saut lors de F.
    pose.target = eye.map((value, axis) => value + fwd[axis] * pose.dist) as Vec3;
    pose.flyEye = null;
  }
}

export function isEyeUnderSheet3D(eyeY: number, waterY: number): boolean {
  return Number.isFinite(eyeY) && Number.isFinite(waterY) && eyeY < waterY - SNELL_SHEET_MARGIN_3D;
}

/**
 * Sous la nappe : regard vers la fenêtre (ciel) et un peu de fond.
 * L’œil ne bouge pas. No-op au-dessus de l’eau.
 */
export function aimUnderwaterSnell3D(
  pose: CameraPose3D,
  waterY: number,
  tankCenter: readonly number[] = [0, 0, 0],
): boolean {
  const { eye } = camBasis(pose.yaw, pose.pitch, pose.dist, pose.target, pose.flyEye);
  if (!isEyeUnderSheet3D(eye[1], waterY)) return false;
  const aimX = eye[0] * 0.45 + (tankCenter[0] ?? 0) * 0.55;
  const aimZ = eye[2] * 0.45 + (tankCenter[2] ?? 0) * 0.55;
  pose.yaw = Math.atan2(eye[0] - aimX, eye[2] - aimZ);
  pose.pitch = SNELL_SWIM_PITCH_3D;
  return true;
}

/** Suit le cadrage général (défaut / Recentrer orbite) ou une vue volontaire. Non persisté. */
export type CameraFramingFollow3D = 'overview' | 'free';

export function cssAspect3D(width: number, height: number): number {
  return Math.max(width, 1) / Math.max(height, 1);
}

export function cssAspectChanged3D(
  prev: { width: number; height: number } | null,
  next: { width: number; height: number },
  eps = 1e-3,
): boolean {
  if (!prev) return true;
  return Math.abs(cssAspect3D(prev.width, prev.height) - cssAspect3D(next.width, next.height)) > eps;
}

export function shouldAdaptOverviewFraming3D(input: {
  follow: CameraFramingFollow3D;
  flyEye: readonly number[] | null;
  cssChanged: boolean;
}): boolean {
  return input.cssChanged && input.follow === 'overview' && !input.flyEye;
}

/** Recadre seulement une vue générale d’orbite. No-op nage / vue libre. */
export function adaptOverviewFraming3D(
  pose: CameraPose3D,
  tank: CameraTank3D,
  aspect: number,
  follow: CameraFramingFollow3D,
): boolean {
  if (follow !== 'overview' || pose.flyEye) return false;
  recenterCamera3D(pose, tank, aspect);
  return true;
}

/** Action explicite de récupération : cadre le bac, même en portrait. */
export function recenterCamera3D(pose: CameraPose3D, tank: CameraTank3D, aspect: number): void {
  const half = tank.max.map((value, axis) => (value - tank.min[axis]) / 2);
  const radius = Math.hypot(...half);
  const tanHalfFov = Math.tan(25 * Math.PI / 180);
  const halfFov = Math.atan(tanHalfFov * Math.min(1, Math.max(0.1, aspect)));
  pose.target = tank.min.map((value, axis) => value + half[axis]) as Vec3;
  pose.dist = Math.min(5000, Math.max(36, radius * 1.12 / Math.sin(halfFov)));
  pose.yaw = 0.52;
  pose.pitch = -0.38;
  pose.flyEye = null;
}

interface CameraBox3D { min: Vec3; max: Vec3; }
/** Les cinq parois sont pleines ; le dessus reste ouvert pour entrer/nager. */
function tankCameraBoxes(tank: CameraTank3D, radius: number): CameraBox3D[] {
  const a = tank.min, b = tank.max, padding = radius + 2;
  return [
    { min: [a[0] - padding, a[1] - padding, a[2] - padding], max: [a[0] + padding, b[1] + padding, b[2] + padding] },
    { min: [b[0] - padding, a[1] - padding, a[2] - padding], max: [b[0] + padding, b[1] + padding, b[2] + padding] },
    { min: [a[0] - padding, a[1] - padding, a[2] - padding], max: [b[0] + padding, b[1] + padding, a[2] + padding] },
    { min: [a[0] - padding, a[1] - padding, b[2] - padding], max: [b[0] + padding, b[1] + padding, b[2] + padding] },
    { min: [a[0] - padding, a[1] - padding, a[2] - padding], max: [b[0] + padding, a[1] + padding, b[2] + padding] },
  ];
}

function sweepBox(start: Vec3, delta: Vec3, box: CameraBox3D): { t: number; axis: number; sign: number } | null {
  let enter = -Infinity, leave = Infinity, axis = 0, sign = 0;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(delta[i]) < 1e-10) {
      if (start[i] < box.min[i] || start[i] > box.max[i]) return null;
      continue;
    }
    const lo = (box.min[i] - start[i]) / delta[i];
    const hi = (box.max[i] - start[i]) / delta[i];
    if (Math.min(lo, hi) > enter) {
      enter = Math.min(lo, hi); axis = i; sign = delta[i] > 0 ? -1 : 1;
    }
    leave = Math.min(leave, Math.max(lo, hi));
    if (enter > leave) return null;
  }
  return enter >= 0 && enter <= 1 && leave > 0 ? { t: enter, axis, sign } : null;
}

/** Balayage continu + glissement : ne traverse pas une vitre sur une frame longue. */
export function moveCameraInTank3D(
  eye: readonly number[], delta: readonly number[], tank: CameraTank3D, radius = 6,
): Vec3 {
  const position = clampFlyEye(eye);
  let remaining = delta.map(value => Number.isFinite(value) ? value : 0) as Vec3;
  const boxes = tankCameraBoxes(tank, radius);
  // Une caméra restaurée sur une vitre est repoussée vers sa face la plus proche.
  for (const box of boxes) {
    if (!position.every((v, i) => v > box.min[i] && v < box.max[i])) continue;
    let distance = Infinity, axis = 0, boundary = 0;
    for (let i = 0; i < 3; i++) for (const edge of [box.min[i], box.max[i]]) {
      if (Math.abs(position[i] - edge) < distance) {
        distance = Math.abs(position[i] - edge); axis = i;
        boundary = edge + (edge === box.min[i] ? -1e-4 : 1e-4);
      }
    }
    position[axis] = boundary;
  }
  for (let iteration = 0; iteration < 3; iteration++) {
    let contact: ReturnType<typeof sweepBox> = null;
    for (const box of boxes) {
      const hit = sweepBox(position, remaining, box);
      if (hit && (!contact || hit.t < contact.t)) contact = hit;
    }
    const t = contact?.t ?? 1;
    for (let i = 0; i < 3; i++) position[i] += remaining[i] * t;
    if (!contact) break;
    position[contact.axis] += contact.sign * 1e-4;
    remaining = remaining.map(value => value * (1 - t)) as Vec3;
    remaining[contact.axis] = 0;
  }
  return clampFlyEye(position);
}

/** Intégration analytique de la vitesse amortie : indépendante du nombre d’images. */
export function cameraMotionStep3D(velocity: Vec3, desired: Vec3, dt: number, response = 10): { velocity: Vec3; delta: Vec3 } {
  const t = Number.isFinite(dt) ? Math.max(0, Math.min(0.05, dt)) : 0;
  const decay = Math.exp(-response * t);
  return {
    velocity: velocity.map((v, i) => desired[i] + (v - desired[i]) * decay) as Vec3,
    delta: velocity.map((v, i) => desired[i] * t + (v - desired[i]) * (1 - decay) / response) as Vec3,
  };
}

export class SwimMotion3D {
  private velocity: Vec3 = [0, 0, 0];

  reset(): void { this.velocity = [0, 0, 0]; }

  step(eye: Vec3, basis: CameraBasis3D, keys: ReadonlySet<string>, dt: number, tank: CameraTank3D): Vec3 {
    const held = (...codes: string[]) => codes.some(code => keys.has(code)) ? 1 : 0;
    const x = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
    const y = held('KeyQ') - held('KeyE');
    const z = held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown');
    const direction = basis.fwd.map((v, i) => v * z + basis.right[i] * x + (i === 1 ? y : 0));
    const norm = Math.max(1, Math.hypot(...direction));
    const speed = held('ShiftLeft', 'ShiftRight') ? 360 : 180;
    const desired = direction.map(value => value / norm * speed) as Vec3;
    const motion = cameraMotionStep3D(this.velocity, desired, dt);
    this.velocity = motion.velocity;
    const next = moveCameraInTank3D(eye, motion.delta, tank);
    for (let i = 0; i < 3; i++) {
      if (Math.abs(next[i] - eye[i]) < Math.abs(motion.delta[i]) * 0.5) this.velocity[i] = 0;
    }
    return next;
  }
}
