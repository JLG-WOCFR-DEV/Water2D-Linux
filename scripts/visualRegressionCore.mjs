const round = value => Number.isFinite(value) ? +value.toFixed(6) : null;

export const VISUAL_SAMPLE_WIDTH = 320;
export const VISUAL_CHANGED_CHANNEL_THRESHOLD = 16;

export const VISUAL_REPEATABILITY_LIMITS = Object.freeze({
  maximumNormalizedRmse: 0.08,
  maximumMeanAbsoluteError: 0.05,
  maximumChangedPixelRatio: 0.4,
  minimumGlobalSsim: 0.85,
  maximumHistogramDistance: 0.1,
});

const assertComparable = (reference, candidate) => {
  if (!reference || !candidate || reference.length !== candidate.length || reference.length % 4 !== 0) {
    throw new Error('images RGBA absentes ou de dimensions différentes');
  }
};

const luma = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

export function analyzeRgba(pixels) {
  if (!pixels || pixels.length === 0 || pixels.length % 4 !== 0) {
    throw new Error('image RGBA invalide');
  }
  const count = pixels.length / 4;
  let nonBlack = 0;
  let lumaSum = 0;
  let lumaSqSum = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const value = luma(pixels[i], pixels[i + 1], pixels[i + 2]);
    if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 24) nonBlack += 1;
    lumaSum += value;
    lumaSqSum += value * value;
  }
  const mean = lumaSum / count;
  return {
    pixelCount: count,
    nonBlackPct: round(nonBlack / count * 100),
    meanLuma: round(mean),
    lumaStddev: round(Math.sqrt(Math.max(0, lumaSqSum / count - mean * mean))),
  };
}

export function compareRgba(reference, candidate, changedThreshold = VISUAL_CHANGED_CHANNEL_THRESHOLD) {
  assertComparable(reference, candidate);
  const count = reference.length / 4;
  const histogramA = Array.from({ length: 3 }, () => new Uint32Array(16));
  const histogramB = Array.from({ length: 3 }, () => new Uint32Array(16));
  let squared = 0;
  let absolute = 0;
  let changed = 0;
  let meanA = 0;
  let meanB = 0;
  let squareA = 0;
  let squareB = 0;
  let product = 0;
  for (let i = 0; i < reference.length; i += 4) {
    let largest = 0;
    for (let channel = 0; channel < 3; channel++) {
      const a = reference[i + channel];
      const b = candidate[i + channel];
      const delta = Math.abs(a - b);
      squared += delta * delta;
      absolute += delta;
      largest = Math.max(largest, delta);
      histogramA[channel][Math.min(15, a >> 4)] += 1;
      histogramB[channel][Math.min(15, b >> 4)] += 1;
    }
    if (largest > changedThreshold) changed += 1;
    const ya = luma(reference[i], reference[i + 1], reference[i + 2]);
    const yb = luma(candidate[i], candidate[i + 1], candidate[i + 2]);
    meanA += ya;
    meanB += yb;
    squareA += ya * ya;
    squareB += yb * yb;
    product += ya * yb;
  }
  meanA /= count;
  meanB /= count;
  const varianceA = Math.max(0, squareA / count - meanA * meanA);
  const varianceB = Math.max(0, squareB / count - meanB * meanB);
  const covariance = product / count - meanA * meanB;
  const c1 = 0.01 ** 2;
  const c2 = 0.03 ** 2;
  const globalSsim = ((2 * meanA * meanB + c1) * (2 * covariance + c2))
    / ((meanA * meanA + meanB * meanB + c1) * (varianceA + varianceB + c2));
  let histogramDistance = 0;
  for (let channel = 0; channel < 3; channel++) {
    for (let bin = 0; bin < 16; bin++) {
      histogramDistance += Math.abs(histogramA[channel][bin] - histogramB[channel][bin]) / count;
    }
  }
  return {
    normalizedRmse: round(Math.sqrt(squared / (count * 3)) / 255),
    meanAbsoluteError: round(absolute / (count * 3 * 255)),
    changedPixelRatio: round(changed / count),
    globalSsim: round(Math.max(-1, Math.min(1, globalSsim))),
    histogramDistance: round(histogramDistance / 6),
  };
}

