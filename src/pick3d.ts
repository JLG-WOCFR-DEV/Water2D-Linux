import { SURFBOARD_TYPE } from './floatingBodies3d';
import { raySphere } from './gizmo';
import { normalizeQuaternion, qRotate } from './shapeMatch';

export const PICK_MIN_PIXELS = 12;
export const PICK_FOV_DEG = 50;
export const PICK_LIGHT_RADIUS = 14;

/** Vitre et nappe : pas des occludeurs de picking. Les corps/rochers opaques, si. */
export const PICK_GLASS_OCCLUDES = false;
export const PICK_WATER_OCCLUDES = false;
/** Nager ne teste pas les canards : un flotteur ne devient pas un mur. */
export const CAMERA_COLLIDES_WITH_BODIES = false;

/**
 * L’onde de nappe suit un clic dans le vide, pas une saisie d’objet, et jamais en pause.
 */
export function pointerMayDisturbHeightfield3D(input: {
  paused: boolean;
  tool: string;
  button: number;
  shiftKey: boolean;
  hitPickable: boolean;
}): boolean {
  return !input.paused && input.tool === 'interact' && input.button === 0 && !input.shiftKey && !input.hitPickable;
}

export type PickKind3D = 'body' | 'rock' | 'tap' | 'light';
export type PickVia3D = 'mesh' | 'sphere' | 'padded-sphere';

export type PickHit3D = {
  kind: PickKind3D;
  index: number;
  t: number;
  via: PickVia3D;
};

export type PickBody3D = {
  type: number;
  x: number;
  y: number;
  z: number;
  r: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
};

export type PickPoint3D = {
  x: number;
  y: number;
  z: number;
  radius?: number;
};

export type PickSceneInput3D = {
  eye: readonly number[];
  rd: readonly number[];
  bodies?: readonly PickBody3D[];
  rocks?: readonly PickPoint3D[];
  lights?: readonly PickPoint3D[];
  tapAnchor?: readonly number[] | null;
  viewportHeight?: number;
  minPickPixels?: number;
  fovDeg?: number;
  pickDuckMesh?: (localEye: number[], localRay: number[], radius: number) => number;
  pickSurfboardMesh?: PickSceneInput3D['pickDuckMesh'];
  pickTapMesh?: (eye: readonly number[], rd: readonly number[], anchor: ArrayLike<number>) => number;
};

/**
 * Rayon monde minimal pour qu’un objet distant fasse au moins `minPixels` à l’écran.
 * Formule inverse de la projection perspective (fov vertical).
 */
export function pickRadiusForScreen(
  radiusWorld: number,
  depth: number,
  viewportHeight: number,
  minPixels = PICK_MIN_PIXELS,
  fovDeg = PICK_FOV_DEG,
): number {
  const r = Number.isFinite(radiusWorld) && radiusWorld > 0 ? radiusWorld : 0;
  const d = Number.isFinite(depth) && depth > 1 ? depth : 1;
  const h = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 1;
  const pixels = Number.isFinite(minPixels) && minPixels > 0 ? minPixels : PICK_MIN_PIXELS;
  const tanF = Math.tan((fovDeg * Math.PI) / 360);
  const minWorld = pixels * d * tanF / (h * 0.5);
  return Math.max(r, minWorld);
}

export function pickScene3D(input: PickSceneInput3D): PickHit3D | null {
  const eye = input.eye;
  const raw = input.rd;
  if (!raw.every(Number.isFinite) || !eye.every(Number.isFinite)) return null;
  const len = Math.hypot(raw[0] ?? 0, raw[1] ?? 0, raw[2] ?? 0);
  if (!(len > 1e-12)) return null;
  const rd = [(raw[0] ?? 0) / len, (raw[1] ?? 0) / len, (raw[2] ?? 0) / len];
  let best: PickHit3D | null = null;
  const height = input.viewportHeight ?? 720;
  const minPx = input.minPickPixels ?? PICK_MIN_PIXELS;
  const fov = input.fovDeg ?? PICK_FOV_DEG;

  const consider = (hit: PickHit3D | null) => {
    if (!hit || !(hit.t > 0)) return;
    if (!best || hit.t < best.t) best = hit;
  };

  for (const [index, light] of (input.lights ?? []).entries()) {
    consider(hitSphere(eye, rd, light.x, light.y, light.z, light.radius ?? PICK_LIGHT_RADIUS, height, minPx, fov, {
      kind: 'light', index,
    }));
  }
  for (const [index, body] of (input.bodies ?? []).entries()) {
    consider(hitBody(eye, rd, body, index, height, minPx, fov, input.pickDuckMesh, input.pickSurfboardMesh));
  }
  for (const [index, rock] of (input.rocks ?? []).entries()) {
    consider(hitSphere(eye, rd, rock.x, rock.y, rock.z, rock.radius ?? 20, height, minPx, fov, {
      kind: 'rock', index,
    }));
  }
  if (input.tapAnchor && input.pickTapMesh) {
    const t = input.pickTapMesh(eye, rd, input.tapAnchor);
    if (t > 0) consider({ kind: 'tap', index: 0, t, via: 'mesh' });
  }
  return best;
}

function hitBody(
  eye: readonly number[],
  rd: readonly number[],
  body: PickBody3D,
  index: number,
  height: number,
  minPx: number,
  fov: number,
  pickDuckMesh?: PickSceneInput3D['pickDuckMesh'],
  pickSurfboardMesh?: PickSceneInput3D['pickSurfboardMesh'],
): PickHit3D | null {
  const sphere = hitSphere(eye, rd, body.x, body.y, body.z, body.r, height, minPx, fov, {
    kind: 'body', index,
  });
  const board = body.type === SURFBOARD_TYPE;
  const pickMesh = board ? pickSurfboardMesh : body.type === 1 ? pickDuckMesh : undefined;
  if (!pickMesh) return board ? null : sphere;
  const q = normalizeQuaternion([-body.qx, -body.qy, -body.qz, body.qw]);
  const localEye = qRotate(q, [eye[0] - body.x, eye[1] - body.y, eye[2] - body.z]);
  const localRay = qRotate(q, [rd[0], rd[1], rd[2]]);
  const meshT = pickMesh(localEye, localRay, body.r);
  if (meshT > 0) return { kind: 'body', index, t: meshT, via: 'mesh' };
  return board ? null : sphere;
}

function hitSphere(
  eye: readonly number[],
  rd: readonly number[],
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  minPx: number,
  fov: number,
  id: { kind: PickKind3D; index: number },
): PickHit3D | null {
  const dx = x - (eye[0] ?? 0);
  const dy = y - (eye[1] ?? 0);
  const dz = z - (eye[2] ?? 0);
  const depth = Math.hypot(dx, dy, dz);
  const padded = pickRadiusForScreen(radius, depth, height, minPx, fov);
  const t = raySphere(eye, rd, x, y, z, padded);
  if (!(t > 0)) return null;
  return { ...id, t, via: padded > radius + 1e-9 ? 'padded-sphere' : 'sphere' };
}
