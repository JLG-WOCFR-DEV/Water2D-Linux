/** Column-major 4×4 matrices for WebGPU clip space (depth in [0, 1]). */
export type Mat4 = Float32Array;
export type V3 = readonly [number, number, number];

export function perspective(fovYRadians: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovYRadians / 2),
    m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = far / (near - far);
  m[11] = -1;
  m[14] = (near * far) / (near - far);
  return m;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalize = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function lookAt(eye: V3, target: V3, up: V3 = [0, 1, 0]): Mat4 {
  const z = normalize(sub(eye, target)),
    x = normalize(cross(up, z)),
    y = cross(z, x),
    m = new Float32Array(16);
  m.set([
    x[0],
    y[0],
    z[0],
    0,
    x[1],
    y[1],
    z[1],
    0,
    x[2],
    y[2],
    z[2],
    0,
    -dot(x, eye),
    -dot(y, eye),
    -dot(z, eye),
    1,
  ]);
  return m;
}

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const m = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      m[c * 4 + r] = s;
    }
  return m;
}

export function invert(a: Mat4): Mat4 {
  const m = new Float32Array(16),
    inv = new Float64Array(16);
  inv[0] =
    a[5] * a[10] * a[15] -
    a[5] * a[11] * a[14] -
    a[9] * a[6] * a[15] +
    a[9] * a[7] * a[14] +
    a[13] * a[6] * a[11] -
    a[13] * a[7] * a[10];
  inv[4] =
    -a[4] * a[10] * a[15] +
    a[4] * a[11] * a[14] +
    a[8] * a[6] * a[15] -
    a[8] * a[7] * a[14] -
    a[12] * a[6] * a[11] +
    a[12] * a[7] * a[10];
  inv[8] =
    a[4] * a[9] * a[15] -
    a[4] * a[11] * a[13] -
    a[8] * a[5] * a[15] +
    a[8] * a[7] * a[13] +
    a[12] * a[5] * a[11] -
    a[12] * a[7] * a[9];
  inv[12] =
    -a[4] * a[9] * a[14] +
    a[4] * a[10] * a[13] +
    a[8] * a[5] * a[14] -
    a[8] * a[6] * a[13] -
    a[12] * a[5] * a[10] +
    a[12] * a[6] * a[9];
  inv[1] =
    -a[1] * a[10] * a[15] +
    a[1] * a[11] * a[14] +
    a[9] * a[2] * a[15] -
    a[9] * a[3] * a[14] -
    a[13] * a[2] * a[11] +
    a[13] * a[3] * a[10];
  inv[5] =
    a[0] * a[10] * a[15] -
    a[0] * a[11] * a[14] -
    a[8] * a[2] * a[15] +
    a[8] * a[3] * a[14] +
    a[12] * a[2] * a[11] -
    a[12] * a[3] * a[10];
  inv[9] =
    -a[0] * a[9] * a[15] +
    a[0] * a[11] * a[13] +
    a[8] * a[1] * a[15] -
    a[8] * a[3] * a[13] -
    a[12] * a[1] * a[11] +
    a[12] * a[3] * a[9];
  inv[13] =
    a[0] * a[9] * a[14] -
    a[0] * a[10] * a[13] -
    a[8] * a[1] * a[14] +
    a[8] * a[2] * a[13] +
    a[12] * a[1] * a[10] -
    a[12] * a[2] * a[9];
  inv[2] =
    a[1] * a[6] * a[15] -
    a[1] * a[7] * a[14] -
    a[5] * a[2] * a[15] +
    a[5] * a[3] * a[14] +
    a[13] * a[2] * a[7] -
    a[13] * a[3] * a[6];
  inv[6] =
    -a[0] * a[6] * a[15] +
    a[0] * a[7] * a[14] +
    a[4] * a[2] * a[15] -
    a[4] * a[3] * a[14] -
    a[12] * a[2] * a[7] +
    a[12] * a[3] * a[6];
  inv[10] =
    a[0] * a[5] * a[15] -
    a[0] * a[7] * a[13] -
    a[4] * a[1] * a[15] +
    a[4] * a[3] * a[13] +
    a[12] * a[1] * a[7] -
    a[12] * a[3] * a[5];
  inv[14] =
    -a[0] * a[5] * a[14] +
    a[0] * a[6] * a[13] +
    a[4] * a[1] * a[14] -
    a[4] * a[2] * a[13] -
    a[12] * a[1] * a[6] +
    a[12] * a[2] * a[5];
  inv[3] =
    -a[1] * a[6] * a[11] +
    a[1] * a[7] * a[10] +
    a[5] * a[2] * a[11] -
    a[5] * a[3] * a[10] -
    a[9] * a[2] * a[7] +
    a[9] * a[3] * a[6];
  inv[7] =
    a[0] * a[6] * a[11] -
    a[0] * a[7] * a[10] -
    a[4] * a[2] * a[11] +
    a[4] * a[3] * a[10] +
    a[8] * a[2] * a[7] -
    a[8] * a[3] * a[6];
  inv[11] =
    -a[0] * a[5] * a[11] +
    a[0] * a[7] * a[9] +
    a[4] * a[1] * a[11] -
    a[4] * a[3] * a[9] -
    a[8] * a[1] * a[7] +
    a[8] * a[3] * a[5];
  inv[15] =
    a[0] * a[5] * a[10] -
    a[0] * a[6] * a[9] -
    a[4] * a[1] * a[10] +
    a[4] * a[2] * a[9] +
    a[8] * a[1] * a[6] -
    a[8] * a[2] * a[5];
  const det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
  if (!det) throw new Error('Singular matrix');
  for (let i = 0; i < 16; i++) m[i] = inv[i] / det;
  return m;
}

