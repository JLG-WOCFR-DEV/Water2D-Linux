export interface CameraBasis3D {
  eye: number[];
  fwd: number[];
  right: number[];
  up: number[];
}

export type Vec3 = [number, number, number];
const norm = (v: readonly number[]): Vec3 => {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};
const cross = (a: readonly number[], b: readonly number[]): Vec3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];

/** Garde-fou du monde, pas les parois du bassin : on peut explorer dehors. */
export const FLY_BOUNDS = {
  min: [-2800, 8, -2800] as Vec3,
  max: [2800, 2800, 2800] as Vec3,
};

export function clampFlyEye(eye: readonly number[]): Vec3 {
  const fallback = [0, 48, 90];
  return FLY_BOUNDS.min.map((min, axis) => Math.min(FLY_BOUNDS.max[axis],
    Math.max(min, Number.isFinite(eye[axis]) ? eye[axis] : fallback[axis]))) as Vec3;
}

export type CameraPointerMode3D = 'orbit' | 'pan' | null;
/** Le clic droit garde toujours la priorité sur l’outil et le mode main. */
export function cameraPointerMode3D(button: number, handMode: boolean): CameraPointerMode3D {
  if (button === 2) return 'orbit';
  if (button === 1 || handMode) return 'pan';
  return null;
}

export function camBasis(
  yaw: number, pitch: number, dist: number,
  target: readonly number[], flyEye: readonly number[] | null,
): CameraBasis3D {
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const fwd = norm([-cp * sy, sp, -cp * cy]);
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  const d = Number.isFinite(dist) ? dist : 900;
  const eye = flyEye ? [...flyEye] : [
    (target[0] ?? 0) + d * cp * sy,
    (target[1] ?? 0) - d * sp,
    (target[2] ?? 0) + d * cp * cy,
  ];
  return { eye, fwd, right, up };
}

/** Translation sans inertie conservée pour les appels historiques. */
export function flyStep(
  eye: readonly number[], basis: Pick<CameraBasis3D, 'fwd' | 'right'>,
  move: { x: number; y: number; z: number }, dt: number, speed: number,
): Vec3 {
  const t = (Number.isFinite(speed) ? speed : 0) * (Number.isFinite(dt) && dt > 0 ? dt : 0);
  return clampFlyEye([
    eye[0] + (basis.right[0] * move.x + basis.fwd[0] * move.z) * t,
    eye[1] + (basis.right[1] * move.x + move.y + basis.fwd[1] * move.z) * t,
    eye[2] + (basis.right[2] * move.x + basis.fwd[2] * move.z) * t,
  ]);
}

/** Matrice projection × vue WebGPU, colonne-major, sans allocation par frame. */
export function perspectiveViewProjection3D(
  cam: CameraBasis3D,
  aspect: number,
  tanF: number,
  view: Float32Array<ArrayBuffer>,
  projection: Float32Array<ArrayBuffer>,
  out: Float32Array<ArrayBuffer>,
): Float32Array<ArrayBuffer> {
  const e = cam.eye, r = cam.right, u = cam.up, f = cam.fwd;
  view[0] = r[0]; view[1] = u[0]; view[2] = -f[0]; view[3] = 0;
  view[4] = r[1]; view[5] = u[1]; view[6] = -f[1]; view[7] = 0;
  view[8] = r[2]; view[9] = u[2]; view[10] = -f[2]; view[11] = 0;
  view[12] = -(r[0] * e[0] + r[1] * e[1] + r[2] * e[2]);
  view[13] = -(u[0] * e[0] + u[1] * e[1] + u[2] * e[2]);
  view[14] = f[0] * e[0] + f[1] * e[1] + f[2] * e[2];
  view[15] = 1;
  const near = 5, far = 6000, scale = 1 / tanF;
  projection.fill(0);
  projection[0] = scale / Math.max(aspect, 1e-6);
  projection[5] = scale;
  projection[10] = far / (near - far);
  projection[11] = -1;
  projection[14] = far * near / (near - far);
  for (let col = 0; col < 4; col++){
    for (let row = 0; row < 4; row++){
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += projection[row + k * 4] * view[k + col * 4];
      out[col * 4 + row] = sum;
    }
  }
  return out;
}
