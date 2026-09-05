import { FLY_BOUNDS } from './camera3d';

export type PointerGestureReason3D =
  | 'pointerup'
  | 'pointercancel'
  | 'lostpointercapture'
  | 'blur'
  | 'hidden';

export interface PointerGesture3D {
  pointerId: number | null;
}

export interface PointerCaptureTarget3D {
  setPointerCapture?: (id: number) => void;
  hasPointerCapture?: (id: number) => boolean;
  releasePointerCapture?: (id: number) => void;
}

export const VIEW3_DIST_MIN = 36;
export const VIEW3_DIST_MAX = 5000;
export const VIEW3_TARGET_LIMIT = 8000;

/** Cible orbitale : assez large pour une pose nage convertie, toujours finie. */
export function clampViewTarget3(axis: number, value: number, fallback: number): number {
  const n = Number.isFinite(value) ? value : fallback;
  const min = axis === 1 ? FLY_BOUNDS.min[1] : -VIEW3_TARGET_LIMIT;
  const max = VIEW3_TARGET_LIMIT;
  return Math.min(max, Math.max(min, n));
}

export function clampViewDist3(value: number, fallback = 820): number {
  const n = Number.isFinite(value) ? value : fallback;
  return Math.min(VIEW3_DIST_MAX, Math.max(VIEW3_DIST_MIN, n));
}

export function capturePointer3D(
  target: PointerCaptureTarget3D,
  gesture: PointerGesture3D,
  pointerId: number,
): void {
  if (!Number.isFinite(pointerId)) return;
  target.setPointerCapture?.(pointerId);
  gesture.pointerId = pointerId;
}

/** Libère au plus un pointeur. Sans effet si déjà inactif. */
export function releasePointer3D(
  target: PointerCaptureTarget3D,
  gesture: PointerGesture3D,
  pointerId?: number,
): void {
  const id = pointerId ?? gesture.pointerId;
  if (id != null && target.hasPointerCapture?.(id)) {
    try { target.releasePointerCapture?.(id); } catch { /* déjà libéré */ }
  }
  if (pointerId == null || gesture.pointerId === pointerId) gesture.pointerId = null;
}

export function isTrackedPointer3D(gesture: PointerGesture3D, pointerId: number): boolean {
  return gesture.pointerId == null || gesture.pointerId === pointerId;
}

/** R2 : Espace déplace la vue ; il ne reset plus l’eau, même en keyup. */
export function spaceResetsFluid3D(
  _spaceHeld: boolean,
  _spaceUsedAsHand: boolean,
  _reason: PointerGestureReason3D | 'keyup',
): boolean {
  return false;
}

export function shouldRenderCameraWhilePaused(
  paused: boolean,
  cameraDirty: boolean,
  gpuBusy: boolean,
  hidden: boolean,
): boolean {
  return paused && cameraDirty && !gpuBusy && !hidden;
}
