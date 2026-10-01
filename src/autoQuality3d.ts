/** Régulation 3D : cibles 30/60, hystérésis, CF/blur réversibles. */

export type FrameBudgetProfile3D = 30 | 60;

/** Keep the requested field tier while auto reduces output pixels. Otherwise
 * crossing the 500k output threshold would promote a half-size SSFR field to
 * full size and increase its work during a requested degradation. */
export function automaticSsfrBudget3D(requestedPixels: number, configuredBudget: number, autoScale: number): number {
  return autoScale < 1 && requestedPixels > configuredBudget ? 64 : configuredBudget;
}

export const AUTO_QUALITY_DEGRADE_RATIO_3D = 0.8;
export const AUTO_QUALITY_RESTORE_RATIO_3D = 0.95;
export const AUTO_QUALITY_POOR_WINDOWS_3D = 2;
export const AUTO_QUALITY_GOOD_WINDOWS_3D = 3;
export const AUTO_QUALITY_SCALE_MIN_3D = 0.7;
export const AUTO_QUALITY_SCALE_DOWN_3D = 0.92;
export const AUTO_QUALITY_SCALE_UP_3D = 1.04;
export const AUTO_QUALITY_CF_FLOOR_3D = 2;
export const AUTO_QUALITY_BLUR_FLOOR_3D = 1;

export type AutoQualityTransition3D =
  | 'degrade-scale'
  | 'degrade-cf'
  | 'degrade-blur'
  | 'restore-blur'
  | 'restore-cf'
  | 'restore-scale';

export type AutoQualityInput3D = {
  enabled: boolean;
  fps: number;
  profile: FrameBudgetProfile3D;
  fpsCap: number;
  autoScale: number;
  cf: number;
  blur: number;
  requestedScale: number;
  requestedCf: number;
  requestedBlur: number;
  poorStreak: number;
  goodStreak: number;
};

export type AutoQualityResult3D = {
  autoScale: number;
  cf: number;
  blur: number;
  poorStreak: number;
  goodStreak: number;
  applyScale: boolean;
  transition: AutoQualityTransition3D | null;
};

/** Samples only uninterrupted, eligible time; HUD accounting remains separate. */
export class AutoQualityWindow3D {
  private generation = 0;
  private lastAt: number | null = null;
  private elapsed = 0;
  private completed = 0;
  private poorStreak = 0;
  private goodStreak = 0;

  token(): number { return this.generation; }

  invalidate(): void {
    this.generation += 1;
    this.lastAt = null;
    this.elapsed = 0;
    this.completed = 0;
    this.poorStreak = 0;
    this.goodStreak = 0;
  }

  frameCompleted(token: number): void {
    if (token === this.generation) this.completed += 1;
  }

  sample(now: number, eligible: boolean, input: Omit<AutoQualityInput3D, 'fps' | 'poorStreak' | 'goodStreak'>): AutoQualityResult3D | null {
    if (!eligible || !input.enabled) {
      if (this.lastAt !== null || this.completed || this.poorStreak || this.goodStreak) this.invalidate();
      return null;
    }
    if (this.lastAt === null) {
      this.lastAt = now;
      return null;
    }
    this.elapsed += Math.max(0, now - this.lastAt);
    this.lastAt = now;
    if (this.elapsed < 500) return null;
    const fps = Math.round(1000 * this.completed / this.elapsed);
    this.elapsed = 0;
    this.completed = 0;
    const result = stepAutoQuality3D({ ...input, fps, poorStreak: this.poorStreak, goodStreak: this.goodStreak });
    this.poorStreak = result.poorStreak;
    this.goodStreak = result.goodStreak;
    return result;
  }
}

export function frameBudgetProfile3D(input: {
  softwareAdapter: boolean;
  fpsCap: number;
}): FrameBudgetProfile3D {
  if (input.softwareAdapter) return 30;
  if (Number.isFinite(input.fpsCap) && input.fpsCap > 0 && input.fpsCap < 45) return 30;
  return 60;
}

