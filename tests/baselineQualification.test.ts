import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { qualifyBaselineRuns, RF03_SCENES, validateBaselineRaw } from '../scripts/baselineQualificationCore.mjs';

const summary = (value: number) => ({ samples: 600, p50: value, p95: value, mean: value });

function fixture() {
  const fixtures = RF03_SCENES.map(id => ({ id,
    mode: id.startsWith('2d-') ? '2d' : id.startsWith('flex-') ? 'flex' : '3d',
    action: 'fixture', pcount: 3200 }));
  const fixtureManifestText = JSON.stringify(fixtures);
  const fixtureHash = createHash('sha256').update(fixtureManifestText).digest('hex');
  const packet = () => ({ live: { intervals: Array(600).fill(20) }, raw: Array.from({ length: 600 }, (_, index) => {
    const begin = 10_000_000_000_000_000n + BigInt(index) * 100_000_000n;
    return { wallMs: 12, profile: {
      simulation: [{ name: 'solve', ms: 4 }], renderer: [{ name: 'shade', ms: 10 }], sharedDevice: true,
      endpoints: { simulation: [{ name: 'solve', beginNs: String(begin), endNs: String(begin + 4_000_000n) }],
        renderer: [{ name: 'shade', beginNs: String(begin + 2_000_000n), endNs: String(begin + 12_000_000n) }] },
      envelope: { samples: 2, beginNs: String(begin), endNs: String(begin + 12_000_000n), spanMs: 12, unionMs: 12, sumMs: 14, overlapMs: 2 },
    } };
  }) });
  const run = (number: number) => ({ schema: 1, run: number, frames: 600, status: 'measured', seed: 123,
    startedAt: `2026-10-11T0${number}:00:00Z`, finishedAt: `2026-10-11T0${number}:30:00Z`,
    isolated: true, concurrentBefore: [] as unknown[], concurrentAfter: [] as unknown[], sourceChanges: [],
    concurrentDuring: RF03_SCENES.map(id => ({ afterScene: id, at: '2026-10-11T01:15:00Z',
      loads: [] as unknown[], error: undefined as string | undefined })),
    sourceCommit: 'a'.repeat(40), fixtureManifestText,
    sources: { 'src/main.ts': 'b'.repeat(64),
      'docs/refonte-2026-10/baseline/scenes.json': fixtureHash } as Record<string, string>,
    chromium: '153.0.0.0', viewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
    hardware: { devices: [{ vendorString: 'Apple', deviceString: 'Apple M4' }], auxAttributes: { glRenderer: 'Apple Metal' } },
    methodology: { gpu: 'native endpoints', live: 'renderer submissions' },
    scenes: RF03_SCENES.map(id => ({ id, status: 'measured', fixedFrames: 600, solverSubsteps: 1200,
      appleMetal: true, isolated: true, errors: [], limits: [], missingWrites: 0, missingPasses: [],
      profileComplete: true, gpuTimelineComplete: true,
      requested: fixtures.find(fixture => fixture.id === id)!, image: `${id}.png`, uiImage: `${id}-ui.png`,
      adapter: { vendor: 'apple', architecture: 'metal-3', description: '' },
      liveFrameMs: summary(20), completedWallMs: summary(12), observedFps: 50,
      gpuPassMs: { 'simulation.solve': summary(4), 'renderer.shade': summary(10) },
      memory: { residentBytes: 10000, peakBytes: 10000, unknownFormats: [] },
      health: { particleCount: 3200, ready: true, queuePending: false, fatalGpuError: null, rendererError: null, simulationError: null },
    })),
  });
  const first = run(1), second = run(2), p1 = packet(), p2 = packet();
  return { first, second, raw: [Object.fromEntries(RF03_SCENES.map(id => [id, p1])), Object.fromEntries(RF03_SCENES.map(id => [id, p2]))] };
}

