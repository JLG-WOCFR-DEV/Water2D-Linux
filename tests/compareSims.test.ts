import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import experiences from '../src/next/content/experiences.json';
import { GATE_SCENE_IDS } from '../src/next/content/scenes';
import { capturePlan, comparisonExitCode, comparisonJson, createComparisonHtml, createComparisonReport, gateSceneIdsFromSource, parseCompareArgs, type CaptureResult } from '../scripts/compareSimsCore.mjs';

const options = parseCompareArgs([]);
const plan = capturePlan(options, GATE_SCENE_IDS, experiences.experiences);
const captures = (): CaptureResult[] => plan.map(target => ({ ...target, ready: true, readyMs: 10, visibility: 'visible', errors: [] }));
const metadata = { base: options.base, settleSeconds: 5, startedAt: '2026-10-16T12:00:00Z', browserVersion: 'test browser' };

describe('comparison core', () => {
  it('defaults to the managed server, five seconds and one historical route', () => {
    expect(options).toMatchObject({ base: 'http://127.0.0.1:4186', settleSeconds: 5, legacyRoute: '/?mode=3d', out: 'output/compare', only: [] });
    expect(options.chromium).toContain('Chrome');
    expect(parseCompareArgs(['--help']).help).toBe(true);
  });
  it('accepts every option and deduplicates only without changing gate order', () => {
    const selected = parseCompareArgs(['--base', 'https://example.test/', '--chromium', '/browser', '--settle-seconds', '0.25', '--legacy-route', '/old', '--out', '/tmp/report', '--only', 'canard', '--only', 'calme', '--only', 'canard']);
    expect(selected).toMatchObject({ base: 'https://example.test', chromium: '/browser', settleSeconds: 0.25, legacyRoute: '/old', out: '/tmp/report', only: ['canard', 'calme'] });
    expect(capturePlan(selected, GATE_SCENE_IDS, experiences.experiences).map(target => target.id)).toEqual(['calme', 'canard', 'legacy-reference']);
  });
  it.each([
    ['--unknown'], ['--base'], ['--chromium', ''], ['--only', '--out'], ['--base', 'file:///tmp'],
    ['--settle-seconds', '-1'], ['--settle-seconds', 'NaN'], ['--settle-seconds', 'Infinity'], ['--settle-seconds', '1e20'],
    ['--legacy-route', 'https://example.test'], ['--legacy-route', '//example.test'],
  ])('rejects invalid options %j', (...args) => { expect(() => parseCompareArgs(args)).toThrow(); });
  it('reads the actual literal TS gate contract and rejects unsupported or duplicate input', () => {
    expect(gateSceneIdsFromSource(readFileSync('src/next/content/scenes/index.ts', 'utf8'))).toEqual([...GATE_SCENE_IDS]);
    expect(() => gateSceneIdsFromSource('export const GATE_SCENE_IDS = makeIds()')).toThrow();
    expect(() => gateSceneIdsFromSource("export const GATE_SCENE_IDS = ['a','a'] as const")).toThrow();
    expect(() => capturePlan(parseCompareArgs(['--only', 'unknown']), GATE_SCENE_IDS, experiences.experiences)).toThrow('Scène inconnue');
    expect(() => capturePlan(options, GATE_SCENE_IDS, [])).toThrow('Titre français absent');
  });
  it('plans six current captures and exactly one non-equivalent historical reference', () => {
    expect(plan.filter(target => target.kind === 'next')).toHaveLength(6);
    expect(plan.filter(target => target.kind === 'legacy')).toHaveLength(1);
    expect(new Set(plan.map(target => target.file)).size).toBe(7);
    expect(plan[1]).toMatchObject({ id: 'lacher-balle', title: 'Lâcher une balle', route: '/?engine=next#/play/lacher-balle' });
  });
  it('writes six HTML rows, relative images and JSON without executable scripts or a visual verdict', () => {
    const report = createComparisonReport(metadata, plan, captures());
    const html = createComparisonHtml(report);
    expect(html.match(/data-scene-row=/g)).toHaveLength(6);
    expect(html.match(/src="legacy-reference.png"/g)).toHaveLength(6);
    expect(html).toContain('scène non équivalente');
    expect(html).not.toMatch(/<script\b/i);
    expect(html).toContain('width:calc((100% - 192px)/2)');
    expect(JSON.parse(comparisonJson(report))).toMatchObject({ schemaVersion: 1, legacyEquivalent: false, exitCode: 0 });
  });
  it('escapes titles, routes, filenames and errors in HTML', () => {
    const malicious = { ...plan[0], title: '<script>"&', route: '/?x=<img>', file: 'x" onerror="bad.png' };
    const result = { ...malicious, ready: true, visibility: 'visible', errors: ['<script>alert(1)</script>'] };
    const html = createComparisonHtml(createComparisonReport(metadata, [malicious, plan[6]], [result, captures()[6]]));
    expect(html).toContain('&lt;script&gt;&quot;&amp;');
    expect(html).toContain('/?x=&lt;img&gt;');
    expect(html).toContain('x&quot; onerror=&quot;bad.png');
    expect(html).not.toMatch(/<script\b/i);
  });
  it('fails missing, duplicate, hidden, unready and errored captures', () => {
    expect(comparisonExitCode(plan, captures())).toBe(0);
    expect(comparisonExitCode([], [])).toBe(1);
    expect(comparisonExitCode(plan.slice(0, 6), captures().slice(0, 6))).toBe(1);
    expect(comparisonExitCode(plan, captures().slice(1))).toBe(1);
    for (const patch of [{ ready: false }, { readyMs: 30_000.01 }, { visibility: 'hidden' }, { file: null }, { error: 'timeout' }, { errors: ['page: fault'] }]) {
      const results = captures(); results[0] = { ...results[0], ...patch };
      expect(comparisonExitCode(plan, results)).toBe(1);
    }
    const duplicates = captures(); duplicates[0] = duplicates[1];
    expect(comparisonExitCode(plan, duplicates)).toBe(1);
    const missing = captures(); missing[0] = { ...missing[0], ready: false, file: null, error: '30 s' };
    expect(createComparisonHtml(createComparisonReport(metadata, plan, missing))).toContain('Capture indisponible.');
  });
});
