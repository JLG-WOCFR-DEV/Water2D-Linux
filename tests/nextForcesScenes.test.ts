import { describe, expect, it } from 'vitest';
import {
  firstSloshFrequencyHz,
  resonanceScene,
  crossedFountainsScene,
  satelliteScene,
  solitaryWaveScene,
} from '../src/next/content/scenes/forcesScenes';
import { T5_SCENES, sceneById } from '../src/next/content/scenes';
import experiences from '../src/next/content/experiences.json';
import { validateExperiences } from '../src/next/content/schema';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';
import { referenceGravityFieldAcceleration } from '../src/next/scene-v2/gravity';
import { apicLayout, DEFAULT_TIER } from '../src/next/liquid/apic/layout';
import { checkPour, checkWaveMaker } from '../src/next/liquid/api';
import { params } from '../src/next/params';
import { accumulatedRevolutions } from '../src/next/dev/forceSceneMetrics';

describe('T5 force scenes and physical references', () => {
  it('registers four codec-valid, resolvable scenes and bilingual capability-gated entries', () => {
    expect(Object.keys(T5_SCENES)).toEqual([
      'resonance-bac',
      'fontaines-croisees',
      'satellite',
      'vague-solitaire',
    ]);
    const parsed = validateExperiences(experiences);
    if (!parsed.ok) throw new Error(parsed.detail);
    for (const [id, scene] of Object.entries(T5_SCENES)) {
      expect(validateSceneDoc4(scene, params).ok).toBe(true);
      expect(sceneById(id)).toBe(scene);
      expect(apicLayout(scene, DEFAULT_TIER).ok).toBe(true);
      const experience = parsed.value.find((item) => item.id === id)!;
      expect(experience.tranche).toBe('T5');
      expect(experience.scene).toBe(id);
      expect(experience.title.fr).toBe(scene.title);
      expect(experience.tools).toContain('forces');
      expect(experience.science?.sources.length).toBeGreaterThan(0);
    }
  });
  it('drives the first finite-depth mode and recovers the shallow-water limit', () => {
    expect(resonanceScene.waveMaker?.frequencyHz).toBeCloseTo(firstSloshFrequencyHz(0.6, 0.08), 14);
    expect(checkWaveMaker(resonanceScene.waveMaker!).ok).toBe(true);
    const h = 1e-6,
      length = 1;
    expect(firstSloshFrequencyHz(length, h) / (Math.sqrt(9.81 * h) / (2 * length))).toBeCloseTo(1, 10);
    for (const bad of [0, -1, Infinity, NaN]) expect(() => firstSloshFrequencyHz(bad, 0.08)).toThrow();
  });
  it('aims four admitted nozzles at the same point under ballistic gravity, with a summed 0.2 L/s flow', () => {
    const scene = crossedFountainsScene;
    expect(scene.emitters).toHaveLength(4);
    let sum = 0;
    for (const e of scene.emitters) {
      const position = e.bounds.min.map((v, a) => (v + e.bounds.max[a]) / 2) as [number, number, number];
      const rate = (e.massKgPerSecond / scene.fluidMaterials[0].densityKgPerM3) * 1000;
      expect(
        checkPour({
          materialId: e.fluidMaterialId,
          positionMetres: position,
          velocityMPerSecond: e.velocityMPerSecond,
          rateLitresPerSecond: rate,
        }).ok,
      ).toBe(true);
      const t = 0.11 / 1.2;
      const end = position.map(
        (v, a) => v + e.velocityMPerSecond[a] * t + 0.5 * scene.gravityMPerSecond2[a] * t * t,
      );
      end.forEach((v, a) => expect(v).toBeCloseTo([0, 0.08, 0][a], 12));
      sum += rate;
    }
    expect(sum).toBeCloseTo(0.2, 12);
  });
  it('launches tangentially with the actual softened-field acceleration in its stable radial interval', () => {
    const scene = satelliteScene,
      body = scene.bodies[0],
      field = scene.gravityFields[0];
    const delta = body.transform.position.map((v, a) => v - field.centerMetres[a]),
      radius = Math.hypot(...delta);
    const acceleration = Math.hypot(
      ...referenceGravityFieldAcceleration(field, scene, body.transform.position, 'body'),
    );
    expect(acceleration).toBeCloseTo(0.36, 12);
    expect(Math.hypot(...body.velocityMPerSecond)).toBeCloseTo(Math.sqrt(acceleration * radius), 12);
    expect(body.velocityMPerSecond.reduce((s, v, a) => s + v * delta[a], 0)).toBe(0);
    expect(radius).toBeLessThan(0.6 * field.rangeMetres);
    expect(scene.gravityMPerSecond2).toEqual([0, 0, 0]);
  });
  it('leaves the playable solitary canal at rest until an explicit pulse', () => {
    expect(solitaryWaveScene).not.toHaveProperty('waveMaker');
    expect(solitaryWaveScene.initialFluidRegions![0].bounds.max[1]).toBe(0.06);
    expect(solitaryWaveScene.tank.bounds.max[0]).toBe(0.9);
    expect(solitaryWaveScene.initialFluidRegions![0].velocityMPerSecond).toEqual([0, 0, 0]);
    expect(experiences.experiences.find((e) => e.id === 'vague-solitaire')!.scene).toBe('vague-solitaire');
  });
  it('counts complete signed orbits through both angle wrap directions without counting oscillation as a revolution', () => {
    const angles = (turns: number) =>
      Array.from({ length: 101 }, (_, i) =>
        Math.atan2(Math.sin((i / 100) * turns * 2 * Math.PI), Math.cos((i / 100) * turns * 2 * Math.PI)),
      );
    expect(accumulatedRevolutions(angles(1.25))).toBeCloseTo(1.25, 12);
    expect(accumulatedRevolutions(angles(-1.25))).toBeCloseTo(-1.25, 12);
    expect(accumulatedRevolutions([0, 1, 2, 1, 0])).toBeCloseTo(0, 12);
  });
});
