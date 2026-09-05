/** Fonctions pures partagées par le CLI de benchmark et ses tests. */

export const BENCHMARK_SCHEMA_VERSION = 2;
export const DEFAULT_WARMUP_FRAMES = 120;

const presets2d = Object.freeze({
  low: Object.freeze({ o_pcount: 1200, o_sub: 1, o_blur: 2, o_res: 60, o_qual: '0.6', o_vort: 2, o_caustics: 0.5, o_bloom: 0.6 }),
  med: Object.freeze({ o_pcount: 3200, o_sub: 2, o_blur: 4, o_res: 100, o_qual: '1', o_vort: 4, o_caustics: 1, o_bloom: 1.1 }),
  high: Object.freeze({ o_pcount: 6000, o_sub: 2, o_blur: 5, o_res: 100, o_qual: '1.5', o_vort: 4, o_caustics: 1.5, o_bloom: 1.3 }),
  ultra: Object.freeze({ o_pcount: 7000, o_sub: 2, o_blur: 6, o_res: 100, o_qual: '1.5', o_vort: 4, o_caustics: 1.5, o_bloom: 1.3 }),
});

const presets3d = Object.freeze({
  low: Object.freeze({ o_pcount: 3000, o_sub: 1, o_blur: 2, o_cf: 2, o_res: 80, o_qual: '1', o_taa3: 0.48 }),
  med: Object.freeze({ o_pcount: 6000, o_sub: 2, o_blur: 2, o_cf: 3, o_res: 100, o_qual: '1.5', o_taa3: 0.68 }),
  high: Object.freeze({ o_pcount: 7000, o_sub: 2, o_blur: 3, o_cf: 3, o_res: 100, o_qual: '1.5', o_taa3: 0.74 }),
  ultra: Object.freeze({ o_pcount: 8000, o_sub: 2, o_blur: 3, o_cf: 4, o_res: 100, o_qual: '1.5', o_taa3: 0.78 }),
});

export const PRODUCT_PRESET_CONTRACT = Object.freeze([
  Object.freeze({ mode: '2d-gpu', route: '2d', presets: presets2d }),
  Object.freeze({ mode: '3d-pbf', route: '3d', presets: presets3d }),
  Object.freeze({ mode: '3d-flex', route: 'flex', presets: presets3d }),
].flatMap(({ mode, route, presets }) => Object.entries(presets).map(([preset, controls]) => Object.freeze({
  id: `preset-${preset}-${mode}`,
  mode,
  preset,
  controls,
  effective: Object.freeze({
    ...(mode === '2d-gpu' ? {} : { particleCount: Number(controls.o_pcount) }),
    maximumParticleCount: Number(controls.o_pcount),
    substeps: Number(controls.o_sub),
    blurIterations: Number(controls.o_blur),
    ...(mode === '2d-gpu' ? {} : { curvatureFlowIterations: Number(controls.o_cf) }),
    resolutionScale: Number(controls.o_res) / 100,
    dprCap: Number(controls.o_qual),
  }),
  query: Object.freeze({ mode: route, selftest: '3', preset }),
}))));

export const PRODUCT_PRESET_SCENE_IDS = Object.freeze(PRODUCT_PRESET_CONTRACT.map(scene => scene.id));

