import { describe, expect, it } from 'vitest';
import {
  VISUAL_REPEATABILITY_LIMITS,
  analyzeRealismArtifactMasks,
  analyzeRgba,
  analyzeTemporalRgba,
  chooseVisualMedoid,
  compareRgba,
  deriveVisualThresholds,
  evaluateVisualComparison,
  summarizeMetricRepeatability,
} from '../scripts/visualRegressionCore.mjs';

const image = (values: number[]) => new Uint8Array(values);
const black = image([0, 0, 0, 255, 0, 0, 0, 255]);
const white = image([255, 255, 255, 255, 255, 255, 255, 255]);
const grey = image([120, 120, 120, 255, 120, 120, 120, 255]);

describe('régression visuelle SSFR', () => {
  it('mesure une identité exacte et une différence franche', () => {
    expect(compareRgba(black, black)).toEqual({
      normalizedRmse: 0,
      meanAbsoluteError: 0,
      changedPixelRatio: 0,
      globalSsim: 1,
      histogramDistance: 0,
    });
    expect(compareRgba(black, white)).toMatchObject({
      normalizedRmse: 1,
      meanAbsoluteError: 1,
      changedPixelRatio: 1,
    });
    expect(compareRgba(black, white).globalSsim).toBeLessThan(0.01);
    expect(analyzeRgba(white)).toMatchObject({ nonBlackPct: 100, meanLuma: 1 });
  });

  it('choisit le médoïde plutôt qu’un échantillon aberrant', () => {
    const almostGrey = image([121, 120, 120, 255, 119, 120, 120, 255]);
    expect(chooseVisualMedoid([grey, almostGrey, white]).index).not.toBe(2);
  });

  it('dérive une enveloppe bornée et rejette une régression hors bruit', () => {
    const small = compareRgba(grey, image([122, 120, 120, 255, 118, 120, 120, 255]));
    const calibration = deriveVisualThresholds([small, small]);
    expect(calibration.calibrationPassed).toBe(true);
    expect(evaluateVisualComparison(small, calibration.thresholds).passed).toBe(true);
    expect(evaluateVisualComparison(compareRgba(grey, white), calibration.thresholds).passed).toBe(false);
  });

  it('refuse de calibrer une baseline intrinsèquement instable', () => {
    const calibration = deriveVisualThresholds([compareRgba(black, white)]);
    expect(calibration.calibrationPassed).toBe(false);
    expect(calibration.thresholds.maximumNormalizedRmse).toBeLessThanOrEqual(
      VISUAL_REPEATABILITY_LIMITS.maximumNormalizedRmse,
    );
    expect(calibration.thresholds.maximumMeanAbsoluteError).toBeLessThanOrEqual(
      VISUAL_REPEATABILITY_LIMITS.maximumMeanAbsoluteError,
    );
    expect(calibration.thresholds.maximumChangedPixelRatio).toBeLessThanOrEqual(
      VISUAL_REPEATABILITY_LIMITS.maximumChangedPixelRatio,
    );
    expect(calibration.thresholds.minimumGlobalSsim).toBeGreaterThanOrEqual(
      VISUAL_REPEATABILITY_LIMITS.minimumGlobalSsim,
    );
    expect(calibration.thresholds.maximumHistogramDistance).toBeLessThanOrEqual(
      VISUAL_REPEATABILITY_LIMITS.maximumHistogramDistance,
    );
  });

  it('mesure les nappes, écumes, chevauchements et trous depuis les masques SSFR', () => {
    const mask = (...values: number[]) => image(values.flatMap(value => [value, value, value, 255]));
    const metrics = analyzeRealismArtifactMasks({
      width: 3,
      height: 3,
      waterMask: mask(
        0, 255, 0,
        255, 0, 255,
        0, 255, 0,
      ),
      wallSheetMask: mask(
        0, 255, 0,
        0, 0, 0,
        0, 255, 0,
      ),
      foamCompositeMask: mask(
        0, 255, 0,
        0, 0, 0,
        0, 0, 0,
      ),
      opaqueOverlapMask: mask(
        0, 0, 0,
        255, 0, 0,
        0, 0, 0,
      ),
    });
    expect(metrics).toMatchObject({
      waterPixels: 4,
      wallSheetPixels: 2,
      wallSheetRatio: 0.5,
      overbrightFoamPixels: 1,
      overbrightFoamRatio: 0.25,
      opaqueOverlapPixels: 1,
      silhouetteHolePixels: 1,
      silhouetteHoleRatio: 0.2,
    });
  });

  it('résume une séquence temporelle et la répétabilité des métriques V25', () => {
    const frame1 = image([0, 0, 0, 255, 0, 0, 0, 255]);
    const frame2 = image([32, 32, 32, 255, 0, 0, 0, 255]);
    const frame3 = image([64, 64, 64, 255, 0, 0, 0, 255]);
    expect(analyzeTemporalRgba([frame1, frame2, frame3])).toMatchObject({
      frameCount: 3,
      pairCount: 2,
      changedPixelRatio: 0.5,
      changedPixelRatioP95: 0.5,
    });
    expect(summarizeMetricRepeatability(
      [{ wallSheetRatio: 0.1 }, { wallSheetRatio: 0.1 }, { wallSheetRatio: 0.1 }],
      ['wallSheetRatio'],
    ).wallSheetRatio).toMatchObject({ count: 3, cvPct: 0, variationPct: 0, stable: true });
    expect(summarizeMetricRepeatability(
      [{ rare: 0.001 }, { rare: 0.003 }, { rare: 0.002 }],
      ['rare'],
      5,
      { rare: 0.1 },
    ).rare).toMatchObject({ normalizationFloor: 0.1, variationPct: 0.816497, stable: true });
  });
});