const comparisonScore = metrics => (
  metrics.normalizedRmse
  + metrics.meanAbsoluteError
  + (1 - metrics.globalSsim) * 0.25
  + metrics.histogramDistance
);

export function chooseVisualMedoid(samples) {
  if (!Array.isArray(samples) || samples.length < 1) throw new Error('captures absentes');
  if (samples.length === 1) return { index: 0, scores: [0] };
  const scores = samples.map((sample, index) => samples.reduce((sum, other, otherIndex) => (
    index === otherIndex ? sum : sum + comparisonScore(compareRgba(sample, other))
  ), 0));
  const index = scores.reduce((best, score, candidate) => score < scores[best] ? candidate : best, 0);
  return { index, scores: scores.map(round) };
}

const maximum = (metrics, key) => Math.max(0, ...metrics.map(value => value[key]));
const minimum = (metrics, key) => Math.min(1, ...metrics.map(value => value[key]));

export function deriveVisualThresholds(repeatabilityMetrics) {
  if (!Array.isArray(repeatabilityMetrics) || repeatabilityMetrics.length < 1) {
    throw new Error('métriques de répétabilité absentes');
  }
  const observed = {
    maximumNormalizedRmse: round(maximum(repeatabilityMetrics, 'normalizedRmse')),
    maximumMeanAbsoluteError: round(maximum(repeatabilityMetrics, 'meanAbsoluteError')),
    maximumChangedPixelRatio: round(maximum(repeatabilityMetrics, 'changedPixelRatio')),
    minimumGlobalSsim: round(minimum(repeatabilityMetrics, 'globalSsim')),
    maximumHistogramDistance: round(maximum(repeatabilityMetrics, 'histogramDistance')),
  };
  const calibrationPassed = observed.maximumNormalizedRmse <= VISUAL_REPEATABILITY_LIMITS.maximumNormalizedRmse
    && observed.maximumMeanAbsoluteError <= VISUAL_REPEATABILITY_LIMITS.maximumMeanAbsoluteError
    && observed.maximumChangedPixelRatio <= VISUAL_REPEATABILITY_LIMITS.maximumChangedPixelRatio
    && observed.minimumGlobalSsim >= VISUAL_REPEATABILITY_LIMITS.minimumGlobalSsim
    && observed.maximumHistogramDistance <= VISUAL_REPEATABILITY_LIMITS.maximumHistogramDistance;
  const thresholds = {
    maximumNormalizedRmse: round(Math.min(
      VISUAL_REPEATABILITY_LIMITS.maximumNormalizedRmse,
      Math.max(0.012, observed.maximumNormalizedRmse * 2 + 0.004),
    )),
    maximumMeanAbsoluteError: round(Math.min(
      VISUAL_REPEATABILITY_LIMITS.maximumMeanAbsoluteError,
      Math.max(0.006, observed.maximumMeanAbsoluteError * 2 + 0.002),
    )),
    maximumChangedPixelRatio: round(Math.min(
      VISUAL_REPEATABILITY_LIMITS.maximumChangedPixelRatio,
      Math.max(0.03, observed.maximumChangedPixelRatio * 2 + 0.01),
    )),
    minimumGlobalSsim: round(Math.max(
      VISUAL_REPEATABILITY_LIMITS.minimumGlobalSsim,
      Math.min(0.992, observed.minimumGlobalSsim - (1 - observed.minimumGlobalSsim) - 0.002),
    )),
    maximumHistogramDistance: round(Math.min(
      VISUAL_REPEATABILITY_LIMITS.maximumHistogramDistance,
      Math.max(0.012, observed.maximumHistogramDistance * 2 + 0.004),
    )),
  };
  return { calibrationPassed, observed, thresholds };
}

export function evaluateVisualComparison(metrics, thresholds) {
  const gates = {
    normalizedRmse: metrics.normalizedRmse <= thresholds.maximumNormalizedRmse,
    meanAbsoluteError: metrics.meanAbsoluteError <= thresholds.maximumMeanAbsoluteError,
    changedPixelRatio: metrics.changedPixelRatio <= thresholds.maximumChangedPixelRatio,
    globalSsim: metrics.globalSsim >= thresholds.minimumGlobalSsim,
    histogramDistance: metrics.histogramDistance <= thresholds.maximumHistogramDistance,
  };
  return { passed: Object.values(gates).every(Boolean), gates };
}

