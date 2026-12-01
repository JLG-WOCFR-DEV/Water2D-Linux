/** RF-13: deterministic CPU metrics over decoded RGBA pixels. No image resizing. */
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const linear = (byte) => {
  const value = byte / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
const oklab = (r, g, b) => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};
const composite = (rgba, offset, background) => {
  const alpha = rgba[offset + 3] / 255;
  return [0, 1, 2].map(
    (channel) => linear(rgba[offset + channel]) * alpha + background[channel] * (1 - alpha),
  );
};
const percentile = (values, rank) => [...values].sort((a, b) => a - b)[Math.ceil(rank * values.length) - 1];
const thresholdNames = ['minSsim', 'maxMeanDeltaE', 'maxP95DeltaE', 'maxChangedRatio', 'changedDeltaE'];

export function compareRgbaImages({
  width,
  height,
  reference,
  candidate,
  mask,
  background = [0, 0, 0],
  tolerance,
}) {
  const count = width * height;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    !Number.isSafeInteger(count) ||
    !reference ||
    !candidate ||
    reference.length !== count * 4 ||
    candidate.length !== count * 4 ||
    (mask && mask.length !== count) ||
    !Array.isArray(background) ||
    background.length !== 3 ||
    background.some((value) => !Number.isInteger(value) || value < 0 || value > 255)
  ) {
    throw new TypeError(
      'Images require equal positive dimensions, RGBA pixels and an optional one-byte mask',
    );
  }
  if (
    tolerance !== undefined &&
    (!tolerance ||
      typeof tolerance !== 'object' ||
      thresholdNames.some((name) => !finite(tolerance[name])) ||
      tolerance.minSsim < 0 ||
      tolerance.minSsim > 1 ||
      tolerance.maxMeanDeltaE < 0 ||
      tolerance.maxP95DeltaE < 0 ||
      tolerance.maxChangedRatio < 0 ||
      tolerance.maxChangedRatio > 1 ||
      tolerance.changedDeltaE < 0)
  ) {
    throw new TypeError('Invalid scene tolerance');
  }
  const bg = background.map(linear);
  const leftLuma = new Float64Array(count),
    rightLuma = new Float64Array(count);
  const deltas = [];
  let included = 0,
    changed = 0,
    deltaSum = 0,
    identical = true;
  for (let index = 0; index < count; index++) {
    if (mask && mask[index] === 0) continue;
    const offset = index * 4;
    const left = composite(reference, offset, bg),
      right = composite(candidate, offset, bg);
    if (left.some((value, channel) => value !== right[channel])) identical = false;
    leftLuma[index] = 0.2126 * left[0] + 0.7152 * left[1] + 0.0722 * left[2];
    rightLuma[index] = 0.2126 * right[0] + 0.7152 * right[1] + 0.0722 * right[2];
    const a = oklab(...left),
      b = oklab(...right);
    const delta = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    deltas.push(delta);
    deltaSum += delta;
    if (tolerance && delta > tolerance.changedDeltaE) changed++;
    included++;
  }
  if (!included)
    return {
      status: 'unassessed',
      reason: 'Mask excludes every pixel',
      includedPixels: 0,
      totalPixels: count,
    };
  const tile = 8,
    c1 = 0.01 ** 2,
    c2 = 0.03 ** 2;
  let ssimWeighted = 0;
  for (let top = 0; top < height; top += tile)
    for (let left = 0; left < width; left += tile) {
      let n = 0,
        sx = 0,
        sy = 0,
        sxx = 0,
        syy = 0,
        sxy = 0;
      for (let y = top; y < Math.min(top + tile, height); y++)
        for (let x = left; x < Math.min(left + tile, width); x++) {
          const index = y * width + x;
          if (mask && mask[index] === 0) continue;
          const a = leftLuma[index],
            b = rightLuma[index];
          n++;
          sx += a;
          sy += b;
          sxx += a * a;
          syy += b * b;
          sxy += a * b;
        }
      if (!n) continue;
      const mx = sx / n,
        my = sy / n;
      const vx = Math.max(0, sxx / n - mx * mx),
        vy = Math.max(0, syy / n - my * my);
      const cov = sxy / n - mx * my;
      const ssim = ((2 * mx * my + c1) * (2 * cov + c2)) / ((mx * mx + my * my + c1) * (vx + vy + c2));
      ssimWeighted += Math.max(-1, Math.min(1, ssim)) * n;
    }
  const metrics = {
    ssim: identical ? 1 : ssimWeighted / included,
    meanDeltaE: deltaSum / included,
    p95DeltaE: percentile(deltas, 0.95),
    changedRatio: tolerance ? changed / included : null,
    includedPixels: included,
    totalPixels: count,
  };
  if (!tolerance) return { status: 'unassessed', reason: 'No approved scene tolerance', metrics };
  const failures = [];
  if (metrics.ssim < tolerance.minSsim) failures.push('ssim');
  if (metrics.meanDeltaE > tolerance.maxMeanDeltaE) failures.push('meanDeltaE');
  if (metrics.p95DeltaE > tolerance.maxP95DeltaE) failures.push('p95DeltaE');
  if (metrics.changedRatio > tolerance.maxChangedRatio) failures.push('changedRatio');
  return { status: failures.length ? 'fail' : 'pass', metrics, failures };
}
