import { parseSceneDocument, type ParseSceneOptions, type SceneMode } from '../../sceneDocument';
import { camBasis, clampFlyEye } from '../../camera3d';
import { refusal, success, type Aabb, type Result, type Vec3 } from '../contracts/common';
import type { Camera } from '../contracts/scene';
import type { OrthographicCameraV2 } from './types';

/** The historical 2D tank is a fraction of its canvas, while objects use canvas world units. */
export interface LegacySpatialCalibration {
  readonly metresPerWorldUnit: number;
  /** Historical Sim.W/Sim.H at the time the scene was saved; required for 2D. */
  readonly viewportWorldUnits?: { readonly width: number; readonly height: number };
}
export interface LegacySpatialItem {
  readonly id: string;
  readonly kind: 'ball' | 'duck' | 'rock' | 'light';
  readonly positionMetres: Vec3;
  readonly radiusMetres: number | null;
  /** The historical light aim is a world position, not a direction. */
  readonly aimMetres: Vec3 | null;
}
export interface LegacySpatialScene {
  readonly id: string;
  readonly mode: SceneMode;
  readonly tankBounds: Aabb;
  readonly items: readonly LegacySpatialItem[];
  readonly camera: OrthographicCameraV2 | Camera | null;
  readonly legacyMetresPerWorldUnit: number;
  readonly migratedFromUnversioned: boolean;
}

const finitePositive = (value: unknown): value is number => typeof value === 'number'
  && Number.isFinite(value) && value > 0;
const validVec = (value: readonly number[]): boolean => value.every(Number.isFinite);

/** The columns of the legacy view basis are local +X, +Y and +Z. */
function legacyCameraOrientation(right: readonly number[], up: readonly number[],
  forward: readonly number[]): readonly [number, number, number, number] | null {
  const back = forward.map(value => -value);
  if (![right, up, back].every(axis => validVec(axis) && Math.abs(Math.hypot(...axis) - 1) < 1e-8)) return null;
  const [m00, m10, m20] = right, [m01, m11, m21] = up, [m02, m12, m22] = back;
  const trace = m00 + m11 + m22;
  let x: number, y: number, z: number, w: number;
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s; w = s / 4;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    x = s / 4; y = (m01 + m10) / s; z = (m02 + m20) / s; w = (m21 - m12) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    x = (m01 + m10) / s; y = s / 4; z = (m12 + m21) / s; w = (m02 - m20) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    x = (m02 + m20) / s; y = (m12 + m21) / s; z = s / 4; w = (m10 - m01) / s;
  }
  const length = Math.hypot(x, y, z, w);
  if (!Number.isFinite(length) || length < 1e-8) return null;
  const sign = w < 0 ? -1 : 1;
  return [sign * x / length, sign * y / length, sign * z / length, sign * w / length];
}

/**
 * Calibrates historical geometry and the saved camera. Mass, water fill, gravity and
 * photometry have separate semantics and must not be invented by this adapter.
 * The source text is parsed read-only and no current/legacy save is rewritten.
 */
