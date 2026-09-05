const round = value => Number.isFinite(value) ? +value.toFixed(6) : null;

const luma = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

const clamp01 = value => Math.max(0, Math.min(1, value));

/** Le journal HUD est tronqué à 4 000 caractères. Une longue fiche de profil
 * peut en effacer R3D_OK ; l'état structuré du GPU reste la source de vérité. */
export function waterRuntimeFailures(result, health) {
  const reasons = [];
  if (result?.ok !== true) reasons.push(result?.error || 'self-test non validé');
  if (health?.ready !== true || !(health.frameCount > 0)) reasons.push('renderer GPU non prêt ou aucune frame soumise');
  for (const field of ['fatalGpuError', 'rendererError', 'simulationError']) {
    if (health?.[field]) reasons.push(`${field}: ${health[field]}`);
  }
  return reasons;
}

function regionBounds(width, height, region = {}) {
  const x0 = Math.floor(clamp01(region.x0 ?? 0) * width);
  const y0 = Math.floor(clamp01(region.y0 ?? 0) * height);
  const x1 = Math.max(x0 + 1, Math.ceil(clamp01(region.x1 ?? 1) * width));
  const y1 = Math.max(y0 + 1, Math.ceil(clamp01(region.y1 ?? 1) * height));
  return {
    x0: Math.min(x0, width - 1), y0: Math.min(y0, height - 1),
    x1: Math.min(x1, width), y1: Math.min(y1, height),
  };
}

/**
 * Mesures perceptuelles simples sur une région RGBA. Elles ne prétendent pas
 * noter le photoréalisme : elles rendent seulement quantifiables les aplats,
 * l'écrêtement et le manque de structure observés dans les audits de l'eau.
 */
export function analyzeWaterRegion(pixels, width, height, region = {}) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new Error('dimensions RGBA invalides');
  }
  if (!pixels || pixels.length !== width * height * 4) {
    throw new Error('image RGBA incompatible avec les dimensions');
  }
  const bounds = regionBounds(width, height, region);
  const lumas = [];
  const contrasts = [];
  let lumaSum = 0;
  let lumaSqSum = 0;
  let chromaSum = 0;
  let chromaSqSum = 0;
  let black = 0;
  let white = 0;
  let clippedChannel = 0;
  let pixelCount = 0;
  for (let y = bounds.y0; y < bounds.y1; y++) {
    for (let x = bounds.x0; x < bounds.x1; x++) {
      const offset = (y * width + x) * 4;
      const r = pixels[offset];
      const g = pixels[offset + 1];
      const b = pixels[offset + 2];
      const value = luma(r, g, b);
      const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
      lumas.push(value);
      lumaSum += value;
      lumaSqSum += value * value;
      chromaSum += chroma;
      chromaSqSum += chroma * chroma;
      if (value < 0.025) black += 1;
      if (value > 0.975) white += 1;
      if (r < 2 || g < 2 || b < 2 || r > 253 || g > 253 || b > 253) clippedChannel += 1;
      if (x + 1 < bounds.x1) {
        const right = offset + 4;
        contrasts.push(Math.abs(value - luma(pixels[right], pixels[right + 1], pixels[right + 2])));
      }
      if (y + 1 < bounds.y1) {
        const below = offset + width * 4;
        contrasts.push(Math.abs(value - luma(pixels[below], pixels[below + 1], pixels[below + 2])));
      }
      pixelCount += 1;
    }
  }
  lumas.sort((a, b) => a - b);
  contrasts.sort((a, b) => a - b);
  const mean = lumaSum / pixelCount;
  const chromaMean = chromaSum / pixelCount;
  const quantile = (values, q) => values[Math.min(values.length - 1, Math.max(0, Math.floor((values.length - 1) * q)))] ?? 0;
  const neighborMean = contrasts.length > 0
    ? contrasts.reduce((sum, value) => sum + value, 0) / contrasts.length
    : 0;
  return {
    pixelCount,
    meanLuma: round(mean),
    lumaStddev: round(Math.sqrt(Math.max(0, lumaSqSum / pixelCount - mean * mean))),
    lumaP05: round(quantile(lumas, 0.05)),
    lumaP95: round(quantile(lumas, 0.95)),
    chromaMean: round(chromaMean),
    chromaStddev: round(Math.sqrt(Math.max(0, chromaSqSum / pixelCount - chromaMean * chromaMean))),
    neighborContrastMean: round(neighborMean),
    neighborContrastP95: round(quantile(contrasts, 0.95)),
    nearBlackRatio: round(black / pixelCount),
    nearWhiteRatio: round(white / pixelCount),
    clippedChannelRatio: round(clippedChannel / pixelCount),
  };
}