describe('RF-03 recorded evidence qualification', () => {
  it('accepts twelve complete, repeatable packets with native overlapping timestamps, without closing G0', () => {
    const { first, second, raw } = fixture();
    const report = qualifyBaselineRuns(first, second, raw);
    expect(report.failures).toEqual([]);
    expect(report).toMatchObject({ status: 'pass', frames: 600, tolerance: 0.1, rf03Closed: false });
    expect(report.scenes).toHaveLength(12);
    expect(report.remainingReview).toContain('Continuous machine isolation beyond Portly scene-boundary snapshots');
  });

  it.each(['missing', 'duplicate', 'unavailable'] as const)('refuses a %s twelfth scene', variant => {
    const { first, second, raw } = fixture();
    if (variant === 'missing') second.scenes.pop();
    else if (variant === 'duplicate') second.scenes[11] = second.scenes[10];
    else second.scenes[11].requested.action = 'unavailable';
    expect(qualifyBaselineRuns(first, second, raw).status).toBe('fail');
  });

  it.each(['before', 'after', 'between', 'observation-error', 'unconfirmed'] as const)('refuses %s isolation even with measured run status', variant => {
    const { first, second, raw } = fixture();
    if (variant === 'before') second.concurrentBefore.push({ id: 'other-project' });
    else if (variant === 'after') second.concurrentAfter.push({ id: 'other-project' });
    else if (variant === 'between') second.concurrentDuring[5].loads.push({ id: 'intermittent-project' });
    else if (variant === 'observation-error') second.concurrentDuring[5].error = 'Portly unavailable';
    else second.isolated = false;
    expect(qualifyBaselineRuns(first, second, raw).failures).toContain('run-2: isolation false, absent or concurrent loads recorded');
  });

  it.each(['extra-path', 'different-hash'] as const)('rejects %s between frozen source inventories', variant => {
    const { first, second, raw } = fixture();
    second.sources[variant === 'extra-path' ? 'src/new.ts' : 'src/main.ts'] = 'c'.repeat(64);
    expect(qualifyBaselineRuns(first, second, raw).failures).toContain('Source path sets or SHA-256 differ between runs');
  });

  it('binds every measured scene to the frozen fixture manifest', () => {
    const { first, second, raw } = fixture();
    second.scenes[0].requested.action = 'rest';
    const report = qualifyBaselineRuns(first, second, raw);
    expect(report.scenes[0].failures).toContain('run-2: measured fixture differs from frozen manifest');
  });

  it('rejects missing, modified or non-executable frozen fixture manifests', () => {
    const { first, second, raw } = fixture();
    first.sources['docs/refonte-2026-10/baseline/scenes.json'] = '0'.repeat(64);
    expect(qualifyBaselineRuns(first, second, raw).failures)
      .toContain('run-1: fixture manifest SHA-256 differs from frozen source');
    first.fixtureManifestText = '';
    expect(qualifyBaselineRuns(first, second, raw).failures)
      .toContain('run-1: fixture manifest text absent or oversized');
    const wrongMode = JSON.parse(second.fixtureManifestText);
    wrongMode[0].mode = '3d';
    first.fixtureManifestText = JSON.stringify(wrongMode);
    first.sources['docs/refonte-2026-10/baseline/scenes.json'] =
      createHash('sha256').update(first.fixtureManifestText).digest('hex');
    expect(qualifyBaselineRuns(first, second, raw).failures)
      .toContain('run-1: twelve executable RF-03 fixtures required in frozen manifest');
    const historical = readFileSync('docs/refonte-2026-10/baseline/scenes.json', 'utf8');
    first.fixtureManifestText = historical;
    first.sources['docs/refonte-2026-10/baseline/scenes.json'] =
      createHash('sha256').update(historical).digest('hex');
    expect(qualifyBaselineRuns(first, second, raw).failures)
      .toContain('run-1: twelve executable RF-03 fixtures required in frozen manifest');
  });

  it('refuses a short smoke and overlapping runs', () => {
    const { first, second, raw } = fixture();
    second.frames = 30; second.startedAt = first.startedAt;
    const report = qualifyBaselineRuns(first, second, raw);
    expect(report.failures).toContain('run-2: complete measured run required');
    expect(report.failures).toContain('Runs overlap or their chronological order is invalid');
  });

  it('rejects absent native endpoints despite complete declared summaries', () => {
    const { first, raw } = fixture();
    raw[0]['2d-repos'].raw[5].profile.endpoints.renderer = [];
    expect(validateBaselineRaw(first.scenes[0], raw[0]['2d-repos'])).toContain('Controlled frame 6: renderer timestamps incomplete');
  });

  it('rejects fabricated timing summaries and reversed native endpoints', () => {
    const { first, raw } = fixture();
    first.scenes[0].liveFrameMs.p95 = 1;
    const edge = raw[0]['2d-repos'].raw[0].profile.endpoints.renderer[0];
    edge.endNs = String(BigInt(edge.beginNs) - 1n);
    const failures = validateBaselineRaw(first.scenes[0], raw[0]['2d-repos']);
    expect(failures).toContain('Cadence summary differs from raw intervals');
    expect(failures).toContain('Controlled frame 1: renderer duration differs from endpoints');
  });

  it('refuses zero percentiles instead of silently treating them as repeatable', () => {
    const { first, second, raw } = fixture();
    first.scenes[0].gpuPassMs['renderer.shade'] = summary(0);
    second.scenes[0].gpuPassMs['renderer.shade'] = summary(0);
    const report = qualifyBaselineRuns(first, second, raw);
    expect(report.status).toBe('fail');
    expect(report.scenes[0].repeatability.comparisons.find(item => item.metric === 'renderer.shade.p95')).toMatchObject({ ok: false, relativeDifference: null });
  });

  it('checks additional displayed numbers and keeps the first-run denominator', () => {
    const { first, second, raw } = fixture();
    second.scenes[0].memory.peakBytes = 11100;
    const report = qualifyBaselineRuns(first, second, raw);
    expect(report.status).toBe('fail');
    expect(report.scenes[0].repeatability.comparisons.find(item => item.metric === 'memory.peakBytes')).toMatchObject({ ok: false, relativeDifference: 0.11 });
  });

  it('refuses a p95 regression even when the median remains identical', () => {
    const { first, second, raw } = fixture();
    second.scenes[0].gpuPassMs['renderer.shade'].p95 = 12;
    const report = qualifyBaselineRuns(first, second, raw);
    expect(report.scenes[0].repeatability.comparisons.find(item => item.metric === 'renderer.shade.p50')).toMatchObject({ ok: true });
    expect(report.scenes[0].repeatability.comparisons.find(item => item.metric === 'renderer.shade.p95')).toMatchObject({ ok: false, relativeDifference: 0.2 });
  });

  it('rejects device mismatch and missing raw artifacts', () => {
    const { first, second } = fixture();
    second.hardware.devices[0].deviceString = 'Apple M5';
    const report = qualifyBaselineRuns(first, second);
    expect(report.failures).toContain('GPU or Chromium identity differs between runs');
    expect(report.scenes[0].failures).toContain('run-1: 600 cadence intervals and controlled packets required');
  });

  it('never overwrites an existing output directory, even before reading the inputs', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'rf03-existing-'));
    const sentinel = path.join(directory, 'qualification.json');
    writeFileSync(sentinel, 'historical evidence');
    try {
      expect(() => execFileSync(process.execPath, ['scripts/baseline-qualify.mjs', '--run1', 'missing-1.json',
        '--run2', 'missing-2.json', '--output', directory], { stdio: 'pipe' })).toThrow();
      expect(readFileSync(sentinel, 'utf8')).toBe('historical evidence');
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });

  it('writes a refusal report in a new directory without altering incomplete input manifests', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'rf03-refusal-'));
    const first = path.join(directory, 'first.json'), second = path.join(directory, 'second.json');
    const output = path.join(directory, 'new-report');
    writeFileSync(first, '{}'); writeFileSync(second, '{}');
    try {
      const processResult = spawnSync(process.execPath, ['scripts/baseline-qualify.mjs', '--run1', first,
        '--run2', second, '--output', output], { encoding: 'utf8' });
      expect(processResult.status).toBe(1);
      expect(JSON.parse(readFileSync(path.join(output, 'qualification.json'), 'utf8'))).toMatchObject({ status: 'fail', rf03Closed: false });
      expect(readFileSync(first, 'utf8')).toBe('{}');
      expect(readFileSync(second, 'utf8')).toBe('{}');
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
});
