export const GPU_STRESS_SCHEMA_VERSION = 1;
export const GPU_STRESS_SCENE_ID = 'stress-3d-pbf';
export const GPU_STRESS_MINIMUM_DURATION_MS = 20 * 60 * 1000;
export const GPU_STRESS_MINIMUM_FRAMES = 600;

const round = value => Number.isFinite(value) ? +value.toFixed(3) : null;

export function createGpuStressReport({
  generatedAt = new Date().toISOString(),
  startedAt,
  endedAt,
  targetDurationMs,
  environment,
  particleCount,
  checkpoints = [],
  pageErrors = [],
  consoleErrors = [],
  failedRequests = [],
  pageCrashes = [],
  screenshot = null,
}) {
  const first = checkpoints[0]?.health ?? null;
  const finalHealth = checkpoints.at(-1)?.health ?? null;
  const durationMs = Math.max(0, Number(endedAt) - Number(startedAt));
  const frames = Math.max(0, Number(finalHealth?.frameCount ?? 0) - Number(first?.frameCount ?? 0));
  const deviceLosses = checkpoints.some(checkpoint => (
    checkpoint.health?.fatalGpuError && /device lost/i.test(checkpoint.health.fatalGpuError)
  )) ? 1 : 0;
  const healthFailures = checkpoints.flatMap((checkpoint, index) => {
    const health = checkpoint.health;
    if (!health) return [`checkpoint ${index}: télémétrie absente`];
    const errors = [health.fatalGpuError, health.rendererError, health.simulationError].filter(Boolean);
    return [
      ...errors.map(error => `checkpoint ${index}: ${error}`),
      ...(health.paused ? [`checkpoint ${index}: simulation en pause`] : []),
      ...(health.hidden ? [`checkpoint ${index}: page masquée`] : []),
    ];
  });
  const stalled = checkpoints.slice(1).filter((checkpoint, index) => {
    const previous = checkpoints[index];
    const intervalMs = Number(checkpoint.elapsedMs ?? 0) - Number(previous.elapsedMs ?? 0);
    return intervalMs >= 1000
      && Number(checkpoint.health?.frameCount ?? 0) <= Number(previous.health?.frameCount ?? 0);
  }).length;
  const gates = {
    canonicalTarget: targetDurationMs >= GPU_STRESS_MINIMUM_DURATION_MS,
    duration: durationMs >= GPU_STRESS_MINIMUM_DURATION_MS,
    frameProgress: frames >= GPU_STRESS_MINIMUM_FRAMES && stalled === 0,
    deviceLossFree: deviceLosses === 0,
    runtimeClean: pageErrors.length === 0 && consoleErrors.length === 0
      && failedRequests.length === 0 && pageCrashes.length === 0 && healthFailures.length === 0,
    hardwareChromium: environment?.headed === true && environment?.software === false
      && /(chromium|chrome)/i.test(String(environment?.executable ?? ''))
      && Boolean(environment?.adapter?.vendor),
  };
  const reasons = [
    ...(!gates.canonicalTarget ? [`cible ${targetDurationMs} ms < ${GPU_STRESS_MINIMUM_DURATION_MS} ms`] : []),
    ...(!gates.duration ? [`durée ${round(durationMs)} ms < ${GPU_STRESS_MINIMUM_DURATION_MS} ms`] : []),
    ...(!gates.frameProgress ? [`progression insuffisante: ${frames} frames, ${stalled} intervalle(s) bloqué(s)`] : []),
    ...(!gates.deviceLossFree ? [`${deviceLosses} device loss`] : []),
    ...pageErrors.map(error => `page: ${error}`),
    ...consoleErrors.map(error => `console: ${error}`),
    ...failedRequests.map(error => `request: ${error}`),
    ...pageCrashes.map(error => `crash: ${error}`),
    ...healthFailures,
    ...(!gates.hardwareChromium ? ['environnement hors Chromium matériel headed'] : []),
  ];
  return {
    schemaVersion: GPU_STRESS_SCHEMA_VERSION,
    kind: 'water2d-gpu-continuous-stress',
    generatedAt,
    environment,
    scene: {
      id: GPU_STRESS_SCENE_ID,
      particleCount,
      targetDurationMs,
      durationMs: round(durationMs),
      frames,
      averageFps: durationMs > 0 ? round(frames * 1000 / durationMs) : 0,
      deviceLosses,
      checkpoints,
      finalHealth,
      pageErrors,
      consoleErrors,
      failedRequests,
      pageCrashes,
      failures: reasons,
      screenshot,
    },
    decision: {
      passed: Object.values(gates).every(Boolean),
      gates,
      reasons,
    },
  };
}