export const BENCHMARK_SCENES = Object.freeze([
  Object.freeze({
    id: 'rest-2d-cpu',
    label: 'Repos PBF 2D CPU',
    family: 'pbf',
    mode: '2d-cpu',
    frames: 120,
    query: Object.freeze({ mode: '2d', cpu: '', selftest: '120' }),
  }),
  Object.freeze({
    id: 'impact-2d-cpu',
    label: 'Impact PBF 2D CPU',
    family: 'pbf',
    mode: '2d-cpu',
    frames: 183,
    query: Object.freeze({ mode: '2d', cpu: '', selftest: '120', splash: '' }),
  }),
  Object.freeze({
    id: 'rest-2d-gpu',
    label: 'Repos PBF 2D GPU',
    family: 'pbf',
    mode: '2d-gpu',
    frames: 120,
    query: Object.freeze({ mode: '2d', selftest: '120' }),
  }),
  Object.freeze({
    id: 'impact-2d-gpu',
    label: 'Impact PBF 2D GPU',
    family: 'pbf',
    mode: '2d-gpu',
    frames: 183,
    query: Object.freeze({ mode: '2d', selftest: '120', splash: '', duck: '', rock: '' }),
  }),
  Object.freeze({
    id: 'rest-3d-pbf',
    label: 'Repos PBF 3D',
    family: 'pbf',
    mode: '3d-pbf',
    frames: 90,
    query: Object.freeze({ mode: '3d', selftest: '90' }),
  }),
  Object.freeze({
    id: 'renderer-switch-3d-pbf',
    label: 'Basculement SSFR → billboards sans reset PBF 3D',
    family: 'pbf-renderers',
    mode: '3d-pbf',
    frames: 90,
    query: Object.freeze({
      mode: '3d', selftest: '90', warmup: '30', pcount: '6000',
      renderer: 'ssfr', rendererswitch: 'billboard',
    }),
  }),
  Object.freeze({
    id: 'heightfield-calm-3d-pbf',
    label: 'Eau calme heightfield 256² — vagues, objet et optique',
    family: 'pbf-renderers',
    mode: '3d-pbf',
    frames: 120,
    query: Object.freeze({
      mode: '3d', selftest: '120', pcount: '6000', fast: '',
      renderer: 'heightfield', heightfieldimpact: '', heightfieldlatebody: '',
    }),
  }),
  Object.freeze({
    id: 'heightfield-optics-3d-pbf',
    label: 'Heightfield 256² — impact optique rapproché',
    family: 'pbf-renderers',
    mode: '3d-pbf',
    frames: 30,
    query: Object.freeze({
      mode: '3d', selftest: '30', pcount: '6000', fast: '',
      renderer: 'heightfield', heightfieldimpact: '', heightfieldclose: '',
    }),
  }),
  Object.freeze({
    id: 'heightfield-switch-3d-pbf',
    label: 'Basculement SSFR → heightfield sans reset PBF 3D',
    family: 'pbf-renderers',
    mode: '3d-pbf',
    frames: 90,
    query: Object.freeze({
      mode: '3d', selftest: '90', warmup: '30', pcount: '6000', fast: '',
      renderer: 'ssfr', rendererswitch: 'heightfield',
      heightfieldimpact: '', heightfieldlatebody: '',
    }),
  }),
  Object.freeze({
    id: 'stress-3d-pbf',
    label: 'Stress PBF 3D — capacité maximale',
    family: 'pbf',
    mode: '3d-pbf',
    frames: 90,
    query: Object.freeze({ mode: '3d', selftest: '90', pcount: '12000' }),
  }),
  Object.freeze({
    id: 'scale-100k-3d-pbf',
    label: 'Passage à l’échelle PBF 3D — 100 k',
    family: 'pbf',
    mode: '3d-pbf',
    frames: 60,
    query: Object.freeze({ mode: '3d', selftest: '60', pcount: '100000', fast: '' }),
  }),
  Object.freeze({
    id: 'scan-80k-3d-pbf',
    label: 'Profil scan PBF 3D — 80 k non batché',
    family: 'pbf',
    mode: '3d-pbf',
    frames: 60,
    query: Object.freeze({ mode: '3d', selftest: '60', pcount: '80000', fast: '' }),
  }),
  Object.freeze({
    id: 'compact-100k-3d-pbf',
    label: 'Compaction PBF 3D — vidange et émission à 100 k',
    family: 'pbf',
    mode: '3d-pbf',
    frames: 180,
    query: Object.freeze({
      mode: '3d', selftest: '180', pcount: '100000', fast: '', drain: '', tap: ''
    }),
  }),
  Object.freeze({
    id: 'resize-12k-to-100k-3d-pbf',
    label: 'Redimensionnement à chaud PBF 3D — 12 k vers 100 k',
    family: 'pbf',
    mode: '3d-pbf',
    frames: 60,
    query: Object.freeze({
      mode: '3d', selftest: '60', pcount: '12000', resize: '100000', fast: ''
    }),
  }),
  ...['rest', 'dam-break', 'rotation', 'impact'].map(scene => Object.freeze({
    id: `gpu-longrun-${scene}-3d-pbf`,
    label: `Long-run GPU PBF 3D — ${scene}`,
    family: 'pbf',
    mode: '3d-pbf',
    frames: 10_000,
    query: Object.freeze({
      mode: '3d', selftest: '1', gpulongrun: scene, steps: '10000', pcount: '6000', fast: '',
    }),
  })),
  Object.freeze({
    id: 'gpu-traction-3d-pbf',
    label: 'Traction libre GPU PBF/IPBF 3D — cube étiré 20 %',
    family: 'pbf',
    mode: '3d-pbf',
    frames: 240,
    query: Object.freeze({
      mode: '3d', selftest: '1', gputraction: '', steps: '240', pcount: '4096', fast: '',
    }),
  }),
  Object.freeze({
    id: 'impact-3d-pbf',
    label: 'Impact PBF 3D',
    family: 'pbf',
    mode: '3d-pbf',
    frames: 90,
    query: Object.freeze({ mode: '3d', selftest: '90', duck: '', ball: '', rock: '', tap: '' }),
  }),
  Object.freeze({
    id: 'coupled-3d-flex',
    label: 'Couplage PBF + clusters 3D',
    family: 'pbf-clusters',
    mode: '3d-flex',
    frames: 90,
    query: Object.freeze({ mode: 'flex', selftest: '90', duck: '', ball: '', rock: '', tap: '' }),
  }),
  Object.freeze({
    id: 'realism-rest-3d-pbf',
    label: 'Réalisme V25 — repos rasant',
    family: 'pbf-realism',
    mode: '3d-pbf',
    frames: 120,
    query: Object.freeze({ mode: '3d', selftest: '120', pcount: '6000' }),
  }),
  Object.freeze({
    id: 'realism-wall-impact-3d-pbf',
    label: 'Réalisme V25 — impact et paroi',
    family: 'pbf-realism',
    mode: '3d-pbf',
    frames: 120,
    query: Object.freeze({ mode: '3d', selftest: '120', pcount: '6000', ball: '', tap: '', rock: '' }),
  }),
  Object.freeze({
    id: 'realism-duck-wake-3d-pbf',
    label: 'Réalisme V25 — canard et sillage',
    family: 'pbf-realism',
    mode: '3d-pbf',
    frames: 120,
    query: Object.freeze({ mode: '3d', selftest: '120', pcount: '6000', duck: '' }),
  }),
  Object.freeze({
    id: 'realism-ball-waterline-3d-pbf',
    label: 'Réalisme V25 — balle et ligne d’eau',
    family: 'pbf-realism',
    mode: '3d-pbf',
    frames: 120,
    query: Object.freeze({ mode: '3d', selftest: '120', pcount: '6000', ball: '' }),
  }),
  Object.freeze({
    id: 'realism-cutaway-splash-3d-pbf',
    label: 'Réalisme V25 — éclaboussure et plan de coupe',
    family: 'pbf-realism',
    mode: '3d-pbf',
    frames: 120,
    query: Object.freeze({
      mode: '3d', selftest: '120', pcount: '6000', duck: '', ball: '', tap: '', cutaway: '',
    }),
  }),
  ...PRODUCT_PRESET_CONTRACT.map(scene => Object.freeze({
    id: scene.id,
    label: `Preset ${scene.preset} — ${scene.mode}`,
    family: 'product-presets',
    mode: scene.mode,
    frames: 3,
    query: scene.query,
  })),
]);

