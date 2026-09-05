import { describe, expect, it } from 'vitest';
import {
  BENCHMARK_SCENES,
  DEFAULT_WARMUP_FRAMES,
  PRODUCT_PRESET_CONTRACT,
  PRODUCT_PRESET_SCENE_IDS,
  benchmarkScenePath,
  benchmarkSeed,
  createBenchmarkReport,
  createBenchmarkSummary,
  summarizeNumbers,
  summarizeVariation,
} from '../scripts/benchmarkCore.mjs';

describe('manifeste des benchmarks', () => {
  it('déclare des identifiants uniques et les trois modes produit', () => {
    const ids = BENCHMARK_SCENES.map(scene => scene.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(BENCHMARK_SCENES.map(scene => scene.mode)).toEqual(expect.arrayContaining([
      '2d-cpu', '2d-gpu', '3d-pbf', '3d-flex',
    ]));
  });

  it('chauffe assez longtemps par défaut pour stabiliser le JIT CPU', () => {
    expect(DEFAULT_WARMUP_FRAMES).toBe(120);
  });

  it('déclare les quatre presets dans les trois modes produit', () => {
    expect(PRODUCT_PRESET_SCENE_IDS).toHaveLength(12);
    expect(PRODUCT_PRESET_CONTRACT.map(scene => scene.mode)).toEqual(expect.arrayContaining([
      '2d-gpu', '3d-pbf', '3d-flex',
    ]));
    expect(PRODUCT_PRESET_CONTRACT.map(scene => scene.preset)).toEqual(expect.arrayContaining([
      'low', 'med', 'high', 'ultra',
    ]));
    for (const expected of PRODUCT_PRESET_CONTRACT) {
      const scene = BENCHMARK_SCENES.find(candidate => candidate.id === expected.id)!;
      expect(scene.query).toMatchObject({ preset: expected.preset, selftest: '3' });
    }
  });

  it('construit une URL canonique et n’autorise le logiciel qu’explicitement', () => {
    const scene = BENCHMARK_SCENES.find(candidate => candidate.id === 'rest-3d-pbf')!;
    expect(benchmarkScenePath(scene)).toBe('/?mode=3d&selftest=90&benchmark=rest-3d-pbf');
    expect(benchmarkScenePath(scene, true)).toBe('/?mode=3d&selftest=90&benchmark=rest-3d-pbf&force=');
    expect(benchmarkScenePath(scene, false, 20)).toBe('/?mode=3d&selftest=90&warmup=20&benchmark=rest-3d-pbf');
    expect(benchmarkScenePath(scene, false, 20, { renderstride: 4 })).toBe(
      '/?mode=3d&selftest=90&warmup=20&benchmark=rest-3d-pbf&renderstride=4',
    );
    expect(benchmarkScenePath(scene, false, 0, { iterations: 2 })).toBe(
      '/?mode=3d&selftest=90&benchmark=rest-3d-pbf&iterations=2',
    );
    expect(benchmarkScenePath(scene, false, 0, { iterations: 4 })).toBe(
      '/?mode=3d&selftest=90&benchmark=rest-3d-pbf&iterations=4',
    );
    expect(benchmarkScenePath(scene, false, 0, { subgroups: '' })).toBe(
      '/?mode=3d&selftest=90&benchmark=rest-3d-pbf&subgroups=',
    );
    expect(benchmarkScenePath(scene, false, 0, { rhoscale: 1.2 })).toBe(
      '/?mode=3d&selftest=90&benchmark=rest-3d-pbf&rhoscale=1.2',
    );
    expect(benchmarkScenePath(scene, false, 0, { ipbf: '' })).toBe(
      '/?mode=3d&selftest=90&benchmark=rest-3d-pbf&ipbf=',
    );
    expect(benchmarkScenePath(scene, false, 0, { ipbf: '', ipbfinterior: '' })).toBe(
      '/?mode=3d&selftest=90&benchmark=rest-3d-pbf&ipbf=&ipbfinterior=',
    );
    expect(benchmarkScenePath(scene, false, 0, { ipbf: '', ipbfnodamping: '' })).toBe(
      '/?mode=3d&selftest=90&benchmark=rest-3d-pbf&ipbf=&ipbfnodamping=',
    );
  });

  it('conserve une scène de stress 3D explicite hors du jeu par défaut', () => {
    const scene = BENCHMARK_SCENES.find(candidate => candidate.id === 'stress-3d-pbf')!;
    expect(benchmarkScenePath(scene)).toContain('pcount=12000');
  });

  it('expose le jalon 100 k avec un seul sous-pas', () => {
    const scene = BENCHMARK_SCENES.find(candidate => candidate.id === 'scale-100k-3d-pbf')!;
    expect(benchmarkScenePath(scene)).toContain('pcount=100000');
    expect(scene.query).toMatchObject({ fast: '' });
  });

  it('expose la vidange et la réémission pour qualifier la compaction 100 k', () => {
    const scene = BENCHMARK_SCENES.find(candidate => candidate.id === 'compact-100k-3d-pbf')!;
    const path = benchmarkScenePath(scene);
    expect(path).toContain('pcount=100000');
    expect(path).toContain('drain=');
    expect(path).toContain('tap=');
  });

  it('expose un profil 80 k non batché pour comparer les variantes de scan', () => {
    const scene = BENCHMARK_SCENES.find(candidate => candidate.id === 'scan-80k-3d-pbf')!;
    expect(benchmarkScenePath(scene)).toContain('pcount=80000');
    expect(scene.query).toMatchObject({ fast: '' });
  });

  it('expose le redimensionnement à chaud 12 k vers 100 k', () => {
    const scene = BENCHMARK_SCENES.find(candidate => candidate.id === 'resize-12k-to-100k-3d-pbf')!;
    expect(benchmarkScenePath(scene)).toContain('pcount=12000');
    expect(benchmarkScenePath(scene)).toContain('resize=100000');
  });

  it('expose le basculement à chaud SSFR vers billboards', () => {
    const scene = BENCHMARK_SCENES.find(candidate => candidate.id === 'renderer-switch-3d-pbf')!;
    expect(scene.query).toMatchObject({
      renderer: 'ssfr',
      rendererswitch: 'billboard',
      warmup: '30',
    });
  });

  it('expose le benchmark heightfield 256² avec impact et objet', () => {
    const scene = BENCHMARK_SCENES.find(candidate => candidate.id === 'heightfield-calm-3d-pbf')!;
    expect(scene.query).toMatchObject({
      renderer: 'heightfield', heightfieldimpact: '', heightfieldlatebody: '', pcount: '6000',
    });
    expect(benchmarkScenePath(scene)).toContain('renderer=heightfield');
  });

  it('conserve les diagnostics heightfield dans le rapport compact', () => {
    const report = createBenchmarkReport({
      runs: [{
        sceneId: 'heightfield-calm-3d-pbf', runIndex: 0, seed: 1, durationMs: 10, ok: true,
        result: { frameTimes: [1], heightfield: { waveObserved: true, final: { resolution: 256 } } },
      }],
    });
    expect(report.scenes[0].runs[0].heightfield).toMatchObject({
      waveObserved: true, final: { resolution: 256 },
    });
  });

  it('conserve le preset et ses réglages effectifs dans le rapport compact', () => {
    const expected = PRODUCT_PRESET_CONTRACT[0];
    const preset = { id: expected.preset, controls: expected.controls, effective: expected.effective };
    const report = createBenchmarkReport({
      runs: [{
        sceneId: expected.id, runIndex: 0, seed: 1, durationMs: 10, ok: true,
        result: { frameTimes: [1], preset },
      }],
    });
    expect(report.scenes[0].runs[0].preset).toEqual(preset);
  });

  it('expose une capture heightfield courte dédiée aux termes optiques', () => {
    const scene = BENCHMARK_SCENES.find(candidate => candidate.id === 'heightfield-optics-3d-pbf')!;
    expect(scene.frames).toBe(30);
    expect(scene.query).toMatchObject({ renderer: 'heightfield', heightfieldimpact: '', selftest: '30' });
  });

  it('versionne les cinq scènes de réalisme V25 à 6 000 particules', () => {
    const realism = BENCHMARK_SCENES.filter(scene => scene.family === 'pbf-realism');
    expect(realism.map(scene => scene.id)).toEqual([
      'realism-rest-3d-pbf',
      'realism-wall-impact-3d-pbf',
      'realism-duck-wake-3d-pbf',
      'realism-ball-waterline-3d-pbf',
      'realism-cutaway-splash-3d-pbf',
    ]);
    expect(realism.every(scene => scene.query.pcount === '6000' && scene.query.selftest === '120')).toBe(true);
  });

  it('expose le basculement SSFR vers heightfield avec continuité PBF', () => {
    const scene = BENCHMARK_SCENES.find(candidate => candidate.id === 'heightfield-switch-3d-pbf')!;
    expect(scene.query).toMatchObject({
      renderer: 'ssfr', rendererswitch: 'heightfield', warmup: '30', pcount: '6000',
    });
  });

  it('expose les quatre scénarios physiques GPU canoniques sur 10 000 pas', () => {
    const scenes = BENCHMARK_SCENES.filter(scene => scene.id.startsWith('gpu-longrun-'));
    expect(scenes.map(scene => scene.query.gpulongrun)).toEqual([
      'rest', 'dam-break', 'rotation', 'impact',
    ]);
    for (const scene of scenes) {
      expect(scene.frames).toBe(10_000);
      expect(scene.query).toMatchObject({ steps: '10000', pcount: '6000', fast: '' });
    }
  });

  it('produit des graines déterministes distinctes par scène et run', () => {
    expect(benchmarkSeed(42, 'rest-2d-cpu', 0)).toBe(benchmarkSeed(42, 'rest-2d-cpu', 0));
    expect(benchmarkSeed(42, 'rest-2d-cpu', 0)).not.toBe(benchmarkSeed(42, 'rest-2d-cpu', 1));
    expect(benchmarkSeed(42, 'rest-2d-cpu', 0)).not.toBe(benchmarkSeed(42, 'rest-3d-pbf', 0));
  });
});

describe('rapport JSON multi-runs', () => {
  it('agrège uniquement les timings des runs valides et conserve les échecs', () => {
    const report = createBenchmarkReport({
      baseSeed: 42,
      runsPerScene: 3,
      environment: { adapter: 'test' },
      runs: [
        {
          sceneId: 'rest-2d-cpu', runIndex: 1, seed: 2, ok: true, durationMs: 30,
          result: {
            frameTimes: [3, 5], frameTiming: { count: 2 }, physical: { densityError: 0.1 },
            solver: 'ipbf',
            constraintIterations: 3,
            adaptiveIterations: false,
            ipbfInteriorTension: true,
            ipbfDamping: true,
            cpuSolveTiming: { count: 2, p50: 2, p95: 2.5 },
            renderParticleLod: { sourceCount: 100000, renderedCount: 25000, stride: 4 },
            vorticityPassActive: false,
            hierarchicalAliveScanActive: true,
            subgroupScanActive: true,
            capacity: 100000,
            capacityResizeCount: 1,
            capacityTransition: { changed: true, previousCapacity: 12000, capacity: 100000 },
            aliveCompaction: { hierarchicalSteps: 180, emittedTotal: 42, capacity: 100000 },
            gpuLongrun: { scene: 'rest', steps: 10000 },
            gpuTimestampSupported: true, gpuPassTiming: { solve: { p95: 0.5 } },
          },
        },
        {
          sceneId: 'rest-2d-cpu', runIndex: 0, seed: 1, ok: true, durationMs: 10,
          result: { frameTimes: [1, 2], physical: { initial: { particleCount: 2 } } },
        },
        {
          sceneId: 'rest-2d-cpu', runIndex: 2, seed: 3, ok: false, durationMs: 100,
          error: 'timeout', result: { frameTimes: [100] },
        },
      ],
    }) as any;

    expect(report.totals).toEqual({ scenes: 1, runs: 3, succeeded: 2, failed: 1 });
    expect(report.scenes[0].wallTimeMs).toMatchObject({ count: 2, p50: 20, max: 30 });
    expect(report.scenes[0].frameTimeMs).toMatchObject({ count: 4, p50: 2.5, max: 5 });
    expect(report.scenes[0].runs.map((run: any) => run.index)).toEqual([0, 1, 2]);
    expect(report.scenes[0].runs[2].error).toBe('timeout');
    expect(report.scenes[0].runs[1]).toMatchObject({
      solver: 'ipbf',
      constraintIterations: 3,
      adaptiveIterations: false,
      ipbfInteriorTension: true,
      ipbfDamping: true,
      gpuTimestampSupported: true,
      gpuPassTiming: { solve: { p95: 0.5 } },
      cpuSolveTiming: { p50: 2, p95: 2.5 },
      renderParticleLod: { sourceCount: 100000, renderedCount: 25000, stride: 4 },
      vorticityPassActive: false,
      hierarchicalAliveScanActive: true,
      subgroupScanActive: true,
      capacity: 100000,
      capacityResizeCount: 1,
      capacityTransition: { changed: true, previousCapacity: 12000, capacity: 100000 },
      aliveCompaction: { hierarchicalSteps: 180, emittedTotal: 42, capacity: 100000 },
      gpuLongrun: { scene: 'rest', steps: 10000 },
    });
  });

  it('est stable à entrée identique et filtre les nombres invalides', () => {
    expect(summarizeNumbers([2, Number.NaN, -1, 4])).toEqual({
      count: 2, min: 2, p50: 3, p95: 3.9, max: 4, mean: 3,
    });
    const input = { runs: [], environment: { browser: 'test' }, baseSeed: 7, runsPerScene: 1 };
    expect(JSON.stringify(createBenchmarkReport(input))).toBe(JSON.stringify(createBenchmarkReport(input)));
  });

  it('publie une dispersion inter-runs et vérifie le seuil de 5 %', () => {
    expect(summarizeVariation([9.8, 10, 10.2])).toMatchObject({
      count: 3,
      mean: 10,
      cvPct: 1.632993,
      tolerancePct: 5,
      stable: true,
    });
    expect(summarizeVariation([8, 10, 12]).stable).toBe(false);
    expect(summarizeVariation([10]).stable).toBeNull();
  });

  it('résume aussi un ancien rapport sans rejouer Chromium', () => {
    const summary = createBenchmarkSummary({
      schemaVersion: 1,
      environment: { browser: 'test' },
      scenes: [{
        id: 'rest-3d-pbf',
        runs: [
          { ok: true, frameTiming: { p50: 10, p95: 12 } },
          { ok: true, frameTiming: { p50: 10.1, p95: 12.1 } },
          { ok: false, frameTiming: { p50: 99, p95: 99 } },
        ],
      }],
    });
    expect(summary.totals).toEqual({ scenes: 1, runs: 2, stableScenes: 1, unstableScenes: 0 });
    expect(summary.scenes[0].frameP95.stable).toBe(true);
  });
});