export function calibrateLegacySceneSpatial(text: string,
  calibration: LegacySpatialCalibration, options: ParseSceneOptions = {}): Result<LegacySpatialScene> {
  if (!finitePositive(calibration?.metresPerWorldUnit)
    || !Number.isFinite(Math.fround(calibration.metresPerWorldUnit))) {
    return refusal('invalid-input', 'Explicit representable metres-per-world-unit scale required');
  }
  const parsed = parseSceneDocument(text, options);
  if (!parsed.ok) return refusal('invalid-input', `Legacy scene ${parsed.code}: ${parsed.message}`);
  const scene = parsed.document;
  const scale = calibration.metresPerWorldUnit;
  const viewport = calibration.viewportWorldUnits;
  if (scene.mode === '2d' && (!viewport || !finitePositive(viewport.width)
    || !finitePositive(viewport.height))) {
    return refusal('invalid-input', 'Historical 2D canvas world width and height are required');
  }
  const toMetres = (position: readonly number[]): Vec3 => scene.mode === '2d'
    ? [position[0] * scale, (viewport!.height - position[1]) * scale, 0]
    : [position[0] * scale, position[1] * scale, position[2] * scale];
  let tankBounds: Aabb;
  if (scene.tank.kind === '2d') {
    const width = viewport!.width, height = viewport!.height;
    // Exact historical Sim.applyTank() rule, including minimum dimensions and edge clips.
    const tankWidth = Math.max(140, width * scene.tank.width);
    const tankHeight = Math.max(100, height * scene.tank.height);
    const center = width * scene.tank.centerX;
    const floor = height * 0.93;
    const left = Math.max(6, center - tankWidth / 2);
    const right = Math.min(width - 6, center + tankWidth / 2);
    const top = Math.max(30, floor - tankHeight);
    tankBounds = { min: [left * scale, (height - floor) * scale, 0],
      max: [right * scale, (height - top) * scale, 0] };
  } else {
    tankBounds = { min: toMetres(scene.tank.min), max: toMetres(scene.tank.max) };
  }
  if (!validVec(tankBounds.min) || !validVec(tankBounds.max)
    || !(tankBounds.min[0] < tankBounds.max[0] && tankBounds.min[1] < tankBounds.max[1])
    || (scene.mode !== '2d' && !(tankBounds.min[2] < tankBounds.max[2]))) {
    return refusal('invalid-input', 'Historical tank has invalid calibrated bounds');
  }
  let camera: OrthographicCameraV2 | Camera | null = null;
  if (scene.mode === '2d') {
    const view = scene.camera?.kind === '2d' ? scene.camera
      : { zoom: 1, cx: 0, cy: 0, panX: 0, panY: 0 };
    if (!finitePositive(view.zoom)) return refusal('invalid-input', 'Historical 2D camera zoom must be positive');
    const centerScreen = [viewport!.width / 2, viewport!.height / 2];
    const centerWorld = [(centerScreen[0] - view.cx - view.panX) / view.zoom + view.cx,
      (centerScreen[1] - view.cy - view.panY) / view.zoom + view.cy];
    const centerMetres = toMetres(centerWorld);
    const verticalSpanMetres = viewport!.height * scale / view.zoom;
    if (!validVec(centerMetres) || !finitePositive(verticalSpanMetres)
      || !finitePositive(Math.fround(verticalSpanMetres))) {
      return refusal('invalid-input', 'Historical 2D camera exceeds SI representable range');
    }
    camera = Object.freeze({ id: 'legacy-camera', projection: 'orthographic-xy',
      centerMetres: Object.freeze(centerMetres), verticalSpanMetres });
  } else if (scene.camera?.kind === '3d') {
    const view = scene.camera;
    const basis = camBasis(view.yaw, view.pitch, view.dist,
      [view.tx, view.ty, view.tz], view.fly ? clampFlyEye([view.fx, view.fy, view.fz]) : null);
    const orientation = legacyCameraOrientation(basis.right, basis.up, basis.fwd);
    const position: Vec3 = [basis.eye[0] * scale, basis.eye[1] * scale, basis.eye[2] * scale];
    if (!orientation || !validVec(position) || !validVec(orientation)
      || !Number.isFinite(Math.fround(5 * scale)) || !Number.isFinite(Math.fround(6000 * scale))) {
      return refusal('invalid-input', 'Historical 3D camera cannot be represented in SI');
    }
    camera = Object.freeze({ id: 'legacy-camera', position: Object.freeze(position),
      orientation: Object.freeze(orientation), verticalFovRadians: 50 * Math.PI / 180,
      nearMetres: 5 * scale, farMetres: 6000 * scale });
  }
  const items: LegacySpatialItem[] = [];
  for (const object of scene.objects) {
    const positionMetres = toMetres(object.position);
    const radiusMetres = object.kind === 'light' ? null : object.radius * scale;
    const aimMetres = object.kind === 'light' ? toMetres(object.aim) : null;
    if (!validVec(positionMetres) || radiusMetres !== null && !finitePositive(radiusMetres)
      || aimMetres !== null && !validVec(aimMetres)) {
      return refusal('invalid-input', `Historical object ${object.id} has invalid calibrated geometry`);
    }
    items.push(Object.freeze({ id: object.id, kind: object.kind,
      positionMetres: Object.freeze(positionMetres), radiusMetres,
      aimMetres: aimMetres && Object.freeze(aimMetres) }));
  }
  return success(Object.freeze({ id: scene.id, mode: scene.mode,
    tankBounds: Object.freeze({ min: Object.freeze(tankBounds.min), max: Object.freeze(tankBounds.max) }),
    items: Object.freeze(items), camera, legacyMetresPerWorldUnit: scale,
    migratedFromUnversioned: parsed.migrated }));
}