export const DEFAULT_BENCHMARK_SCENE_IDS = Object.freeze([
  'rest-2d-cpu',
  'rest-2d-gpu',
  'rest-3d-pbf',
  'coupled-3d-flex',
]);

const round = value => Number.isFinite(value) ? +value.toFixed(6) : 0;

export function summarizeNumbers(samples) {
  const values = (Array.isArray(samples) ? samples : [])
    .filter(value => Number.isFinite(value) && value >= 0)
    .sort((a, b) => a - b);
  if (values.length === 0) return { count: 0, min: 0, p50: 0, p95: 0, max: 0, mean: 0 };
  const percentile = quantile => {
    const rank = (values.length - 1) * quantile;
    const lo = Math.floor(rank), hi = Math.ceil(rank);
    return values[lo] + (values[hi] - values[lo]) * (rank - lo);
  };
  return {
    count: values.length,
    min: round(values[0]),
    p50: round(percentile(0.5)),
    p95: round(percentile(0.95)),
    max: round(values[values.length - 1]),
    mean: round(values.reduce((sum, value) => sum + value, 0) / values.length),
  };
}

/** Inter-run stability; CV is less sensitive than the raw min/max range. */
export function summarizeVariation(samples, tolerancePct = 5) {
  const values = (Array.isArray(samples) ? samples : [])
    .filter(value => Number.isFinite(value) && value >= 0);
  const tolerance = Number.isFinite(tolerancePct) && tolerancePct >= 0 ? tolerancePct : 5;
  if (values.length === 0){
    return { count: 0, mean: 0, stddev: 0, cvPct: 0, rangePct: 0, tolerancePct: tolerance, stable: null };
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  const stddev = Math.sqrt(variance);
  const min = Math.min(...values), max = Math.max(...values);
  const cvPct = mean > 0 ? stddev / mean * 100 : 0;
  const rangePct = mean > 0 ? (max - min) / mean * 100 : 0;
  return {
    count: values.length,
    mean: round(mean),
    stddev: round(stddev),
    cvPct: round(cvPct),
    rangePct: round(rangePct),
    tolerancePct: tolerance,
    stable: values.length >= 2 ? cvPct <= tolerance : null,
  };
}

/** FNV-1a : une scène et un index de run donnent toujours la même graine u32. */
export function benchmarkSeed(baseSeed, sceneId, runIndex) {
  let hash = (Number.isSafeInteger(baseSeed) ? baseSeed : 1) >>> 0;
  const text = `${sceneId}:${runIndex}`;
  for (let i = 0; i < text.length; i++){
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash || 1;
}

export function benchmarkScenePath(scene, forceSoftware = false, warmupFrames = 0, extraQuery = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(scene.query)) params.set(key, value);
  if (Number.isSafeInteger(warmupFrames) && warmupFrames > 0) params.set('warmup', String(warmupFrames));
  params.set('benchmark', scene.id);
  for (const [key, value] of Object.entries(extraQuery)) params.set(key, String(value));
  if (forceSoftware) params.set('force', '');
  return `/?${params.toString()}`;
}

function compactPhysical(physical) {
  if (!physical || typeof physical !== 'object') return null;
  return {
    initial: physical.initial ?? null,
    final: physical.final ?? null,
    drift: physical.drift ?? null,
    densityError: Number.isFinite(physical.densityError) ? physical.densityError : null,
  };
}

export function createBenchmarkReport({ runs, environment = {}, baseSeed = 1, runsPerScene = 1, warmupFrames = 0 }) {
  const inputRuns = Array.isArray(runs) ? runs : [];
  const scenes = BENCHMARK_SCENES
    .filter(scene => inputRuns.some(run => run.sceneId === scene.id))
    .map(scene => {
      const sceneRuns = inputRuns
        .filter(run => run.sceneId === scene.id)
        .sort((a, b) => a.runIndex - b.runIndex);
      const successful = sceneRuns.filter(run => run.ok === true);
      const frameSamples = successful.flatMap(run =>
        Array.isArray(run.result?.frameTimes) ? run.result.frameTimes : []
      );
      const runFrameTimings = successful.map(run =>
        run.result?.frameTiming ?? summarizeNumbers(run.result?.frameTimes)
      );
      const runCpuSolveTimings = successful
        .map(run => run.result?.cpuSolveTiming)
        .filter(Boolean);
      return {
        id: scene.id,
        label: scene.label,
        family: scene.family,
        mode: scene.mode,
        frames: scene.frames,
        succeeded: successful.length,
        failed: sceneRuns.length - successful.length,
        wallTimeMs: summarizeNumbers(successful.map(run => run.durationMs)),
        frameTimeMs: summarizeNumbers(frameSamples),
        interRunVariation: {
          frameP50: summarizeVariation(runFrameTimings.map(timing => timing?.p50)),
          frameP95: summarizeVariation(runFrameTimings.map(timing => timing?.p95)),
          cpuSolveP50: summarizeVariation(runCpuSolveTimings.map(timing => timing?.p50)),
          cpuSolveP95: summarizeVariation(runCpuSolveTimings.map(timing => timing?.p95)),
        },
        runs: sceneRuns.map(run => ({
          index: run.runIndex,
          seed: run.seed,
          ok: run.ok === true,
          durationMs: round(run.durationMs),
          error: run.ok === true ? null : String(run.error || run.result?.error || 'échec inconnu'),
          pageErrors: Array.isArray(run.pageErrors) ? run.pageErrors : [],
          consoleErrors: Array.isArray(run.consoleErrors) ? run.consoleErrors : [],
          solver: run.result?.solver ?? null,
          constraintIterations: run.result?.constraintIterations ?? null,
          adaptiveIterations: run.result?.adaptiveIterations ?? null,
          jacobiPingPong: run.result?.jacobiPingPong ?? null,
          ipbfInteriorTension: run.result?.ipbfInteriorTension ?? null,
          ipbfDamping: run.result?.ipbfDamping ?? null,
          frameTiming: run.result?.frameTiming ?? summarizeNumbers(run.result?.frameTimes),
          cpuSolveTiming: run.result?.cpuSolveTiming ?? null,
          gpuTimestampSupported: run.result?.gpuTimestampSupported === true,
          gpuPassTiming: run.result?.gpuPassTiming ?? {},
          rendererKind: run.result?.rendererKind ?? null,
          rendererTransition: run.result?.rendererTransition ?? null,
          renderParticleLod: run.result?.renderParticleLod ?? null,
          heightfield: run.result?.heightfield ?? null,
          vorticityPassActive: run.result?.vorticityPassActive ?? null,
          hierarchicalAliveScanActive: run.result?.hierarchicalAliveScanActive ?? null,
          subgroupScanActive: run.result?.subgroupScanActive ?? null,
          capacity: run.result?.capacity ?? null,
          capacityResizeCount: run.result?.capacityResizeCount ?? null,
          capacityTransition: run.result?.capacityTransition ?? null,
          aliveCompaction: run.result?.aliveCompaction ?? null,
          gpuLongrun: run.result?.gpuLongrun ?? null,
          gpuTraction: run.result?.gpuTraction ?? null,
          preset: run.result?.preset ?? null,
          gpuStats: run.result?.gpuStats ?? null,
          pixelStats: run.result?.pixelStats ?? null,
          physical: compactPhysical(run.result?.physical),
        })),
      };
    });
  return {
    schemaVersion: BENCHMARK_SCHEMA_VERSION,
    baseSeed: (Number.isSafeInteger(baseSeed) ? baseSeed : 1) >>> 0,
    runsPerScene,
    warmupFrames: Number.isSafeInteger(warmupFrames) ? Math.max(0, warmupFrames) : 0,
    environment,
    scenes,
    totals: {
      scenes: scenes.length,
      runs: scenes.reduce((sum, scene) => sum + scene.succeeded + scene.failed, 0),
      succeeded: scenes.reduce((sum, scene) => sum + scene.succeeded, 0),
      failed: scenes.reduce((sum, scene) => sum + scene.failed, 0),
    },
  };
}

/** Adds stability metrics to an existing report without replaying its GPU runs. */
export function createBenchmarkSummary(report, tolerancePct = 5) {
  const scenes = Array.isArray(report?.scenes) ? report.scenes : [];
  const summarized = scenes.map(scene => {
    const runs = (Array.isArray(scene?.runs) ? scene.runs : []).filter(run => run?.ok === true);
    const frameP50 = summarizeVariation(runs.map(run => run?.frameTiming?.p50), tolerancePct);
    const frameP95 = summarizeVariation(runs.map(run => run?.frameTiming?.p95), tolerancePct);
    const cpuRuns = runs.filter(run => run?.cpuSolveTiming);
    const cpuSolveP50 = summarizeVariation(cpuRuns.map(run => run.cpuSolveTiming.p50), tolerancePct);
    const cpuSolveP95 = summarizeVariation(cpuRuns.map(run => run.cpuSolveTiming.p95), tolerancePct);
    return {
      id: String(scene?.id ?? ''),
      runs: runs.length,
      frameP50,
      frameP95,
      cpuSolveP50,
      cpuSolveP95,
      cpuSolveStable: cpuRuns.length >= 2
        ? cpuSolveP50.stable === true && cpuSolveP95.stable === true
        : null,
      stable: frameP50.stable === true && frameP95.stable === true,
    };
  });
  return {
    schemaVersion: 1,
    sourceSchemaVersion: report?.schemaVersion ?? null,
    warmupFrames: report?.warmupFrames ?? 0,
    tolerancePct: Number.isFinite(tolerancePct) ? tolerancePct : 5,
    environment: report?.environment ?? {},
    scenes: summarized,
    totals: {
      scenes: summarized.length,
      runs: summarized.reduce((sum, scene) => sum + scene.runs, 0),
      stableScenes: summarized.filter(scene => scene.stable).length,
      unstableScenes: summarized.filter(scene => !scene.stable).length,
    },
  };
}
