import { describe, expect, it } from 'vitest';
import { DEFAULT_LIGHT, RAIN_MODES, type LightSpec } from '../src/next/liquid/api';
import { ATMOSPHERES, atmosphereOf } from '../src/next/ui/atmosphere';
import { isUntouched } from '../src/next/ui/composition';
import { LIGHT_PRESETS, presetLight, presetOf } from '../src/next/ui/LightMenu';
import { ROOM_BEDS, seededDraw } from '../src/next/ui/roomSound';

const preset = (id: string) => LIGHT_PRESETS.find((item) => item.id === id)!;
const box = { min: [-0.2, 0, -0.1], max: [0.2, 0.3, 0.1] } as const;
const led = { id: 'led-1', kind: 'led', positionMetres: [0, 0.03, 0], colorLinear: [1, 0, 0], intensity: 1 } as const;

describe('lot 5: atmospheres', () => {
  it('each names a light of the menu, a rain and sounds that exist, in both languages', () => {
    expect(new Set(ATMOSPHERES.map(({ id }) => id)).size).toBe(ATMOSPHERES.length);
    for (const item of ATMOSPHERES) {
      expect(preset(item.light)).toBeDefined();
      expect(RAIN_MODES).toContain(item.rain);
      expect(item.beds.length).toBeGreaterThan(0);
      for (const bed of item.beds) expect(ROOM_BEDS[bed]).toBeDefined();
      for (const words of [item.name, item.hint]) expect(words.fr && words.en).toBeTruthy();
      expect(atmosphereOf(item.id)).toBe(item);
    }
    expect(atmosphereOf(null)).toBeNull();
  });
  it('a preset leaves the milk, the lamp and the lights set by hand', () => {
    const own: LightSpec = { ...DEFAULT_LIGHT, milk: 2, waterLights: [led] },
      night = presetLight(preset('night'), own, box);
    expect(night.milk).toBe(2);
    expect(night.waterLights).toEqual([led]);
    expect(night.ambiance).toBe('night');
    expect(presetOf(presetLight(preset('evening'), own, null).sun)).toBe('evening');
  });
  it('night in a desk aquarium brings its neons, day puts them out', () => {
    const night = presetLight(preset('night'), DEFAULT_LIGHT, box);
    expect(night.waterLights?.every(({ id }) => id.startsWith('aquarium-'))).toBe(true);
    expect(presetLight(preset('noon'), night, box).waterLights).toEqual([]);
  });
  it('an atmosphere is part of what the visitor made', () => {
    const none = { light: null, forces: {}, overflowOpen: null, repeat: null, valves: null, objects: [], edits: [], removed: [] };
    expect(isUntouched({ ...none, atmosphere: null })).toBe(true);
    expect(isUntouched({ ...none, atmosphere: 'evening' })).toBe(false);
  });
});

describe('lot 5: what is heard round the tank', () => {
  it('never stands still nor piles up: every phrase and every swell takes time', () => {
    const random = seededDraw(3);
    for (const { layers, singers } of Object.values(ROOM_BEDS)) {
      for (const { sing } of singers)
        for (let i = 0; i < 200; i++) {
          const { notes, restSeconds } = sing(random);
          expect(restSeconds).toBeGreaterThan(0.03);
          for (const note of notes) {
            expect(note.fromHz).toBeGreaterThan(200);
            expect(Math.max(note.fromHz, note.toHz)).toBeLessThan(6000);
            expect(note.level).toBeLessThan(0.05);
          }
        }
      for (const { swell, steady } of layers)
        for (let i = 0; swell && i < 200; i++) {
          const { riseSeconds, fallSeconds, peak, restSeconds } = swell(random);
          expect(Math.min(riseSeconds, fallSeconds)).toBeGreaterThan(0.2);
          expect(restSeconds).toBeGreaterThanOrEqual(0);
          expect(peak).toBeGreaterThan(steady);
        }
    }
  });
  it('draws the same from the same seed', () => {
    const [a, b] = [seededDraw(9), seededDraw(9)];
    for (let i = 0; i < 50; i++) expect(a()).toBe(b());
  });
});