export function analyzeWaterFrame(pixels, width, height, cameraAngle = 'close') {
  const centerRegion = cameraAngle === 'underwater'
    ? { x0: 0.14, x1: 0.86, y0: 0.20, y1: 0.68 }
    : { x0: 0.14, x1: 0.86, y0: 0.18, y1: 0.82 };
  const overall = analyzeWaterRegion(pixels, width, height);
  const center = analyzeWaterRegion(pixels, width, height, centerRegion);
  const top = analyzeWaterRegion(pixels, width, height, { x0: 0.1, x1: 0.9, y0: 0.05, y1: 0.34 });
  const bottom = analyzeWaterRegion(pixels, width, height, { x0: 0.1, x1: 0.9, y0: 0.66, y1: 0.95 });
  const centerUniformityRisk = center.lumaStddev < 0.035
    && center.neighborContrastP95 < 0.025;
  return {
    overall,
    center,
    verticalLumaSpan: round(Math.abs(top.meanLuma - bottom.meanLuma)),
    centerUniformityRisk,
  };
}

/** Mesure un masque de ligne d'eau rendu sur fond sombre. La couverture est
 * calculée colonne par colonne entre les extrêmes du contour projeté : un trou
 * d'un pixel reste donc mesurable. La composante principale documente les
 * fragments isolés ; les deux mesures doivent atteindre 95 %. */
export function analyzeWaterlineMask(pixels, width, height, threshold = 0.18) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new Error('dimensions RGBA invalides');
  }
  if (!pixels || pixels.length !== width * height * 4) {
    throw new Error('image RGBA incompatible avec les dimensions');
  }
  const cutoff = clamp01(Number.isFinite(threshold) ? threshold : 0.18);
  const mask = new Uint8Array(width * height);
  const activeColumns = new Uint8Array(width);
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  let pixelCount = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      if (luma(pixels[offset], pixels[offset + 1], pixels[offset + 2]) < cutoff) continue;
      mask[y * width + x] = 1;
      activeColumns[x] = 1;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      pixelCount += 1;
    }
  }
  if (pixelCount === 0) {
    return {
      pixelCount: 0, bounds: null, horizontalSpan: 0, activeColumnCount: 0,
      projectedContourCoverage: 0, largestComponentRatio: 0, passed: false,
    };
  }
  const horizontalSpan = maxX - minX + 1;
  let activeColumnCount = 0;
  for (let x = minX; x <= maxX; x++) activeColumnCount += activeColumns[x];

  const queue = new Int32Array(pixelCount);
  let largestComponent = 0;
  for (let seed = 0; seed < mask.length; seed++) {
    if (mask[seed] !== 1) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = seed;
    mask[seed] = 2;
    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = Math.floor(index / width);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const next = ny * width + nx;
          if (mask[next] !== 1) continue;
          mask[next] = 2;
          queue[tail++] = next;
        }
      }
    }
    largestComponent = Math.max(largestComponent, tail);
  }
  const projectedContourCoverage = activeColumnCount / horizontalSpan;
  return {
    pixelCount,
    bounds: { minX, minY, maxX, maxY },
    horizontalSpan,
    activeColumnCount,
    projectedContourCoverage: round(projectedContourCoverage),
    largestComponentRatio: round(largestComponent / pixelCount),
    passed: horizontalSpan >= 6 && pixelCount >= 12 && projectedContourCoverage >= 0.95
      && largestComponent / pixelCount >= 0.95,
  };
}
