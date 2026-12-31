import { describe, expect, it } from 'vitest';
import { sceneById } from '../src/next/content/scenes';
import { cuveScene } from '../src/next/content/scenes/cuveScene';
import {
  GLASS_FIRST_METRES,
  GLASS_FLOW_LPS,
  GLASS_FOOT_METRES,
  GLASS_HEIGHT_METRES,
  GLASS_ID,
  GLASS_POURED_LITRES,
  GLASS_RADIUS_METRES,
} from '../src/next/content/scenes/glassScene';
import { fixedGeometry } from '../src/next/liquid/apic/fixedObstacles';
import { apicLayout, PARTICLES_PER_CELL, TIERS } from '../src/next/liquid/apic/layout';
import { particleCapacity, particleLitres } from '../src/next/liquid/apic/materials';
import { footMetres } from '../src/next/liquid/roundTank';
import { drawnTaps } from '../src/next/liquid/taps';
import { OPENING_RATES } from '../src/next/play/openings';
import { createParamRegistry } from '../src/next/params/registry';
import { parseSceneDoc4, serializeSceneDoc4 } from '../src/next/scene-v2/codec';
import type { SceneDoc4 } from '../src/next/scene-v2/types';

const scene = sceneById(GLASS_ID)!,
  area = Math.PI * GLASS_RADIUS_METRES ** 2,
  layoutOf = (doc: SceneDoc4) => {
    const layout = apicLayout(doc, TIERS.default);
    if (!layout.ok) throw new Error(layout.detail);
    return layout.value;
  };

const registry = createParamRegistry([]);

describe("Le verre d'eau", () => {
  it('holds what the tap pours, with room under the rim, in about five seconds', () => {
    const full = GLASS_FIRST_METRES + GLASS_POURED_LITRES / 1000 / area;
    expect(full).toBeGreaterThan(0.065);
    expect(full).toBeLessThan(GLASS_HEIGHT_METRES - 0.015);
    expect(GLASS_POURED_LITRES / GLASS_FLOW_LPS).toBeCloseTo(4.76, 1);
    expect(OPENING_RATES[GLASS_ID]).toBe(0.25);
  });

  it('sizes its cells for the full glass, so that the quality chosen holds once it is poured', () => {
    const layout = layoutOf(scene),
      { dxMetres: dx } = layout,
      litres = area * GLASS_FIRST_METRES * 1000 + GLASS_POURED_LITRES,
      particles = (litres / 1000 / dx ** 3) * PARTICLES_PER_CELL;
    expect(particles / TIERS.default.targetParticles).toBeGreaterThan(0.85);
    expect(particles / TIERS.default.targetParticles).toBeLessThan(1.15);
    expect(particleCapacity(9000, 65536, { litres: GLASS_POURED_LITRES, dx }) - 9000).toBe(
      Math.round(GLASS_POURED_LITRES / particleLitres(dx)),
    );
  });

  it('takes a tap in a round vessel only when the scene says how much it pours', () => {
    expect(fixedGeometry(scene, layoutOf(scene), false).ok).toBe(true);
    const { pouredLitres: _, ...world } = scene.world,
      endless = { ...scene, world } as SceneDoc4;
    expect(fixedGeometry(endless, layoutOf(endless), false).ok).toBe(false);
  });

  it('stands on its thick foot, the tap on the table behind it; the other round tanks keep their thin base', () => {
    expect(footMetres(scene)).toBe(GLASS_FOOT_METRES);
    expect(footMetres(cuveScene)).toBeCloseTo(2.5 * cuveScene.tank.wallThicknessMetres, 9);
    expect(drawnTaps(scene, scene.tank.bounds, [], null)).toHaveLength(1);
  });

  it('keeps its foot and its measure when saved, and refuses them out of range', () => {
    const encoded = serializeSceneDoc4(scene, registry);
    expect(encoded.ok).toBe(true);
    const again = parseSceneDoc4(encoded.ok ? encoded.value : '', registry);
    expect(again.ok && again.value.world.footMetres).toBe(GLASS_FOOT_METRES);
    expect(again.ok && again.value.world.pouredLitres).toBe(GLASS_POURED_LITRES);
    const odd = { ...scene, world: { ...scene.world, footMetres: 0.2 } };
    expect(parseSceneDoc4(JSON.stringify(odd), registry).ok).toBe(false);
  });
});
