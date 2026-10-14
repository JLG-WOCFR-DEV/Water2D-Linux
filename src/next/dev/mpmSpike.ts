import { MpmSpike3d, QUANTUM, type SpikeVariant } from '../liquid/spike/mpmSpike3d';
import { SLOSH, damBreakError, percentile, sloshPeriod, spikeScene, zeroCrossingPeriod, type SpikeScene } from '../liquid/spike/scenes';

/** V2-04 dev runner: `?variants=mls20,pb5&counts=16384,65536&rest=60&scenes=rest,slosh,dam&perf=1`. */
const VARIANTS: Readonly<Record<string, SpikeVariant>> = {
  mls10: { kind: 'mls', soundSpeedMPerSecond: 10, cfl: 0.4, tension: 0 },
  mls10t: { kind: 'mls', soundSpeedMPerSecond: 10, cfl: 0.4, tension: 0.1 },
  mls20: { kind: 'mls', soundSpeedMPerSecond: 20, cfl: 0.4, tension: 0 },
  pb5: { kind: 'pb', substepsPerQuantum: 2, iterations: 5, relaxation: 1.5, viscosity: 0.01, gridVolumeMix: 0 },
  pb5x4: { kind: 'pb', substepsPerQuantum: 4, iterations: 5, relaxation: 1.5, viscosity: 0.01, gridVolumeMix: 0 },
  pb10: { kind: 'pb', substepsPerQuantum: 2, iterations: 10, relaxation: 1.5, viscosity: 0.01, gridVolumeMix: 0 },
  pb5g: { kind: 'pb', substepsPerQuantum: 2, iterations: 5, relaxation: 1.5, viscosity: 0.01, gridVolumeMix: 0.1 },
  pb5g0: { kind: 'pb', substepsPerQuantum: 2, iterations: 5, relaxation: 1.5, viscosity: 0, gridVolumeMix: 0.1 },
  pb8g0: { kind: 'pb', substepsPerQuantum: 2, iterations: 8, relaxation: 1.5, viscosity: 0, gridVolumeMix: 0.1 },
  pb5x4g0: { kind: 'pb', substepsPerQuantum: 4, iterations: 5, relaxation: 1.5, viscosity: 0, gridVolumeMix: 0.1 },
};

interface RunResult { readonly variant: string; readonly scene: string; readonly requested: number; readonly particles: number; readonly dxMetres: number;
  readonly substeps: number; readonly passesPerQuantum: number; readonly metrics: Record<string, number | string | null>; readonly errors: readonly string[] }

async function gpuErrors<T>(device: GPUDevice, task: () => Promise<T>): Promise<{ value: T; errors: string[] }> {
  device.pushErrorScope('validation'); device.pushErrorScope('out-of-memory'); device.pushErrorScope('internal');
  const value = await task();
  const errors: string[] = [];
  for (let i = 0; i < 3; i++) { const error = await device.popErrorScope(); if (error) errors.push(error.message); }
  return { value, errors };
}

async function advance(device: GPUDevice, spike: MpmSpike3d, quanta: number): Promise<void> {
  for (let done = 0; done < quanta;) {
    const batch = Math.min(10, quanta - done);
    const encoder = device.createCommandEncoder();
    spike.encode(encoder, batch);
    device.queue.submit([encoder.finish()]);
    done += batch;
    if (done % 120 === 0 || done === quanta) await device.queue.onSubmittedWorkDone();
  }
}

async function perf(device: GPUDevice, spike: MpmSpike3d): Promise<Record<string, number>> {
  await advance(device, spike, 30);
  const quanta = 120, start = performance.now();
  await advance(device, spike, quanta);
  const ms = (performance.now() - start) / quanta;
  return { msPerQuantum: ms, realTimeFactor: QUANTUM * 1000 / ms };
}

