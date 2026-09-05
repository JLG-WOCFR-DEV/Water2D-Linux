import { measurePhysicalDrift, type PhysicalState } from '../src/benchmark';
import { Sim, S } from '../src/sim';

export const LONGRUN_SCENE_IDS = ['rest', 'dam-break', 'rotation', 'impact'] as const;
export type LongrunSceneId = typeof LONGRUN_SCENE_IDS[number];

export interface LongrunOptions {
  steps: number;
  particles: number;
  seed: number;
  sampleEvery?: number;
}

interface ScalarSummary {
  count: number;
  min: number;
  p50: number;
  p95: number;
  max: number;
  mean: number;
}

function summary(values: readonly number[]): ScalarSummary {
  const sorted = values.filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (sorted.length === 0) return { count: 0, min: 0, p50: 0, p95: 0, max: 0, mean: 0 };
  const quantile = (q: number) => {
    const rank = (sorted.length - 1) * q;
    const lo = Math.floor(rank), hi = Math.ceil(rank);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
  };
  return {
    count: sorted.length,
    min: sorted[0],
    p50: quantile(0.5),
    p95: quantile(0.95),
    max: sorted[sorted.length - 1],
    mean: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
  };
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

function makeSim(particles: number, seed: number): Sim {
  const previousRandom = Math.random;
  Math.random = seededRandom(seed);
  try {
    const sim = new Sim(960, 600);
    sim.maxN = particles;
    sim.spawn(1);
    sim.hole.w = 0;
    sim.tap.on = false;
    return sim;
  } finally {
    Math.random = previousRandom;
  }
}

function configureScenario(sim: Sim, scene: LongrunSceneId): void {
  const tank = sim.tank;
  if (scene === 'dam-break'){
    const columns = Math.max(4, Math.ceil(Math.sqrt(sim.N * 0.7)));
    const x0 = tank.L + S * 1.5;
    const y0 = tank.floor - S * 1.5;
    for (let i = 0; i < sim.N; i++){
      const column = i % columns, row = Math.floor(i / columns);
      sim.px[i] = x0 + column * S;
      sim.py[i] = y0 - row * S;
      sim.vx[i] = 0;
      sim.vy[i] = 0;
    }
  } else if (scene === 'rotation'){
    const cx = (tank.L + tank.R) * 0.5;
    const cy = (tank.top + tank.floor) * 0.5;
    const omega = 0.85;
    for (let i = 0; i < sim.N; i++){
      sim.vx[i] = -(sim.py[i] - cy) * omega;
      sim.vy[i] = (sim.px[i] - cx) * omega;
    }
  } else if (scene === 'impact'){
    const body = sim.dropBody(1, (tank.L + tank.R) * 0.5, Math.max(36, tank.top - 90), 28);
    body.vy = 720;
  }
}

function finiteState(sim: Sim): boolean {
  for (let i = 0; i < sim.N; i++){
    if (![sim.px[i], sim.py[i], sim.vx[i], sim.vy[i], sim.lam[i]].every(Number.isFinite)) return false;
  }
  return sim.bodies.every(body =>
    [body.x, body.y, body.vx, body.vy, body.ang, body.angV].every(Number.isFinite)
  );
}

function densityError(state: PhysicalState): number {
  return Number.isFinite(state.meanDensity) ? Math.abs((state.meanDensity ?? 0) - 1000) / 1000 : Number.NaN;
}

export function runLongrunScene(scene: LongrunSceneId, options: LongrunOptions) {
  const sim = makeSim(options.particles, options.seed);
  configureScenario(sim, scene);
  const initial = sim.getPhysicalState();
  const densityErrors = [densityError(initial)];
  const sampleEvery = Math.max(1, options.sampleEvery ?? Math.ceil(options.steps / 20));
  let finite = finiteState(sim);
  const started = performance.now();
  for (let step = 0; step < options.steps; step++){
    sim.step(1 / 120);
    if ((step + 1) % sampleEvery === 0 || step + 1 === options.steps){
      finite &&= finiteState(sim);
      densityErrors.push(densityError(sim.getPhysicalState()));
    }
  }
  const runtimeMs = performance.now() - started;
  const final = sim.getPhysicalState();
  const drift = measurePhysicalDrift(initial, final);
  const volumeDrift = Math.abs(drift.totalVolume?.relativeDelta ?? Number.POSITIVE_INFINITY);
  const countConserved = final.particleCount === initial.particleCount;
  const exactCountRequired = scene !== 'impact';
  const failures: string[] = [];
  if (!finite) failures.push('NaN ou infini détecté');
  if (exactCountRequired && !countConserved) failures.push('compte de particules modifié en domaine fermé');
  if (volumeDrift > 0.01) failures.push('dérive de volume > 1 %');
  if (!Number.isFinite(final.meanDensity) || (final.meanDensity ?? 0) <= 0) failures.push('densité finale invalide');
  return {
    id: scene,
    steps: options.steps,
    particles: initial.particleCount ?? 0,
    dt: 1 / 120,
    runtimeMs,
    initial,
    final,
    drift,
    densityRelativeError: summary(densityErrors),
    countConserved,
    exactCountRequired,
    finite,
    failures,
    ok: failures.length === 0,
  };
}

export function createLongrunReport(options: LongrunOptions) {
  const scenes = LONGRUN_SCENE_IDS.map((scene, index) =>
    runLongrunScene(scene, { ...options, seed: (options.seed + index * 0x9e37_79b9) >>> 0 })
  );
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    environment: { runtime: `Node ${process.version}`, platform: `${process.platform}/${process.arch}` },
    options,
    scenes,
    totals: {
      scenes: scenes.length,
      steps: scenes.reduce((sum, scene) => sum + scene.steps, 0),
      succeeded: scenes.filter(scene => scene.ok).length,
      failed: scenes.filter(scene => !scene.ok).length,
      runtimeMs: scenes.reduce((sum, scene) => sum + scene.runtimeMs, 0),
    },
  };
}