const percentile = (values, quantile) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const rank = (sorted.length - 1) * quantile;
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
};

const binaryMask = (pixels, threshold) => {
  if (!pixels || pixels.length === 0 || pixels.length % 4 !== 0) {
    throw new Error('masque RGBA invalide');
  }
  const mask = new Uint8Array(pixels.length / 4);
  for (let pixel = 0, offset = 0; offset < pixels.length; pixel++, offset += 4) {
    mask[pixel] = luma(pixels[offset], pixels[offset + 1], pixels[offset + 2]) >= threshold ? 1 : 0;
  }
  return mask;
};

const scalarMask = pixels => {
  if (!pixels || pixels.length === 0 || pixels.length % 4 !== 0) {
    throw new Error('masque RGBA invalide');
  }
  const mask = new Float32Array(pixels.length / 4);
  for (let pixel = 0, offset = 0; offset < pixels.length; pixel++, offset += 4) {
    mask[pixel] = luma(pixels[offset], pixels[offset + 1], pixels[offset + 2]);
  }
  return mask;
};

function countEnclosedMaskHoles(mask, width, height) {
  const pixelCount = width * height;
  if (mask.length !== pixelCount) throw new Error('dimensions du masque incohérentes');
  const exterior = new Uint8Array(pixelCount);
  const queue = new Uint32Array(pixelCount);
  let read = 0;
  let write = 0;
  const enqueue = index => {
    if (mask[index] || exterior[index]) return;
    exterior[index] = 1;
    queue[write++] = index;
  };
  for (let x = 0; x < width; x++) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 1; y + 1 < height; y++) {
    enqueue(y * width);
    enqueue(y * width + width - 1);
  }
  while (read < write) {
    const index = queue[read++];
    const x = index % width;
    const y = Math.floor(index / width);
    if (x > 0) enqueue(index - 1);
    if (x + 1 < width) enqueue(index + 1);
    if (y > 0) enqueue(index - width);
    if (y + 1 < height) enqueue(index + width);
  }
  // Une ligne d'eau peut entourer un corps ou un vide légitime. Le diagnostic
  // vise les pinholes de reconstruction, donc ignore les grandes composantes.
  const maximumPinHolePixels = Math.max(4, Math.round(pixelCount * 0.0005));
  let holes = 0;
  for (let start = 0; start < pixelCount; start++) {
    if (mask[start] || exterior[start]) continue;
    read = 0;
    write = 0;
    exterior[start] = 1;
    queue[write++] = start;
    while (read < write) {
      const index = queue[read++];
      const x = index % width;
      const y = Math.floor(index / width);
      if (x > 0) enqueue(index - 1);
      if (x + 1 < width) enqueue(index + 1);
      if (y > 0) enqueue(index - width);
      if (y + 1 < height) enqueue(index + width);
    }
    if (write <= maximumPinHolePixels) holes += write;
  }
  return holes;
}

/**
 * Mesures V25 calculées depuis les vues debug SSFR. Les ratios sont rapportés
 * aux pixels d'eau valides afin qu'un changement de cadrage ne suffise pas à
 * faire artificiellement baisser un artefact.
 */
