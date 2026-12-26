/**
 * Contemplative mode (`feat/contemplatif`): slow, smooth panoramic camera drift around the tank.
 * Pure presentation: never modifies simulation state, starts from the current camera angle with zero jump,
 * and seamlessly re-anchors if the visitor manually moves the view.
 */
export const CONTEMPLATIVE_YAW_RAD = 0.34; // ±19.5°
export const CONTEMPLATIVE_YAW_PERIOD_S = 48;
export const CONTEMPLATIVE_PITCH_RAD = 0.055; // ±3.2°
export const CONTEMPLATIVE_PITCH_PERIOD_S = 31;
export const CONTEMPLATIVE_MIN_PITCH = 0.08;
export const CONTEMPLATIVE_MAX_PITCH = 1.38;

const TWO_PI = Math.PI * 2;
const MAX_STEP_S = 0.1;

export class ContemplativeDrift {
  private baseYaw: number;
  private basePitch: number;
  private elapsedSeconds = 0;

  constructor(yaw: number, pitch: number) {
    this.baseYaw = yaw;
    this.basePitch = pitch;
  }

  /** Re-anchors the drift to the user's new angle with zero snap. */
  reanchor(yaw: number, pitch: number): void {
    this.baseYaw = yaw;
    this.basePitch = pitch;
    this.elapsedSeconds = 0;
  }

  /** Advances the slow breathing sweep by `dtSeconds` (clamped for tab switches) and returns the camera angles. */
  step(dtSeconds: number): { readonly yaw: number; readonly pitch: number } {
    if (Number.isFinite(dtSeconds) && dtSeconds > 0) {
      this.elapsedSeconds += Math.min(dtSeconds, MAX_STEP_S);
    }
    const yaw = this.baseYaw + CONTEMPLATIVE_YAW_RAD * Math.sin((this.elapsedSeconds * TWO_PI) / CONTEMPLATIVE_YAW_PERIOD_S);
    const rawPitch =
      this.basePitch +
      CONTEMPLATIVE_PITCH_RAD * Math.sin((this.elapsedSeconds * TWO_PI) / CONTEMPLATIVE_PITCH_PERIOD_S);
    const pitch = Math.max(CONTEMPLATIVE_MIN_PITCH, Math.min(CONTEMPLATIVE_MAX_PITCH, rawPitch));
    return { yaw, pitch };
  }

  get seconds(): number {
    return this.elapsedSeconds;
  }
}