export function frameBudgetTarget3D(profile: FrameBudgetProfile3D, fpsCap: number): number {
  const cap = Number.isFinite(fpsCap) && fpsCap > 0 ? fpsCap : profile;
  return Math.min(profile, cap);
}

function clampScale(value: number, requested: number): number {
  const hi = Math.min(1, Math.max(AUTO_QUALITY_SCALE_MIN_3D, requested));
  if (!Number.isFinite(value)) return hi;
  return Math.min(hi, Math.max(AUTO_QUALITY_SCALE_MIN_3D, value));
}

/** Un levier par fenêtre de 500 ms. Jamais de population ni de dt. */
export function stepAutoQuality3D(input: AutoQualityInput3D): AutoQualityResult3D {
  const requestedScale = clampScale(input.requestedScale, 1);
  const requestedCf = Math.max(0, input.requestedCf | 0);
  const requestedBlur = Math.max(0, input.requestedBlur | 0);
  let autoScale = clampScale(input.autoScale, requestedScale);
  let cf = Math.max(0, input.cf | 0);
  let blur = Math.max(0, input.blur | 0);
  const hold: AutoQualityResult3D = {
    autoScale, cf, blur,
    poorStreak: 0, goodStreak: 0,
    applyScale: false, transition: null,
  };
  if (!input.enabled || !Number.isFinite(input.fps) || input.fps < 0) return hold;

  const target = frameBudgetTarget3D(input.profile, input.fpsCap);
  const degradeBelow = target * AUTO_QUALITY_DEGRADE_RATIO_3D;
  const restoreAbove = target * AUTO_QUALITY_RESTORE_RATIO_3D;
  let poorStreak = Math.max(0, input.poorStreak | 0);
  let goodStreak = Math.max(0, input.goodStreak | 0);
  if (input.fps < degradeBelow) {
    poorStreak += 1;
    goodStreak = 0;
  } else if (input.fps > restoreAbove) {
    goodStreak += 1;
    poorStreak = 0;
  } else {
    poorStreak = 0;
    goodStreak = 0;
  }

  const result = (patch: Partial<AutoQualityResult3D>): AutoQualityResult3D => ({
    autoScale, cf, blur, poorStreak, goodStreak, applyScale: false, transition: null, ...patch,
  });

  if (poorStreak >= AUTO_QUALITY_POOR_WINDOWS_3D) {
    if (autoScale > AUTO_QUALITY_SCALE_MIN_3D + 1e-4) {
      autoScale = clampScale(autoScale * AUTO_QUALITY_SCALE_DOWN_3D, requestedScale);
      return result({ autoScale, applyScale: true, transition: 'degrade-scale', poorStreak: 0 });
    }
    if (cf > AUTO_QUALITY_CF_FLOOR_3D) {
      cf = Math.max(AUTO_QUALITY_CF_FLOOR_3D, cf - 1);
      return result({ cf, transition: 'degrade-cf', poorStreak: 0 });
    }
    if (blur > AUTO_QUALITY_BLUR_FLOOR_3D) {
      blur = Math.max(AUTO_QUALITY_BLUR_FLOOR_3D, blur - 1);
      return result({ blur, transition: 'degrade-blur', poorStreak: 0 });
    }
  }

  if (goodStreak >= AUTO_QUALITY_GOOD_WINDOWS_3D) {
    if (blur < requestedBlur) {
      blur += 1;
      return result({ blur, transition: 'restore-blur', goodStreak: 0 });
    }
    if (cf < requestedCf) {
      cf += 1;
      return result({ cf, transition: 'restore-cf', goodStreak: 0 });
    }
    if (autoScale < requestedScale - 1e-4) {
      autoScale = clampScale(autoScale * AUTO_QUALITY_SCALE_UP_3D, requestedScale);
      return result({ autoScale, applyScale: true, transition: 'restore-scale', goodStreak: 0 });
    }
  }

  return result({});
}