async function physics(device: GPUDevice, spike: MpmSpike3d, scene: SpikeScene): Promise<Record<string, number | string | null>> {
  const totalQuanta = Math.round(scene.seconds / QUANTUM);
  const times: number[] = [], xcm: number[] = [], front: number[] = [], level: number[] = [];
  let worstNonFinite = 0, lastSpeeds: Float32Array | null = null, meanJ = 1, maxBeyondTank = 0;
  for (let q = 0; q <= totalQuanta; q += scene.sampleEveryQuanta) {
    if (q > 0) await advance(device, spike, scene.sampleEveryQuanta);
    const sample = await spike.readback();
    worstNonFinite = Math.max(worstNonFinite, sample.nonFinite);
    const n = spike.count, xs = new Float32Array(n), ys = new Float32Array(n);
    let sx = 0;
    for (let i = 0; i < n; i++) { xs[i] = sample.positionsM[i * 3]; ys[i] = sample.positionsM[i * 3 + 1]; sx += xs[i]; }
    times.push(q * QUANTUM); xcm.push(sx / n); front.push(percentile(xs, 0.999)); level.push(percentile(ys, 0.995));
    maxBeyondTank = Math.max(maxBeyondTank, percentile(ys, 1) - scene.tank[1]);
    lastSpeeds = sample.speedsMPerSecond; meanJ = sample.meanJ;
  }
  // interior particle density: particles per dx³ cell well below the final surface and away from walls
  const dx = spike.layout.dx, finalLevel = level.at(-1)!, counts = new Map<number, number>();
  const final = await spike.readback();
  for (let i = 0; i < spike.count; i++) {
    const x = final.positionsM[i * 3], y = final.positionsM[i * 3 + 1], z = final.positionsM[i * 3 + 2];
    const cell = [Math.floor(x / dx), Math.floor(y / dx), Math.floor(z / dx)];
    if (y > finalLevel - 2 * dx || cell[0] < 1 || cell[2] < 1 || (cell[0] + 2) * dx > scene.tank[0] || (cell[2] + 2) * dx > scene.tank[2] || cell[1] < 1) continue;
    const key = cell[0] + 10000 * (cell[1] + 10000 * cell[2]);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const interior = [...counts.values()];
  const interiorDensityRatio = interior.length ? interior.reduce((a, b) => a + b, 0) / interior.length / 8 : null;
  // vertical profile: particles per cell (8 = rest density) for each dx layer, whole tank cross-section
  const layers = Math.ceil(scene.tank[1] / dx), perLayer = new Array(layers).fill(0);
  for (let i = 0; i < spike.count; i++) perLayer[Math.min(layers - 1, Math.max(0, Math.floor(final.positionsM[i * 3 + 1] / dx)))]++;
  const cellsPerLayer = (scene.tank[0] / dx) * (scene.tank[2] / dx);
  const profile = perLayer.map(count => Math.round(count / cellsPerLayer * 100) / 100).filter((_, index) => index < 20).join(' ');
  const base = { nonFinite: worstNonFinite, finalMeanJ: meanJ, outsideTankM: maxBeyondTank, interiorDensityRatio, profile };
  if (scene.id === 'rest') {
    const depth = 0.1;
    // initial settling of the jittered seed is reported separately; drift is measured from t = 2 s
    const settledIndex = times.findIndex(time => time >= 2);
    const reference = settledIndex >= 0 ? level[settledIndex] : level[0];
    const after = settledIndex >= 0 ? level.slice(settledIndex) : level;
    return { ...base, settleDeltaRelative: (reference - level[0]) / depth,
      levelDriftRelative: Math.max(...after.map(value => Math.abs(value - reference))) / depth,
      finalLevelDeltaRelative: (level.at(-1)! - reference) / depth,
      restSpeedP99: lastSpeeds ? percentile(lastSpeeds, 0.99) : null, restSpeedMax: lastSpeeds ? percentile(lastSpeeds, 1) : null };
  }
  if (scene.id === 'slosh') {
    const measured = zeroCrossingPeriod(times, xcm), theory = sloshPeriod(scene.tank[0], SLOSH.depth);
    const amplitude = (values: number[]) => (Math.max(...values) - Math.min(...values)) / 2;
    const half = Math.floor(xcm.length / 2);
    return { ...base, periodSeconds: measured, theorySeconds: theory, periodRelativeError: measured === null ? null : Math.abs(measured - theory) / theory,
      amplitudeRatioSecondHalf: amplitude(xcm.slice(half)) / amplitude(xcm.slice(0, half)) };
  }
  const dam = damBreakError(times, front);
  return { ...base, damFrontMaxRelativeError: dam.maxRelativeError, damFrontPoints: dam.points,
    frontAt100ms: front[Math.round(0.1 / QUANTUM / scene.sampleEveryQuanta)] ?? null };
}

async function run(): Promise<unknown> {
  const params = new URLSearchParams(location.search);
  const variants = (params.get('variants') ?? 'mls20,pb5').split(',');
  const counts = (params.get('counts') ?? '16384,65536').split(',').map(Number);
  const scenes = (params.get('scenes') ?? 'rest,slosh,dam').split(',') as SpikeScene['id'][];
  const restSeconds = Number(params.get('rest') ?? 60);
  const withPerf = params.get('perf') !== '0';
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('WebGPU adapter unavailable');
  const device = await adapter.requestDevice({ requiredLimits: { maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize } });
  const results: RunResult[] = [];
  const log = (line: string) => { const element = document.getElementById('log'); if (element) element.textContent += line + '\n'; };
  for (const name of variants) for (const requested of counts) for (const sceneId of [...(withPerf ? ['perf'] : []), ...scenes]) {
    // ad-hoc PB spec: pb-<substeps>-<iterations>-<relaxation>-<viscosity>-<gridVolumeMix>
    const spec = /^pb-(\d+)-(\d+)-([\d.]+)-([\d.]+)-([\d.]+)$/.exec(name);
    // ad-hoc AP spec: ap-<substeps>-<sor sweeps>-<omega>-<kappa>[-<flip>]
    const apSpec = /^ap-(\d+)-(\d+)-([\d.]+)-([\d.]+)(?:-([\d.]+))?$/.exec(name);
    const variant: SpikeVariant | undefined = spec ? { kind: 'pb', substepsPerQuantum: Number(spec[1]), iterations: Number(spec[2]),
      relaxation: Number(spec[3]), viscosity: Number(spec[4]), gridVolumeMix: Number(spec[5]) }
      : apSpec ? { kind: 'ap', substepsPerQuantum: Number(apSpec[1]), iterations: Number(apSpec[2]), omega: Number(apSpec[3]), kappa: Number(apSpec[4]), flip: Number(apSpec[5] ?? 0) }
      : VARIANTS[name];
    if (!variant) throw new Error(`Unknown variant ${name}`);
    const scene = spikeScene(sceneId === 'perf' ? 'dam' : sceneId as SpikeScene['id'], restSeconds);
    const spike = new MpmSpike3d(device, variant, scene, requested);
    try {
      const { value, errors } = await gpuErrors(device, async () => {
        await spike.compile();
        return sceneId === 'perf' ? perf(device, spike) : physics(device, spike, scene);
      });
      const passes = variant.kind === 'mls' ? 4 * spike.substeps : variant.kind === 'ap' ? (5 + 2 * variant.iterations) * spike.substeps : variant.iterations * spike.substeps;
      const result = { variant: name, scene: sceneId, requested, particles: spike.count, dxMetres: spike.layout.dx,
        substeps: spike.substeps, passesPerQuantum: passes, metrics: value, errors };
      results.push(result);
      log(JSON.stringify(result));
    } finally { spike.dispose(); }
  }
  const info = adapter.info;
  return { status: 'done', adapter: { vendor: info.vendor, architecture: info.architecture, description: info.description }, results };
}

declare global { interface Window { __mpmSpike?: unknown } }
run().then(result => { window.__mpmSpike = result; }, error => { window.__mpmSpike = { status: 'fail', error: String(error instanceof Error ? error.stack ?? error.message : error) }; });