export function transformPoint(m: Mat4, p: V3): V3 {
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  return [
    (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w,
    (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w,
    (m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]) / w,
  ];
}

/** Canvas CSS pixel of a world point (y down), or null behind the camera. */
export function projectToCss(viewProj: Mat4, p: V3, width: number, height: number): [number, number] | null {
  const w = viewProj[3] * p[0] + viewProj[7] * p[1] + viewProj[11] * p[2] + viewProj[15];
  if (!(w > 1e-6)) return null;
  const x = (viewProj[0] * p[0] + viewProj[4] * p[1] + viewProj[8] * p[2] + viewProj[12]) / w;
  const y = (viewProj[1] * p[0] + viewProj[5] * p[1] + viewProj[9] * p[2] + viewProj[13]) / w;
  return [(x + 1) * 0.5 * width, (1 - y) * 0.5 * height];
}

/** No clip: closest orbit distance (metres), then the eye flies on by this much per unit of zoom-in factor. */
const NOCLIP_NEAREST = 0.02,
  NOCLIP_FLY_METRES = 0.3;
/** An OrbitCamera's state (`save`). */
export interface CameraView {
  readonly target: V3;
  readonly distance: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly nearest: number;
  readonly diving: { target: V3; distance: number; pitch: number; floorY: number } | null;
  readonly free: { target: V3; distance: number; pitch: number } | null;
}
/** Orbit camera around a target; angles in radians, distance in metres. */
export class OrbitCamera {
  constructor(
    public target: V3 = [0, 0.12, 0],
    public distance = 1.05,
    public yaw = 0.62,
    public pitch = 0.42,
    public fovY = Math.PI / 4,
  ) {}
  get eye(): V3 {
    const c = Math.cos(this.pitch);
    return [
      this.target[0] + this.distance * c * Math.sin(this.yaw),
      this.target[1] + this.distance * Math.sin(this.pitch),
      this.target[2] + this.distance * c * Math.cos(this.yaw),
    ];
  }
  /** Lowest eye height (metres): the table top plus a margin, set by the runtime; the view never goes under the table. */
  floorY = -Infinity;
  /** P6 diving: inside the tank the orbit is short and may look up through the surface. */
  private diving: { target: V3; distance: number; pitch: number; floorY: number } | null = null;
  get underwater(): boolean {
    return this.diving !== null;
  }
  /** Puts the eye under the water around `point` (metres), never below `floorY` (the tank floor), or back where it was. */
  dive(point: V3 | null, floorY = -Infinity): void {
    if (point) {
      if (!this.diving)
        this.diving = { target: this.target, distance: this.distance, pitch: this.pitch, floorY };
      this.target = point;
      this.distance = 0.12;
      this.pitch = Math.max(-0.55, this.minPitch(floorY));
    } else if (this.diving) {
      this.target = this.diving.target;
      this.distance = this.diving.distance;
      this.pitch = this.diving.pitch;
      this.diving = null;
    }
  }
  /** No clip (« Vue » menu): the eye may cross the glass, the water and the table, at any pitch; zooming in past
   * NOCLIP_NEAREST carries the target forward along the view, so the eye flies on through the tank. Turning it off
   * brings back the orbit it left. Presentation only. */
  private free: { target: V3; distance: number; pitch: number } | null = null;
  get noclip(): boolean {
    return this.free !== null;
  }
  setNoclip(on: boolean): void {
    if (on && !this.free) this.free = { target: this.target, distance: this.distance, pitch: this.pitch };
    else if (!on && this.free) {
      this.target = this.free.target;
      this.distance = this.free.distance;
      this.pitch = this.free.pitch;
      this.free = null;
    }
  }
  /** Everything that makes the view, to be put back on another camera (diving and no clip included). */
  save(): CameraView {
    const { target, distance, yaw, pitch, nearest, diving, free } = this;
    return structuredClone({ target, distance, yaw, pitch, nearest, diving, free });
  }
  restore(view: CameraView): void {
    Object.assign(this, structuredClone(view));
  }
  orbit(deltaYaw: number, deltaPitch: number): void {
    this.yaw += deltaYaw;
    if (this.free && !this.diving) {
      this.pitch = Math.min(1.45, Math.max(-1.45, this.pitch + deltaPitch));
      return;
    }
    this.pitch = Math.min(
      this.diving ? 0.6 : 1.45,
      Math.max(
        this.diving ? Math.max(-1.3, this.minPitch(this.diving.floorY)) : this.minPitch(),
        this.pitch + deltaPitch,
      ),
    );
  }
  /** Closest orbit distance (metres); A1 brings it in for a small tank framed closer than 35 cm. */
  nearest = 0.35;
  zoom(factor: number): void {
    if (this.free && !this.diving) {
      const next = this.distance * factor;
      if (factor < 1 && next < NOCLIP_NEAREST) {
        // Flying on: the eye keeps its distance to the target and both move forward along the view.
        const eye = this.eye,
          length = Math.hypot(...this.target.map((t, a) => t - eye[a])) || 1,
          step = (1 - factor) * NOCLIP_FLY_METRES;
        this.target = this.target.map((t, a) => t + ((t - eye[a]) / length) * step) as unknown as V3;
        this.distance = NOCLIP_NEAREST;
      } else this.distance = Math.min(3, next);
      return;
    }
    this.distance = this.diving
      ? Math.min(0.25, Math.max(0.04, this.distance * factor))
      : Math.min(3, Math.max(this.nearest, this.distance * factor));
    this.pitch = Math.max(this.minPitch(this.diving ? this.diving.floorY : this.floorY), this.pitch);
  }
  private minPitch(floorY = this.floorY): number {
    const above = (floorY - this.target[1]) / this.distance;
    return Math.max(-0.35, above <= -1 ? -Math.PI / 2 : Math.asin(Math.min(1, above)));
  }
  /** Vertical field of view: narrower than 4:3, it widens so that the longer side of the screen keeps the angle 4:3 has
   * across. In portrait it used to keep that angle across the narrow side: 100° from top to bottom on a phone, a tank
   * drawn out of shape, and the small ones left small at the closest distance. Under the water the wide view stays: there
   * is no stepping back. */
  fovFor(aspect: number): number {
    const minimumAspect = 4 / 3;
    if (aspect >= minimumAspect) return this.fovY;
    const across = this.diving ? aspect : Math.max(1, aspect);
    return Math.min(1.75, 2 * Math.atan((Math.tan(this.fovY / 2) * minimumAspect) / across));
  }
  matrices(aspect: number, near = 0.01, far = 20): { view: Mat4; proj: Mat4; viewProj: Mat4 } {
    const view = lookAt(this.eye, this.target),
      proj = perspective(this.fovFor(aspect), aspect, near, far);
    return { view, proj, viewProj: multiply(proj, view) };
  }
}
