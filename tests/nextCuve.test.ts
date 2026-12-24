import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  boxDistance,
  encodeFixedBoxes,
  fixedFluidVolume,
  fixedFractions,
  fixedGeometry,
  glassBoxMask,
} from '../src/next/liquid/apic/fixedObstacles';
import { heldBrush } from '../src/next/liquid/apic/brush';
import { apicLayout, TIERS, VESSEL_HEADROOM_METRES } from '../src/next/liquid/apic/layout';
import {
  CUVE_HEIGHT_METRES as H,
  CUVE_ID,
  CUVE_RADIUS_METRES as R,
  CUVE_WATER_METRES as DEPTH,
  cuveScene,
} from '../src/next/content/scenes/cuveScene';
import { sceneById } from '../src/next/content/scenes';
import { loadExperiences } from '../src/next/play/model';
import { parseSceneDoc4, serializeSceneDoc4 } from '../src/next/scene-v2/codec';
import { intoRoundTank, VESSEL_GESTURE } from '../src/next/liquid/roundTank';
import { vesselTable } from '../src/next/liquid/spill/surface';
import { waterShader } from '../src/next/render/core/water';
import { createParamRegistry } from '../src/next/params/registry';
import type { SceneDoc4 } from '../src/next/scene-v2/types';

const layoutOf = (scene: SceneDoc4, volume?: number) => {
  const layout = apicLayout(scene, TIERS.default, volume);
  if (!layout.ok) throw new Error(layout.detail);
  return layout.value;
};
const geometryOf = (scene: SceneDoc4) => {
  const geometry = fixedGeometry(scene, layoutOf(scene), false);
  if (!geometry.ok) throw new Error(geometry.detail);
  return geometry.value;
};
const registry = createParamRegistry([]);
const water = Math.PI * R ** 2 * DEPTH;

describe('Round vessel (K4): the upright wall', () => {
  it('is the cylinder inscribed in the tank bounds, without floor, up to its rim', () => {
    const layout = layoutOf(cuveScene),
      [wall] = geometryOf(cuveScene);
    expect(wall.vessel).toBe(true);
    const at = (...metres: number[]) =>
      boxDistance(
        wall,
        metres.map((v, a) => (v - layout.originMetres[a]) / layout.dxMetres),
      ) * layout.dxMetres;
    for (const y of [0, DEPTH, H]) expect(at(0, y, 0)).toBeCloseTo(R, 9);
    expect(at(0.6 * R, 0.01, 0.8 * R)).toBeCloseTo(0, 9);
    expect(at(R, 0.01, R)).toBeLessThan(0);
    // K5: over the rim there is air, inside the glass as beside it; the nearest glass is then the rim.
    expect(at(0, H + 0.03, 0)).toBeCloseTo(Math.hypot(R, 0.03), 9);
    expect(at(R + 0.005, H + 0.02, 0)).toBeCloseTo(0.02, 9);
  });

  it('holds two litres, eight particles per cell of water', () => {
    const volume = fixedFluidVolume(cuveScene, geometryOf(cuveScene), layoutOf(cuveScene));
    expect(volume).toBeCloseTo(water, 9);
    expect(volume * 1000).toBeCloseTo(2.04, 2);
    const layout = layoutOf(cuveScene, volume);
    expect((volume / layout.dxMetres ** 3) * 8).toBeCloseTo(TIERS.default.targetParticles, -1);
  });

  it('cuts the cells of the wall: a layer holds the area of the circle', () => {
    const layout = layoutOf(cuveScene, water),
      geometry = fixedGeometry(cuveScene, layout);
    if (!geometry.ok) throw new Error(geometry.detail);
    const fractions = fixedFractions(geometry.value, layout),
      d = layout.dims.map((v) => v + 1),
      y = Math.floor(d[1] / 2);
    let area = 0;
    for (let z = 0; z < d[2] - 1; z++)
      for (let x = 0; x < d[0] - 1; x++) area += fractions[(x + d[0] * (y + d[1] * z)) * 4 + 3];
    const circle = Math.PI * (R / layout.dxMetres) ** 2;
    expect(Math.abs(area - circle) / circle).toBeLessThan(0.01);
  });

  it('is marked apart from the bowl and from the glass panes', () => {
    const boxes = geometryOf(cuveScene);
    expect(new Float32Array(encodeFixedBoxes(boxes))[4 + 7]).toBe(2);
    expect(glassBoxMask(cuveScene, boxes)).toBe(0);
  });

  it('refuses what it cannot represent', () => {
    const refused = (change: object) =>
      expect(fixedGeometry({ ...cuveScene, ...change } as SceneDoc4, layoutOf(cuveScene)).ok).toBe(false);
    refused({
      tank: {
        ...cuveScene.tank,
        bounds: { min: [-R, 0, -R], max: [R, H, 2 * R] },
      },
    });
    refused({
      initialFluidRegions: [
        {
          ...cuveScene.initialFluidRegions![0],
          bounds: { min: [0, 0, -R], max: [R, DEPTH, R] },
        },
      ],
    });
  });
});