export function analyzeRealismArtifactMasks({
  width,
  height,
  waterMask,
  wallSheetMask,
  foamCompositeMask,
  opaqueOverlapMask,
}) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new Error('dimensions de diagnostic invalides');
  }
  for (const candidate of [wallSheetMask, foamCompositeMask, opaqueOverlapMask]) {
    assertComparable(waterMask, candidate);
  }
  if (waterMask.length / 4 !== width * height) throw new Error('dimensions RGBA de diagnostic incohérentes');
  const water = binaryMask(waterMask, 0.5);
  const wall = scalarMask(wallSheetMask);
  const foam = binaryMask(foamCompositeMask, 0.9);
  const overlap = binaryMask(opaqueOverlapMask, 0.5);
  let waterPixels = 0;
  let wallSheetPixels = 0;
  let overbrightFoamPixels = 0;
  let opaqueOverlapPixels = 0;
  for (let index = 0; index < water.length; index++) {
    if (!water[index]) continue;
    waterPixels += 1;
    wallSheetPixels += wall[index];
    overbrightFoamPixels += foam[index];
    opaqueOverlapPixels += overlap[index];
  }
  const silhouetteHolePixels = countEnclosedMaskHoles(water, width, height);
  const waterDenominator = Math.max(waterPixels, 1);
  return {
    pixelCount: width * height,
    waterPixels,
    waterPixelRatio: round(waterPixels / (width * height)),
    wallSheetPixels: round(wallSheetPixels),
    wallSheetRatio: round(wallSheetPixels / waterDenominator),
    overbrightFoamPixels,
    overbrightFoamRatio: round(overbrightFoamPixels / waterDenominator),
    opaqueOverlapPixels,
    opaqueOverlapRatio: round(opaqueOverlapPixels / waterDenominator),
    silhouetteHolePixels,
    silhouetteHoleRatio: round(silhouetteHolePixels / Math.max(waterPixels + silhouetteHolePixels, 1)),
  };
}

/** Mesure temporelle V25 : mouvement total et changements rapides entre images adjacentes. */
export function analyzeTemporalRgba(frames, changedThreshold = VISUAL_CHANGED_CHANNEL_THRESHOLD) {
  if (!Array.isArray(frames) || frames.length < 2) throw new Error('au moins deux frames RGBA sont requises');
  const first = frames[0];
  const lumaDeltas = [];
  const changedRatios = [];
  for (let frame = 1; frame < frames.length; frame++) {
    assertComparable(first, frames[frame]);
    const previous = frames[frame - 1];
    const current = frames[frame];
    let lumaDelta = 0;
    let changed = 0;
    for (let offset = 0; offset < current.length; offset += 4) {
      const previousLuma = luma(previous[offset], previous[offset + 1], previous[offset + 2]);
      const currentLuma = luma(current[offset], current[offset + 1], current[offset + 2]);
      lumaDelta += Math.abs(currentLuma - previousLuma);
      const largest = Math.max(
        Math.abs(current[offset] - previous[offset]),
        Math.abs(current[offset + 1] - previous[offset + 1]),
        Math.abs(current[offset + 2] - previous[offset + 2]),
      );
      if (largest > changedThreshold) changed += 1;
    }
    const pixels = current.length / 4;
    lumaDeltas.push(lumaDelta / pixels);
    changedRatios.push(changed / pixels);
  }
  return {
    frameCount: frames.length,
    pairCount: frames.length - 1,
    meanLumaDelta: round(lumaDeltas.reduce((sum, value) => sum + value, 0) / lumaDeltas.length),
    meanLumaDeltaP95: round(percentile(lumaDeltas, 0.95)),
    changedPixelRatio: round(changedRatios.reduce((sum, value) => sum + value, 0) / changedRatios.length),
    changedPixelRatioP95: round(percentile(changedRatios, 0.95)),
  };
}

export function summarizeMetricRepeatability(samples, keys, tolerancePct = 5, normalizationFloors = {}) {
  const result = {};
  for (const key of keys) {
    const values = samples.map(sample => sample?.[key]).filter(Number.isFinite);
    if (values.length !== samples.length || values.length === 0) {
      result[key] = {
        count: values.length,
        mean: null,
        cvPct: null,
        normalizationFloor: normalizationFloors[key] ?? 0,
        variationPct: null,
        tolerancePct,
        stable: false,
      };
      continue;
    }
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
    const stddev = Math.sqrt(variance);
    const cvPct = mean > 1e-12 ? stddev / mean * 100 : stddev === 0 ? 0 : 100;
    const normalizationFloor = Math.max(0, Number(normalizationFloors[key]) || 0);
    const variationPct = stddev / Math.max(Math.abs(mean), normalizationFloor, 1e-12) * 100;
    result[key] = {
      count: values.length,
      mean: round(mean),
      cvPct: round(cvPct),
      normalizationFloor,
      variationPct: round(variationPct),
      tolerancePct,
      stable: variationPct <= tolerancePct,
    };
  }
  return result;
}
