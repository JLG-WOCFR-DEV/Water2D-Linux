import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  WORKSHOP_AUDIO_DEFAULTS,
  WORKSHOP_AUDIO_MAX_NODES,
  WORKSHOP_AUDIO_SPLASH_COOLDOWN_MS,
  WORKSHOP_AUDIO_SPLASH_THRESHOLD,
  clampAudioVolume,
  drainLevel,
  parseWorkshopAudioPrefs,
  shouldSplash,
} from '../src/workshopAudio';

describe('son d’atelier G12', () => {
  it('reste coupé par défaut et ignore un JSON invalide', () => {
    expect(WORKSHOP_AUDIO_DEFAULTS.enabled).toBe(false);
    expect(parseWorkshopAudioPrefs(null).enabled).toBe(false);
    expect(parseWorkshopAudioPrefs({ enabled: true, volume: 2 }).volume).toBe(1);
    expect(parseWorkshopAudioPrefs({ enabled: 'yes', volume: 'loud' }).enabled).toBe(false);
    expect(clampAudioVolume(Number.NaN)).toBe(WORKSHOP_AUDIO_DEFAULTS.volume);
  });

  it('agrège trou et splash, jamais une voix par particule', () => {
    expect(drainLevel(0)).toBe(0);
    expect(drainLevel(130)).toBe(0.5);
    expect(drainLevel(260)).toBe(1);
    expect(shouldSplash(WORKSHOP_AUDIO_SPLASH_THRESHOLD, 0, 300)).toBe(true);
    expect(shouldSplash(WORKSHOP_AUDIO_SPLASH_THRESHOLD - 1, 0, 300)).toBe(false);
    expect(shouldSplash(40, 100, 100 + WORKSHOP_AUDIO_SPLASH_COOLDOWN_MS - 1)).toBe(false);
    const src = readFileSync(new URL('../src/workshopAudio.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/particle|particules/i);
    expect(src).toMatch(/createBufferSource/);
    expect(WORKSHOP_AUDIO_MAX_NODES).toBeGreaterThanOrEqual(9);
  });
});

describe('chrome G12', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const main3d = readFileSync(new URL('../src/main3d.ts', import.meta.url), 'utf8');
  const audio = readFileSync(new URL('../src/workshopAudio.ts', import.meta.url), 'utf8');

  it('expose Midi/Nuit et Son sans AudioContext dans les boots', () => {
    expect(html).toContain('id="ambiance3Switch"');
    expect(html).toContain('id="ambiance3Midi"');
    expect(html).toContain('id="ambiance3Nuit"');
    expect(html).toContain('id="audioToggle"');
    expect(html).toContain('id="o_audioVol"');
    expect(html).toContain('data-reset-group="Son"');
    expect(html).toContain('Son : désactivé par défaut');
    expect(main).toContain('installWorkshopAudioBar');
    expect(main3d).toContain('installWorkshopAudioBar');
    expect(main3d).toContain('installAmbiance3Bar');
    expect(main).not.toContain('AudioContext');
    expect(main3d).not.toContain('AudioContext');
    expect(audio).toContain('AudioContext');
    expect(audio).not.toMatch(/https?:\/\//);
  });
});
