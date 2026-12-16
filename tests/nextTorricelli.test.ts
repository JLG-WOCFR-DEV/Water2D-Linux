import { describe, expect, it } from 'vitest';
import { sceneById } from '../src/next/content/scenes';
import {
  TORRICELLI_DX_METRES,
  TORRICELLI_HOLES,
  TORRICELLI_LEVEL,
  TORRICELLI_WALL_X,
} from '../src/next/content/scenes/torricelliScene';
import { loadExperiences } from '../src/next/play/model';
import { minimumTierFor } from '../src/next/play/quality';
import { apicLayout, TIERS } from '../src/next/liquid/apic/layout';
import { params } from '../src/next/params';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';

const scene = sceneById('jets-torricelli')!;

describe('Torricelli jets', () => {
  it('is a T6 experience kept on the 65 k grid', () => {
    const experience = loadExperiences().find((item) => item.id === 'jets-torricelli');
    expect(experience?.tranche).toBe('T6');
    expect(minimumTierFor('jets-torricelli')).toBe('default');
  });

  it('gets exactly 6 mm cells at 65 k, every wall face 0.2 mm beyond a grid plane', () => {
    const layout = apicLayout(scene, TIERS.default);
    expect(layout.ok).toBe(true);
    if (!layout.ok) return;
    expect(layout.value.dxMetres).toBeCloseTo(TORRICELLI_DX_METRES, 9);
    expect(scene.colliders).toHaveLength(6);
    for (const collider of scene.colliders) {
      const box = collider.shape as unknown as { halfExtentMetres: number[] },
        centre = collider.transform.position;
      for (const a of [0, 1, 2])
        for (const side of [-1, 1]) {
          const face = centre[a] + side * box.halfExtentMetres[a] - scene.tank.bounds.min[a],
            plane = Math.round(face / TORRICELLI_DX_METRES) * TORRICELLI_DX_METRES;
          expect(side * (face - plane)).toBeCloseTo(0.0002, 9); // outwards from the box
        }
    }
  });

  it('opens three holes under the water, the middle one reaching farthest', () => {
    expect(TORRICELLI_HOLES).toHaveLength(3);
    const range = TORRICELLI_HOLES.map((hole) => 2 * Math.sqrt((TORRICELLI_LEVEL - hole.centreMetres) * hole.centreMetres));
    expect(TORRICELLI_HOLES.every((hole) => hole.bottomMetres + hole.heightMetres < TORRICELLI_LEVEL)).toBe(true);
    expect(range[1]).toBeGreaterThan(range[0]);
    expect(range[1]).toBeGreaterThan(range[2]);
  });

  it('pumps the basin back above the reservoir, the drain clear of the walls', () => {
    const [drain] = scene.drains;
    expect(drain.bounds.min[0]).toBeGreaterThanOrEqual(TORRICELLI_WALL_X + 0.03 - 1e-9);
    expect(drain.bounds.max[0]).toBeLessThanOrEqual(scene.tank.bounds.max[0] - 0.03 + 1e-9);
    expect(scene.emitters.length).toBeLessThanOrEqual(4);
    for (const spout of scene.emitters) {
      expect(spout.bounds.max[0]).toBeLessThan(TORRICELLI_WALL_X);
      expect(spout.bounds.min[1]).toBeGreaterThan(TORRICELLI_LEVEL);
      expect(spout.massKgPerSecond).toBeLessThanOrEqual(0.5);
    }
  });

  it('feeds two spouts, away from the drilled wall (R19: a third one 2.5 cm from it stopped the top jet)', () => {
    expect(scene.emitters.map((spout) => spout.id)).toEqual(['bec-1', 'bec-2']);
    for (const spout of scene.emitters)
      expect(TORRICELLI_WALL_X - 2 * TORRICELLI_DX_METRES - spout.bounds.max[0]).toBeGreaterThan(0.04);
  });

  it('draws each spout as a pipe as wide as its stream, around the emitter and under the rim (R19)', () => {
    const pipes = scene.world.pipes!;
    expect(pipes).toHaveLength(scene.emitters.length);
    pipes.forEach((pipe, i) => {
      const { bounds, massKgPerSecond, velocityMPerSecond } = scene.emitters[i];
      const stream = Math.sqrt(massKgPerSecond / 1000 / (Math.PI * -velocityMPerSecond[1]));
      expect(pipe.radiusMetres).toBeGreaterThanOrEqual(stream);
      expect(pipe.baseMetres[0]).toBeCloseTo((bounds.min[0] + bounds.max[0]) / 2, 9);
      expect(Math.abs(pipe.baseMetres[1] - bounds.max[1])).toBeLessThan(pipe.radiusMetres);
      expect(pipe.baseMetres[1] + 0.011 * pipe.flange).toBeLessThan(scene.tank.bounds.max[1]);
    });
    expect(validateSceneDoc4(scene, params).ok).toBe(true);
    const tilted = { ...scene, world: { ...scene.world, pipes: [{ ...pipes[0], direction: [0, 0, 2] }] } };
    expect(validateSceneDoc4(tilted, params).ok).toBe(false);
  });
});
