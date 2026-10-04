/** Baseline statistics never turn missing measurements into zero milliseconds. */
export function timingSummary(values, { allowZero = false } = {}) {
  if (!values.length || values.some(value => !Number.isFinite(value) || value < 0 || (!allowZero && value === 0))) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = p => sorted[Math.ceil(p * sorted.length) - 1];
  return { samples: values.length, p50: percentile(0.5), p95: percentile(0.95), mean: values.reduce((a, b) => a + b, 0) / values.length };
}

export function compareRuns(first, second, tolerance = 0.1) {
  const comparisons = [];
  const compare = (metric, a, b) => comparisons.push({ metric, first: a ?? null, second: b ?? null,
    relativeDifference: a > 0 && b > 0 ? Math.abs(b - a) / a : null,
    ok: a > 0 && b > 0 && Math.abs(b - a) / a <= tolerance });
  for (const key of ['p50', 'p95']) compare(`frame.${key}`, first?.liveFrameMs?.[key], second?.liveFrameMs?.[key]);
  const names = [...new Set([...Object.keys(first?.gpuPassMs ?? {}), ...Object.keys(second?.gpuPassMs ?? {})])].sort();
  for (const name of names) for (const key of ['p50', 'p95']) compare(`${name}.${key}`, first?.gpuPassMs?.[name]?.[key], second?.gpuPassMs?.[name]?.[key]);
  return { tolerance, ok: names.length > 0 && comparisons.every(item => item.ok), comparisons };
}

export function measurementLimits(scene, requiredFrames = 600) {
  const limits = [];
  if (scene.fixtureException) limits.push(scene.fixtureException);
  if (!scene.appleMetal) limits.push('Apple Metal non confirmé');
  if (!scene.isolated) limits.push('Machine avec charges concurrentes ou isolation non confirmée');
  if (scene.errors?.length) limits.push('Erreurs GPU/page présentes');
  if (scene.liveFrameMs?.samples !== requiredFrames) limits.push('Échantillons de cadence incomplets');
  if (!scene.profileComplete || Object.keys(scene.gpuPassMs ?? {}).length === 0
      || Object.values(scene.gpuPassMs ?? {}).some(item => !item || item.samples !== requiredFrames)) limits.push('Timestamps ou couverture des passes incomplets');
  if (scene.gpuTimelineComplete !== true) limits.push('Bornes temporelles GPU absentes ou appareils distincts');
  if (scene.memory?.unknownFormats?.length || !(scene.memory?.residentBytes > 0)) limits.push('Mémoire logique incomplète');
  return limits;
}
