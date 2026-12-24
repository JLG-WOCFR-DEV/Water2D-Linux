import { describe, expect, it } from 'vitest';
import {
  barSteps,
  bytesBefore,
  markdownTable,
  parseLoadBenchArgs,
  resourceKind,
  routeHash,
  stageDurations,
} from '../scripts/loadBenchCore.mjs';

const entry = (name: string, transferSize: number, responseEnd: number, entryType = 'resource') => ({
  name,
  entryType,
  transferSize,
  decodedBodySize: 2 * transferSize,
  responseEnd,
});

describe('A4 load bench', () => {
  it('parses its options and refuses a sub-folder on the Vite server', () => {
    expect(parseLoadBenchArgs(['--routes', 'atelier,miel', '--gpu-idle'])).toMatchObject({
      routes: ['atelier', 'miel'],
      gpuIdle: true,
      server: 'vite',
      prefix: '/',
    });
    expect(parseLoadBenchArgs(['--server', 'static', '--prefix', '/a/b/'])).toMatchObject({
      server: 'static',
      prefix: '/a/b/',
    });
    expect(() => parseLoadBenchArgs(['--prefix', '/a/'])).toThrow(/static/);
    expect(() => parseLoadBenchArgs(['--caches', 'hot'])).toThrow();
    expect(routeHash('atelier')).toBe('#/atelier');
    expect(routeHash('miel')).toBe('#/play/miel');
  });

  it('sums what arrived before ready per asset family, and lists what came after', () => {
    expect(resourceKind('http://h/assets/atelier-x.hdr')).toBe('hdr');
    expect(resourceKind('http://h/sub/assets/table_albedo-y.jpg')).toBe('table');
    expect(resourceKind('http://h/assets/calme-z.jpg')).toBe('thumbnail');
    const bytes = bytesBefore(
      [
        entry('http://h/', 300, 10, 'navigation'),
        entry('http://h/assets/a.js', 1000, 50),
        entry('http://h/assets/atelier.hdr', 5000, 900),
        entry('http://h/assets/ForcesPanel.js', 70, 1200),
      ],
      1000,
    );
    expect(bytes.total).toEqual({ transfer: 6300, decoded: 12600, count: 3 });
    expect(bytes.byKind.hdr.transfer).toBe(5000);
    expect(bytes.late).toMatchObject({ transfer: 70, count: 1, urls: ['/assets/ForcesPanel.js'] });
  });

  it('times each loading stage up to ready and counts the percentages the bar showed', () => {
    const transitions = [
      { at: 100, stage: 'GPU', percent: 0 },
      { at: 130, stage: 'Eau', percent: 10 },
      { at: 900, stage: 'Eau', percent: 50 },
      { at: 1900, stage: 'Image', percent: 96 },
    ];
    expect(stageDurations(transitions, 2000)).toEqual({
      beforeLoading: 100,
      stages: [
        { stage: 'GPU', startMs: 100, durationMs: 30 },
        { stage: 'Eau', startMs: 130, durationMs: 1770 },
        { stage: 'Image', startMs: 1900, durationMs: 100 },
      ],
    });
    expect(barSteps(transitions)).toEqual({ GPU: 1, Eau: 2, Image: 1 });
    const run = {
      route: 'atelier',
      cache: 'cold',
      readyAt: 2000,
      pipelines: { created: 240 },
      bytes: bytesBefore([entry('http://h/assets/a.hdr', 2e6, 5)], 2000),
    };
    expect(markdownTable([run], { qualified: false })).toContain(
      '| atelier | cold | 2,00 | 4,00 | 2,00 | 0 | 0 | 0 | 0 | 240 | non mesuré (2,0) |',
    );
  });
});
