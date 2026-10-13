import type { CameraBasis3D } from '../../camera3d';

export type Point3 = [number, number, number];
export interface Ray3 { eye: Point3; direction: Point3 }
const finite3 = (point: readonly number[]) => point.length === 3 && point.every(Number.isFinite);

export function cameraRay(camera: CameraBasis3D, x: number, y: number, width: number, height: number): Ray3 {
  const tan = Math.tan(50 * Math.PI / 360), aspect = width / height;
  const px = (2 * x / width - 1) * tan * aspect, py = (1 - 2 * y / height) * tan;
  const direction = camera.fwd.map((value, axis) => value + camera.right[axis] * px + camera.up[axis] * py);
  const length = Math.hypot(...direction);
  return { eye: [...camera.eye] as Point3, direction: direction.map(value => value / length) as Point3 };
}

/** Screen-space guide for a radial field, using the preview camera's 50° FOV. */
export function projectRadialField(camera: CameraBasis3D, center: Point3, radius: number,
  width: number, height: number): { x: number; y: number; radius: number } | null {
  if (!finite3(center) || !Number.isFinite(radius) || radius <= 0 || width <= 0 || height <= 0) return null;
  const relative = center.map((value, axis) => value - camera.eye[axis]);
  const dot = (axis: readonly number[]) => relative.reduce((sum, value, index) => sum + value * axis[index], 0);
  const depth = dot(camera.fwd), tan = Math.tan(50 * Math.PI / 360);
  if (!Number.isFinite(depth) || depth <= radius) return null;
  return { x: width * (0.5 + dot(camera.right) / (2 * depth * tan * width / height)),
    y: height * (0.5 - dot(camera.up) / (2 * depth * tan)),
    radius: height * radius / (2 * depth * tan) };
}

/** Fit the vessel frame envelope with perspective depth, rather than only scaling by aspect. */
export function waterCameraDistance(camera: Pick<CameraBasis3D, 'fwd' | 'right' | 'up'>, aspect: number): number {
  const tan = Math.tan(50 * Math.PI / 360); let distance = 780;
  for (const x of [-250, 250]) for (const y of [-10, 325]) for (const z of [-250, 250]) {
    const relative = [x, y - 115, z];
    const project = (axis: readonly number[]) => relative.reduce((sum, value, index) => sum + value * axis[index], 0);
    const depth = project(camera.fwd);
    distance = Math.max(distance, Math.abs(project(camera.right)) / (tan * aspect * 0.9) - depth,
      Math.abs(project(camera.up)) / (tan * 0.86) - depth);
  }
  return distance;
}

export function intersectPlane(ray: Ray3, point: readonly number[], normal: readonly number[]): Point3 | null {
  if (![ray.eye, ray.direction, point, normal].every(finite3)) return null;
  const denominator = ray.direction.reduce((sum, value, axis) => sum + value * normal[axis], 0);
  if (Math.abs(denominator) < 1e-8) return null;
  const distance = point.reduce((sum, value, axis) => sum + (value - ray.eye[axis]) * normal[axis], 0) / denominator;
  if (distance < 0 || !Number.isFinite(distance)) return null;
  return ray.eye.map((value, axis) => value + distance * ray.direction[axis]) as Point3;
}

/** Legacy positions, explicitly 0.01 m/unit; gesture time never changes the physics step. */
export class ThrowGesture {
  private samples: { point: Point3; ms: number }[] = [];
  add(point: Point3, ms: number): void {
    if (!finite3(point) || !Number.isFinite(ms) || ms < (this.samples.at(-1)?.ms ?? -Infinity)) return;
    if (this.samples.at(-1)?.ms === ms) this.samples.pop();
    this.samples.push({ point: [...point], ms });
    while (this.samples.length > 2 && this.samples[1].ms < ms - 100) this.samples.shift();
  }
  velocity(releaseMs: number): Point3 {
    const last = this.samples.at(-1);
    if (!last || !Number.isFinite(releaseMs) || releaseMs < last.ms || releaseMs - last.ms > 80) return [0, 0, 0];
    const first = this.samples.find(sample => sample.ms >= last.ms - 100);
    if (!first || last.ms - first.ms < 8) return [0, 0, 0];
    const velocity = last.point.map((value, axis) => (value - first.point[axis]) * 1000 / (last.ms - first.ms));
    const scale = Math.min(1, 650 / Math.max(Math.hypot(...velocity), 1));
    return velocity.map(value => value * scale) as Point3;
  }
}

export function waveCompression(seconds: number, amplitudePercent: number, frequencyHz: number): number {
  if (![seconds, amplitudePercent, frequencyHz].every(Number.isFinite) || seconds < 0) throw Error('Invalid wave drive');
  const amplitude = Math.min(20, Math.max(0, amplitudePercent)), frequency = Math.min(1, Math.max(0.1, frequencyHz));
  return amplitude * (1 - Math.cos(2 * Math.PI * frequency * seconds)) / 2;
}

/** Future spill recipes separate the collision vessel from the simulation domain. No v1 contract change. */
export const WATER_WORLD_RECIPE = Object.freeze({
  legacyMetresPerWorldUnit: 0.01,
  vessel: Object.freeze({ min: [-220, 0, -220] as const, max: [220, 300, 220] as const }),
  spillWorld: Object.freeze({ min: [-500, -200, -500] as const, max: [500, 500, 500] as const }),
});
