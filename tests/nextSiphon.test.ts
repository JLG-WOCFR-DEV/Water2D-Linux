import { describe, expect, it } from 'vitest';
import { sceneById } from '../src/next/content/scenes';
import { SIPHON, SIPHON_DX_METRES, SIPHON_ID } from '../src/next/content/scenes/siphonScene';
import { fixedFluidVolume, fixedGeometry } from '../src/next/liquid/apic/fixedObstacles';
import { apicLayout, TIERS } from '../src/next/liquid/apic/layout';

const scene = sceneById(SIPHON_ID)!,
  layout = (() => {
    const result = apicLayout(scene, TIERS.default);
    if (!result.ok) throw new Error(result.detail);
    return result.value;
  })(),
  boxes = (() => {
    const result = fixedGeometry(scene, layout);
    if (!result.ok) throw new Error(result.detail);
    return result.value;
  })();

describe('Le siphon', () => {
  it('fills exact 7 mm cells at 65 k, every solid face 0.2 mm beyond a grid plane', () => {
    expect(layout.dxMetres).toBeCloseTo(SIPHON_DX_METRES, 9);
    expect(fixedFluidVolume(scene, boxes, layout) / ((65_536 * SIPHON_DX_METRES ** 3) / 8)).toBeCloseTo(1, 2);
    for (const collider of scene.colliders) {
      const { halfExtentMetres: half } = collider.shape as unknown as { halfExtentMetres: number[] };
      for (const a of [0, 1, 2])
        for (const side of [-1, 1]) {
          const face = collider.transform.position[a] + side * half[a] - scene.tank.bounds.min[a],
            plane = Math.round(face / SIPHON_DX_METRES) * SIPHON_DX_METRES;
          expect(side * (face - plane)).toBeCloseTo(0.0002, 9);
        }
    }
  });
  it('starts with an empty passage, the vessel ready to pour over it, the lower water below the outlet', () => {
    expect(SIPHON.risenMetres).toBeLessThan(SIPHON.crestMetres);
    expect(SIPHON.upperMetres).toBeGreaterThan(SIPHON.crestMetres);
    expect(SIPHON.upperMetres).toBeLessThan(SIPHON.topMetres);
    expect(SIPHON.lowerMetres).toBeLessThan(SIPHON.sillMetres);
  });
  it('weighs the air shut in by water', () => {
    expect(scene.world.sealedAir).toBe(true);
  });
});
