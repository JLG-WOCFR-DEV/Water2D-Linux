import { describe, expect, it } from 'vitest';
import { firstSloshFrequencyHz, resonanceScene } from '../src/next/content/scenes/forcesScenes';
import { T5_SCENES, sceneById } from '../src/next/content/scenes';
import experiences from '../src/next/content/experiences.json';
import { validateExperiences } from '../src/next/content/schema';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';
import { apicLayout, DEFAULT_TIER } from '../src/next/liquid/apic/layout';
import { checkWaveMaker } from '../src/next/liquid/api';
import { params } from '../src/next/params';

describe('T5 force scenes and physical references', () => {
  it('registers four codec-valid, resolvable scenes and bilingual capability-gated entries', () => {
    expect(Object.keys(T5_SCENES)).toEqual(['resonance-bac']);
    const parsed = validateExperiences(experiences);
    if (!parsed.ok) throw new Error(parsed.detail);
    for (const [id, scene] of Object.entries(T5_SCENES)) {
      expect(validateSceneDoc4(scene, params).ok).toBe(true);
      expect(sceneById(id)).toBe(scene);
      expect(apicLayout(scene, DEFAULT_TIER).ok).toBe(true);
      const experience = parsed.value.find(item => item.id === id)!;
      expect(experience.tranche).toBe('T5'); expect(experience.scene).toBe(id);
      expect(experience.title.fr).toBe(scene.title);
      expect(experience.tools).toContain('forces'); expect(experience.science?.sources.length).toBeGreaterThan(0);
    }
  });
  it('drives the first finite-depth mode and recovers the shallow-water limit', () => {
    expect(resonanceScene.waveMaker?.frequencyHz).toBeCloseTo(firstSloshFrequencyHz(0.6, 0.08), 14);
    expect(checkWaveMaker(resonanceScene.waveMaker!).ok).toBe(true);
    const h = 1e-6, length = 1;
    expect(firstSloshFrequencyHz(length, h) / (Math.sqrt(9.81 * h) / (2 * length))).toBeCloseTo(1, 10);
    for (const bad of [0, -1, Infinity, NaN]) expect(() => firstSloshFrequencyHz(bad, 0.08)).toThrow();
  });
});
