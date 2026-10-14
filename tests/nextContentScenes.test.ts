import { describe, expect, it } from 'vitest';
import { params } from '../src/next/params';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';
import type { SceneDoc4 } from '../src/next/scene-v2/types';
import { GATE_SCENE_IDS, T1_SCENES, type GateSceneId } from '../src/next/content/scenes';
import experiencesJson from '../src/next/content/experiences.json';
import solidsJson from '../src/next/content/solids.json';
import { LIQUID_LIMITS, bodyVolumeM3 } from '../src/next/liquid/api';
import { PRODUCT_TANK, productBaseScene } from '../src/next/liquid/productTank';

interface ExperienceJson {
  readonly tranche: string;
  readonly title: { readonly fr: string };
  readonly scene: string | null;
}

interface SolidJson {
  readonly id: string;
  readonly densityKgPerM3: { readonly value: number };
  readonly colorSrgb: string;
}

const scenes = GATE_SCENE_IDS.map(id => T1_SCENES[id]);
const t1Experiences = (experiencesJson.experiences as ExperienceJson[])
  .filter(experience => experience.tranche === 'T1');
const solids = new Map((solidsJson.solids as SolidJson[]).map(solid => [solid.id, solid]));

function srgbToLinear(hex: string): readonly number[] {
  const channels = hex.slice(1).match(/.{2}/g);
  if (!channels) throw new Error(`Invalid sRGB colour: ${hex}`);
  return channels.map(channel => {
    const value = Number.parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
}

function sphereRadius(body: SceneDoc4['bodies'][number]): number {
  if (body.shape.kind !== 'sphere') throw new Error(`Body ${body.id} is not a sphere`);
  return body.shape.radiusMetres;
}

describe('T1 content scenes', () => {
  it('exports the six gate scenes matching the T1 experiences', () => {
    const expected = t1Experiences.map(experience => experience.scene);
    expect(GATE_SCENE_IDS).toEqual(expected);
    expect(scenes.map(scene => scene.id)).toEqual(expected);
    expect(scenes.map(scene => scene.title)).toEqual(t1Experiences.map(experience => experience.title.fr));
  });

  it('validates every scene and preserves the product base scene', () => {
    const base = productBaseScene();

    for (const scene of scenes) {
      const result = validateSceneDoc4(scene, params);
      if (!result.ok) throw new Error(`${scene.id}: ${result.detail}`);
      expect(scene.tank).toEqual(base.tank);
      expect(scene.tank.bounds).toEqual(PRODUCT_TANK.bounds);
      expect(scene.world).toEqual(base.world);
      expect(scene.gravityMPerSecond2).toEqual(base.gravityMPerSecond2);
      expect(scene.fluidMaterials).toEqual(base.fluidMaterials);
      expect(scene.initialFluidRegions).toEqual(base.initialFluidRegions);
      expect(scene.initialFluidRegions?.[0].velocityMPerSecond).toEqual([0, 0, 0]);
    }
  });

  it('uses the specified bodies, masses, velocities and material colours', () => {
    const expectedBodies: Readonly<Record<GateSceneId, readonly {
      material: 'pin' | 'granite' | 'canard'; radius: number; position: readonly number[]; velocity: readonly number[]; density: number;
    }[]>> = {
      calme: [],
      'lacher-balle': [{ material: 'pin', radius: 0.025, position: [0, 0.32, 0], velocity: [0, 0, 0], density: 510 }],
      'bois-pierre': [
        { material: 'pin', radius: 0.025, position: [-0.1, 0.32, 0], velocity: [0, 0, 0], density: 510 },
        { material: 'granite', radius: 0.025, position: [0.1, 0.32, 0], velocity: [0, 0, 0], density: 2700 },
      ],
      vagues: [],
      'grand-splash': [{ material: 'granite', radius: 0.04, position: [0, 0.36, 0], velocity: [0, -1, 0], density: 2700 }],
      canard: [{ material: 'canard', radius: 0.04, position: [0, 0.22, 0], velocity: [0, 0, 0], density: 350 }],
    };

    for (const id of GATE_SCENE_IDS) {
      const scene = T1_SCENES[id];
      expect(scene.bodies).toHaveLength(expectedBodies[id].length);
      expect(new Set(scene.pbrMaterials.map(material => material.id)))
        .toEqual(new Set(expectedBodies[id].map(body => body.material)));

      scene.bodies.forEach((body, index) => {
        const expected = expectedBodies[id][index];
        const radius = sphereRadius(body);
        const expectedMass = expected.density * bodyVolumeM3('sphere', radius);
        expect(body.pbrMaterialId).toBe(expected.material);
        expect(radius).toBe(expected.radius);
        expect(radius).toBeGreaterThanOrEqual(LIQUID_LIMITS.bodySizeMetres.min);
        expect(radius).toBeLessThanOrEqual(LIQUID_LIMITS.bodySizeMetres.max);
        expect(body.transform.position).toEqual(expected.position);
        expect(body.transform.orientation).toEqual([0, 0, 0, 1]);
        expect(body.velocityMPerSecond).toEqual(expected.velocity);
        expect(body.angularVelocityRadPerSecond).toEqual([0, 0, 0]);
        expect(body.friction).toBe(0.5);
        expect(Math.abs(body.massKg - expectedMass) / expectedMass).toBeLessThanOrEqual(1e-9);

        const material = scene.pbrMaterials.find(material => material.id === body.pbrMaterialId);
        expect(material).toBeDefined();
        expect(material).toMatchObject({ ior: 1.5, transmission: 0, metalness: 0 });
        if (expected.material !== 'canard') {
          const solid = solids.get(expected.material);
          expect(solid?.densityKgPerM3.value).toBe(expected.density);
          expect(material?.baseColorLinear.slice(0, 3)).toEqual(srgbToLinear(solid?.colorSrgb ?? ''));
        }
      });
    }
  });

  it('keeps every sphere inside the tank without body overlap', () => {
    for (const scene of scenes) {
      scene.bodies.forEach((body, index) => {
        const radius = sphereRadius(body);
        body.transform.position.forEach((coordinate, axis) => {
          expect(coordinate - radius).toBeGreaterThanOrEqual(scene.tank.bounds.min[axis]);
          expect(coordinate + radius).toBeLessThanOrEqual(scene.tank.bounds.max[axis]);
        });

        for (const other of scene.bodies.slice(0, index)) {
          const distance = Math.hypot(...body.transform.position.map((coordinate, axis) => coordinate - other.transform.position[axis]));
          expect(distance).toBeGreaterThanOrEqual(radius + sphereRadius(other));
        }
      });
    }
  });
});
