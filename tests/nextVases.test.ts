import { describe, expect, it } from 'vitest';
import { sceneById } from '../src/next/content/scenes';
import { VASES_DX_METRES, VASES_LEVELS } from '../src/next/content/scenes/vasesScene';
import { loadExperiences } from '../src/next/play/model';
import { minimumTierFor } from '../src/next/play/quality';
import { apicLayout } from '../src/next/liquid/apic/layout';
import { TIERS } from '../src/next/liquid/apic/layout';

const scene = sceneById('vases-communicants')!;

describe('communicating vessels', () => {
  it('is a T6 experience kept on the 65 k grid', () => {
    const experience = loadExperiences().find((item) => item.id === 'vases-communicants');
    expect(experience?.tranche).toBe('T6');
    expect(minimumTierFor('vases-communicants')).toBe('default');
  });

  it('gets exactly 8 mm cells at 65 k, every partition face 0.2 mm beyond a grid plane', () => {
    const layout = apicLayout(scene, TIERS.default);
    expect(layout.ok).toBe(true);
    if (!layout.ok) return;
    expect(layout.value.dxMetres).toBeCloseTo(VASES_DX_METRES, 9);
    expect(scene.colliders).toHaveLength(3);
    for (const collider of scene.colliders) {
      const box = collider.shape as unknown as { halfExtentMetres: number[] },
        centre = collider.transform.position;
      for (const a of [0, 1, 2])
        for (const side of [-1, 1]) {
          const face = centre[a] + side * box.halfExtentMetres[a] - scene.tank.bounds.min[a],
            plane = Math.round(face / VASES_DX_METRES) * VASES_DX_METRES;
          expect(side * (face - plane)).toBeCloseTo(0.0002, 9); // outwards from the box
        }
    }
  });

  it('starts the two branches 10.5 cm apart, joined by a 3.2 x 1.6 cm hole, and settles them at 10.8 cm', () => {
    expect(VASES_LEVELS.left - VASES_LEVELS.right).toBeCloseTo(0.1046, 3);
    expect(VASES_LEVELS.rest).toBeCloseTo(0.1077, 3);
    expect(VASES_LEVELS.hole).toBeCloseTo(0.016, 9);
    expect(VASES_LEVELS.left).toBeLessThan(scene.tank.bounds.max[1]);
  });
});
