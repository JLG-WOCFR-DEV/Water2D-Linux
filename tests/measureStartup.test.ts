import { describe, expect, it } from 'vitest';
// @ts-expect-error The measured CLI core is an intentionally dependency-free JavaScript module.
import { StartupUsageError, createStartupMarkdown, detectRenderedImage, hasRenderedImage, luminanceStandardDeviation, parseStartupArgs, percentile, summarizeNumbers, summarizeRouteRuns } from '../scripts/measureStartupCore.mjs';

function pixels(values: number[]) {
  return Uint8ClampedArray.from(values.flatMap(value => [value, value, value, 255]));
}

describe('statistiques de démarrage', () => {
  it('calcule médiane, p50, p95 et étendue par interpolation linéaire', () => {
    expect(percentile([40, 10, 30, 20], 0.5)).toBe(25);
    expect(percentile([0, 10, 20, 30, 40], 0.95)).toBe(38);
    expect(summarizeNumbers([40, Number.NaN, 10, 30, 20])).toEqual({
      count: 4, min: 10, median: 25, p50: 25, p95: 38.5, max: 40,
    });
  });

  it('agrège uniquement les répétitions valides', () => {
    const summary = summarizeRouteRuns([
      { valid: true, firstImageMs: 10, readyMs: 20, frameTiming: { p50: 2, p95: 3, max: 4 } },
      { valid: false, firstImageMs: 999, readyMs: 999, frameTiming: { p50: 999, p95: 999, max: 999 } },
      { valid: true, firstImageMs: 30, readyMs: 60, frameTiming: { p50: 4, p95: 6, max: 8 } },
    ]);
    expect(summary).toMatchObject({ validRuns: 2, totalRuns: 3 });
    expect(summary.firstImageMs).toMatchObject({ median: 20, min: 10, max: 30 });
    expect(summary.frameP95Ms).toMatchObject({ median: 4.5, min: 3, max: 6 });
  });
});

describe('détection de première image', () => {
  it('refuse une image uniforme et accepte un motif contrasté', () => {
    expect(luminanceStandardDeviation(pixels([80, 80, 80, 80]))).toBe(0);
    expect(hasRenderedImage(pixels([0, 255, 0, 255]))).toBe(true);
  });

  it('applique un seuil strict', () => {
    expect(luminanceStandardDeviation(pixels([96, 104]))).toBeCloseTo(4, 10);
    expect(hasRenderedImage(pixels([96, 104]), 4)).toBe(false);
    expect(hasRenderedImage(pixels([95, 105]), 4)).toBe(true);
  });

  it('retient la capture quand le canevas est uniforme', () => {
    expect(detectRenderedImage(pixels([80, 80]), pixels([0, 255]), 4)).toBe('screenshot');
    expect(detectRenderedImage(pixels([0, 255]), pixels([0, 255]), 4)).toBe('canvas');
    expect(detectRenderedImage(pixels([80, 80]), pixels([90, 90]), 4)).toBeNull();
  });
});

describe('arguments de la commande', () => {
  it('fournit les trois routes et valeurs par défaut', () => {
    const options = parseStartupArgs([]);
    expect(options).toMatchObject({ base: 'http://127.0.0.1:4186', repeat: 3, frames: 600 });
    expect(options.routes).toEqual([
      { id: 'legacy-3d', path: '/?mode=3d' },
      { id: 'legacy-2d', path: '/?mode=2d' },
      { id: 'next-water', path: '/?engine=next#/water' },
    ]);
  });

  it('remplace les routes par les routes personnalisées', () => {
    expect(parseStartupArgs([
      '--base', 'http://localhost:9000/', '--route', 'one=/?one', '--route', 'two=/two',
      '--repeat', '2', '--frames', '12', '--out', 'output/custom', '--chromium', '/chrome',
    ])).toEqual({
      base: 'http://localhost:9000', chromium: '/chrome', repeat: 2, frames: 12,
      out: 'output/custom', routes: [{ id: 'one', path: '/?one' }, { id: 'two', path: '/two' }],
    });
  });

  it('refuse les options inconnues et les valeurs invalides', () => {
    expect(() => parseStartupArgs(['--unknown'])).toThrow(StartupUsageError);
    expect(() => parseStartupArgs(['--repeat', '0'])).toThrow(/strictement positif/);
    expect(() => parseStartupArgs(['--route', 'missing-path'])).toThrow(/<id>=<chemin>/);
    expect(() => parseStartupArgs(['--route', 'same=/a', '--route', 'same=/b'])).toThrow(/uniques/);
  });
});

describe('rapport Markdown', () => {
  it('rend une ligne par route et montre timeout et invalid', () => {
    const routes = [
      { id: 'ok', path: '/ok', runs: [{ repeat: 1, valid: true, detection: 'screenshot', firstImageMs: 10, readyMs: 20,
        frameTiming: { p50: 16, p95: 18, max: 20 }, pageErrorCount: 0, gpuMessageCount: 1 }] },
      { id: 'failed', path: '/failed', runs: [
        { repeat: 1, valid: false, timeout: true },
        { repeat: 2, valid: false, invalid: 'hidden' },
      ] },
    ].map(route => ({ ...route, summary: summarizeRouteRuns(route.runs) }));
    const markdown = createStartupMarkdown({ startedAt: '2026-10-14', commit: 'abc', routes });
    expect(markdown).toContain('| ok | 1/1 | valid |');
    expect(markdown).toContain('| failed | 0/2 | timeout, invalid: hidden |');
    expect(markdown).toContain('| 1 | valid | screenshot |');
    expect(markdown).toContain('## ok');
    expect(markdown).toContain('## failed');
  });
});
