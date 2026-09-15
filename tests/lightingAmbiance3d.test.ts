import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseFlags3D } from '../src/flags3d';
import {
  lightingAmbiance3D,
  lightingSkyScale3D,
  LIGHTING_AMBIANCES_3D,
  parseLightingAmbiance3D,
} from '../src/lightingAmbiance3d';

describe('ambiances d’éclairage 3D', () => {
  it('nuit a une clé et une élévation plus basses que midi', () => {
    const midi = lightingAmbiance3D('midi');
    const nuit = lightingAmbiance3D('nuit');
    expect(midi).toEqual({ sunAz: 129, sunEl: 59, keyI: 1, fillI: 0.42 });
    expect(nuit.keyI).toBeLessThan(midi.keyI);
    expect(nuit.sunEl).toBeLessThan(midi.sunEl);
    expect(nuit.fillI).toBeLessThan(midi.fillI);
    expect(LIGHTING_AMBIANCES_3D.midi.sunAz).toBe(129);
    expect(lightingSkyScale3D(midi.sunEl, midi.keyI)).toBeCloseTo(1, 5);
    expect(lightingSkyScale3D(nuit.sunEl, nuit.keyI)).toBeLessThan(0.08);
    expect(lightingSkyScale3D(nuit.sunEl, nuit.keyI)).toBeGreaterThan(0.02);
  });

  it('l’URL impose nuit ou midi, l’absence laisse la persistance', () => {
    expect(parseLightingAmbiance3D(new URLSearchParams(''))).toBeNull();
    expect(parseFlags3D('').ambiance).toBeNull();
    expect(parseFlags3D('ambiance=nuit').ambiance).toBe('nuit');
    expect(parseFlags3D('ambiance=night').ambiance).toBe('nuit');
    expect(parseFlags3D('ambiance=midi').ambiance).toBe('midi');
  });

  it('main3d et le panneau branchent le select, sans AudioContext', () => {
    const main = readFileSync(new URL('../src/main3d.ts', import.meta.url), 'utf8');
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const panel = readFileSync(new URL('../src/panel.ts', import.meta.url), 'utf8');
    expect(main).toContain('applyLightingAmbiance');
    expect(main).toContain('installAmbiance3Bar');
    expect(main).not.toContain('AudioContext');
    expect(html).toContain('id="o_ambiance3"');
    expect(html).toContain('id="ambiance3Switch"');
    expect(html).toContain('Nuit');
    expect(html).toContain('ciel sombre');
    expect(html).toContain('lampes du bassin restent distinctes');
    expect(panel).toContain('o_ambiance3');
    expect(panel).toContain('ambiance3Switch');
    expect(main).toContain('lightingAmbiance3D');
    expect(main).toContain('bindOpt(\'o_caustics\'');
    expect(main).toContain('ren.ssfr.wCaustics');
    const hide = panel.slice(panel.indexOf('HIDE_IDS_3D'), panel.indexOf('SHOW_ONLY_3D'));
    expect(hide).not.toContain('o_caustics');
    const ibl = readFileSync(new URL('../src/ibl.ts', import.meta.url), 'utf8');
    const shade = readFileSync(new URL('../src/shaders/3d/shade.ts', import.meta.url), 'utf8');
    expect(ibl).toContain('lightingSkyScale3D');
    expect(shade).toContain('0.16 * keyI()');
  });
});
