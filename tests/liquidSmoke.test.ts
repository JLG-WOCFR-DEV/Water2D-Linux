import { describe, expect, it } from 'vitest';
import {
  liquidSmokeVerdict,
  parseLiquidSmokeArgs,
  type LiquidSmokeRun,
} from '../scripts/liquidSmokeCore.mjs';

const run: LiquidSmokeRun = {
  route: 'calme',
  ready: true,
  readyAtEnd: true,
  visibilityStart: 'visible',
  visibilityEnd: 'visible',
  hiddenDuringRun: false,
  deviceCount: 1,
  capture: 'output/calme.png',
  pageErrors: [],
  consoleErrors: [],
  gpuErrors: [],
};

describe('standard liquid L1 smoke', () => {
  it('defaults to the three T1 experiences and eight visible seconds', () => {
    expect(parseLiquidSmokeArgs([], new Date('2026-10-16T12:00:00Z'))).toEqual({
      base: 'http://127.0.0.1:4186',
      routes: ['calme', 'lacher-balle', 'vagues'],
      seconds: 8,
      out: 'output/liquid-smoke/2026-10-16T12-00-00.000Z',
    });
    expect(
      parseLiquidSmokeArgs([
        '--base',
        'http://localhost:4196/',
        '--routes',
        'calme,vagues',
        '--seconds',
        '0.5',
        '--out',
        'output/m0',
      ]),
    ).toMatchObject({
      base: 'http://localhost:4196',
      routes: ['calme', 'vagues'],
      seconds: 0.5,
      out: 'output/m0',
    });
    expect(parseLiquidSmokeArgs(['--help']).help).toBe(true);
  });
  it.each([
    ['--unknown'],
    ['--out'],
    ['--base', 'file:///tmp'],
    ['--base', 'http://user:secret@localhost'],
    ['--base', 'http://localhost/?x=1'],
    ['--base', 'not-a-url'],
    ['--seconds', '0'],
    ['--seconds', '-1'],
    ['--seconds', 'Infinity'],
    ['--seconds', 'NaN'],
    ['--routes', 'calme,'],
    ['--routes', 'calme,calme'],
    ['--routes', '../calme'],
    ['--out', '--seconds'],
    ['--seconds', '8', '--seconds', '4'],
  ])('rejects invalid CLI input %j', (...args) => expect(() => parseLiquidSmokeArgs(args)).toThrow());
  it('requires every requested route, in order, with evidence', () => {
    expect(liquidSmokeVerdict([run], ['calme'])).toBe(true);
    expect(liquidSmokeVerdict([], [])).toBe(false);
    expect(liquidSmokeVerdict([run], ['calme', 'vagues'])).toBe(false);
    expect(liquidSmokeVerdict([run, run], ['calme', 'vagues'])).toBe(false);
    expect(liquidSmokeVerdict([run, run], ['calme', 'calme'])).toBe(false);
  });
  it.each<Partial<LiquidSmokeRun>>([
    { ready: false },
    { readyAtEnd: false },
    { visibilityStart: 'hidden' },
    { visibilityEnd: 'hidden' },
    { hiddenDuringRun: true },
    { deviceCount: 0 },
    { capture: null },
    { capture: '' },
    { pageErrors: ['page'] },
    { consoleErrors: ['console'] },
    { gpuErrors: ['uncaptured'] },
    { error: 'timeout' },
  ])('fails on incomplete or erroneous evidence %j', (patch) =>
    expect(liquidSmokeVerdict([{ ...run, ...patch }], ['calme'])).toBe(false),
  );
});