describe('Round vessel (K4): scene, pointer and picture', () => {
  it('goes through the scene file, always open at the top', () => {
    const encoded = serializeSceneDoc4(cuveScene, registry);
    if (!encoded.ok) throw new Error(encoded.detail);
    const decoded = parseSceneDoc4(encoded.value, registry);
    if (!decoded.ok) throw new Error(decoded.detail);
    expect(decoded.value.world.tankShape).toBe('cylinder');
    const closed = {
      ...cuveScene,
      world: { ...cuveScene.world, tankTopBoundary: 'closed' },
    } as SceneDoc4;
    expect(serializeSceneDoc4(closed, registry).ok).toBe(false);
  });

  it('stays a bench pilot by day, out of the catalogue', () => {
    expect(sceneById(CUVE_ID)?.world.tankShape).toBe('cylinder');
    expect(loadExperiences().some((item) => item.id === CUVE_ID)).toBe(false);
  });

  it('keeps the pointer inside the glass', () => {
    const { bounds } = cuveScene.tank;
    expect(intoRoundTank([0.01, 0.05, 0.02], bounds, 0.03)).toEqual([0.01, 0.05, 0.02]);
    const [x, y, z] = intoRoundTank([R, 0.05, R], bounds, 0.03);
    expect(Math.hypot(x, z)).toBeCloseTo(R - 0.03, 9);
    expect(x).toBeCloseTo(z, 9);
    expect(y).toBe(0.05);
  });

  it('compiles one shader per shape of tank, its lines unchanged', () => {
    const [box, sphere, cylinder] = (['box', 'sphere', 'cylinder'] as const).map(waterShader);
    expect(box).toContain('const TANK_SHAPE = 0u;');
    expect(sphere).toContain('const TANK_SHAPE = 1u;');
    expect(cylinder).toContain('const TANK_SHAPE = 2u;');
    expect(cylinder.split('\n').length).toBe(box.split('\n').length);
  });
});

describe('Round vessel (K5): water over the rim', () => {
  it('has air around and above the glass, as much for the solver as for the image', () => {
    const layout = layoutOf(cuveScene, water),
      { min, max } = cuveScene.tank.bounds,
      end = layout.originMetres.map((v, a) => v + layout.dims[a] * layout.dxMetres);
    expect(end[1]).toBeGreaterThanOrEqual(max[1] + VESSEL_HEADROOM_METRES - 1e-9);
    const beside = cuveScene.tank.wallThicknessMetres + layout.dxMetres;
    for (const a of [0, 2]) {
      expect(layout.originMetres[a]).toBeLessThan(min[a] - beside);
      expect(end[a]).toBeGreaterThan(max[a] + beside);
    }
    const drawn = /const VESSEL_AIR = ([\d.]+);/.exec(waterShader('cylinder'))?.[1];
    const renderer = readFileSync('src/next/render/core/WaterRenderer.ts', 'utf8');
    expect(Number(drawn)).toBe(VESSEL_HEADROOM_METRES);
    expect(Number(/const VESSEL_AIR_METRES = ([\d.]+);/.exec(renderer)?.[1])).toBe(VESSEL_HEADROOM_METRES);
  });

  it('stands on the whole table drawn, closed under its foot only', () => {
    const cell = 0.0025,
      table = vesselTable(cuveScene, { cellMetres: cell }),
      foot = R + cuveScene.tank.wallThicknessMetres,
      covered = table.blocked.reduce((sum, b) => sum + b, 0) * cell * cell;
    expect(covered / (Math.PI * foot * foot)).toBeCloseTo(1, 2);
    expect(table.edge).toBe('open'); // water that reaches the edge falls off it
    expect(table.originMetres[1]).toBeLessThan(cuveScene.tank.bounds.min[1]);
    const renderer = readFileSync('src/next/render/core/WaterRenderer.ts', 'utf8'),
      drawn = /TABLE_HALF_SIZE[^=]*= \[([\d.]+), ([\d.]+)\]/.exec(renderer)!.slice(1).map(Number);
    table.dims.forEach((n, a) => {
      expect((n * cell) / 2).toBeCloseTo(drawn[a], 3);
      expect(table.originMetres[2 * a]).toBeCloseTo(-drawn[a], 3);
    });
    const [nu, nv] = table.dims;
    for (let v = 0; v < nv; v += 7)
      for (let u = 0; u < nu; u += 7) {
        const here = table.blocked[v * nu + u];
        expect(table.blocked[v * nu + nu - 1 - u]).toBe(here);
        expect(table.blocked[(nv - 1 - v) * nu + u]).toBe(here);
      }
  });

  it('scales a held gesture down to the vessel, and leaves the others at full strength', () => {
    expect(VESSEL_GESTURE.strength).toBeLessThan(1);
    const at = { surface: [0, DEPTH, 0] as const, centre: null, depth: DEPTH };
    expect(heldBrush('spout', 0.05, at)?.strength).toBeUndefined();
    expect(heldBrush('spout', 0.05, { ...at, strength: VESSEL_GESTURE.strength })?.strength).toBe(
      VESSEL_GESTURE.strength,
    );
  });
});
