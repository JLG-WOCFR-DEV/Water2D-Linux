import { describe, expect, it } from 'vitest';
import { firstSloshFrequencyHz, resonanceScene, crossedFountainsScene } from '../src/next/content/scenes/forcesScenes';
import { T5_SCENES, sceneById } from '../src/next/content/scenes';
import experiences from '../src/next/content/experiences.json';
import { validateExperiences } from '../src/next/content/schema';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';
import { apicLayout, DEFAULT_TIER } from '../src/next/liquid/apic/layout';
import { checkPour, checkWaveMaker } from '../src/next/liquid/api';
import { params } from '../src/next/params';

describe('T5 force scenes and physical references', () => {
  it('registers four codec-valid, resolvable scenes and bilingual capability-gated entries', () => {
    expect(Object.keys(T5_SCENES)).toEqual(['resonance-bac', 'fontaines-croisees']);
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
  it('aims four admitted nozzles at the same point under ballistic gravity, with a summed 0.2 L/s flow', () => {
    const scene = crossedFountainsScene;
    expect(scene.emitters).toHaveLength(4);
    let sum = 0;
    for (const e of scene.emitters) {
      const position = e.bounds.min.map((v, a) => (v + e.bounds.max[a]) / 2) as [number, number, number];
      const rate = e.massKgPerSecond / scene.fluidMaterials[0].densityKgPerM3 * 1000;
      expect(checkPour({ materialId: e.fluidMaterialId, positionMetres: position, velocityMPerSecond: e.velocityMPerSecond, rateLitresPerSecond: rate }).ok).toBe(true);
      const t = 0.11 / 1.2;
      const end = position.map((v, a) => v + e.velocityMPerSecond[a] * t + 0.5 * scene.gravityMPerSecond2[a] * t * t);
      end.forEach((v, a) => expect(v).toBeCloseTo([0, 0.08, 0][a], 12));
      sum += rate;
    }
    expect(sum).toBeCloseTo(0.2, 12);
  });
});
