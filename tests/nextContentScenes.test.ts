import { describe, expect, it } from 'vitest';
import { params } from '../src/next/params';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';
import type { SceneDoc4 } from '../src/next/scene-v2/types';
import {
  GATE_SCENE_IDS,
  T1_SCENES,
  T2_SCENES,
  T2_SCENE_IDS,
  sceneById,
  type GateSceneId,
} from '../src/next/content/scenes';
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

const scenes = GATE_SCENE_IDS.map((id) => T1_SCENES[id]);
const t1Experiences = (experiencesJson.experiences as ExperienceJson[]).filter(
  (experience) => experience.tranche === 'T1',
);
const solids = new Map((solidsJson.solids as SolidJson[]).map((solid) => [solid.id, solid]));

function srgbToLinear(hex: string): readonly number[] {
  const channels = hex.slice(1).match(/.{2}/g);
  if (!channels) throw new Error(`Invalid sRGB colour: ${hex}`);
  return channels.map((channel) => {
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
    const expected = t1Experiences.map((experience) => experience.scene);
    expect(GATE_SCENE_IDS).toEqual(expected);
    expect(scenes.map((scene) => scene.id)).toEqual(expected);
    expect(scenes.map((scene) => scene.title)).toEqual(
      t1Experiences.map((experience) => experience.title.fr),
    );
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
    const expectedBodies: Readonly<
      Record<
        GateSceneId,
        readonly {
          material: 'pin' | 'granite' | 'canard';
          radius: number;
          position: readonly number[];
          velocity: readonly number[];
          density: number;
        }[]
      >
    > = {
      calme: [],
      'lacher-balle': [
        { material: 'pin', radius: 0.025, position: [0, 0.32, 0], velocity: [0, 0, 0], density: 510 },
      ],
      'bois-pierre': [
        // B7: at rest from the start, the pine floating at the surface and the granite on the floor.
        { material: 'pin', radius: 0.025, position: [-0.1, 0.18, 0], velocity: [0, 0, 0], density: 510 },
        { material: 'granite', radius: 0.025, position: [0.1, 0.03, 0], velocity: [0, 0, 0], density: 2700 },
      ],
      vagues: [],
      'grand-splash': [
        { material: 'granite', radius: 0.04, position: [0, 0.36, 0], velocity: [0, -1, 0], density: 2700 },
      ],
      canard: [
        { material: 'canard', radius: 0.04, position: [0, 0.22, 0], velocity: [0, 0, 0], density: 350 },
      ],
    };

    for (const id of GATE_SCENE_IDS) {
      const scene = T1_SCENES[id];
      expect(scene.bodies).toHaveLength(expectedBodies[id].length);
      expect(new Set(scene.pbrMaterials.map((material) => material.id))).toEqual(
        new Set(expectedBodies[id].map((body) => body.material)),
      );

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

        const material = scene.pbrMaterials.find((material) => material.id === body.pbrMaterialId);
        expect(material).toBeDefined();
        expect(material).toMatchObject({ ior: 1.5, transmission: 0, metalness: 0 });
        if (expected.material !== 'canard') {
          const solid = solids.get(expected.material);
          expect(solid?.densityKgPerM3.value).toBe(expected.density);
          const expectedLinear = srgbToLinear(solid?.colorSrgb ?? '');
          material?.baseColorLinear.slice(0, 3).forEach((ch, idx) => {
            expect(ch).toBeCloseTo(expectedLinear[idx], 12);
          });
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
          const distance = Math.hypot(
            ...body.transform.position.map((coordinate, axis) => coordinate - other.transform.position[axis]),
          );
          expect(distance).toBeGreaterThanOrEqual(radius + sphereRadius(other));
        }
      });
    }
  });
});

describe('prepared T2 content scenes (A4 / V2-29a)', () => {
  it('registers seven distinct validated scenes without expanding or replacing the T1 gate', () => {
    expect(T2_SCENE_IDS).toEqual([
      'gravite-lunaire',
      'gravite-inversee',
      'planete-eau',
      'ondes-faraday',
      'soleil-caustiques',
      'fenetre-snell',
      'piscine',
    ]);
    expect(Object.keys(T2_SCENES)).toEqual(T2_SCENE_IDS);
    expect(GATE_SCENE_IDS).toEqual([
      'calme',
      'lacher-balle',
      'bois-pierre',
      'vagues',
      'grand-splash',
      'canard',
    ]);
    for (const id of T2_SCENE_IDS) {
      const scene = T2_SCENES[id],
        result = validateSceneDoc4(scene, params);
      if (!result.ok) throw new Error(result.detail);
      expect(scene.id).toBe(id);
      expect(sceneById(id)).toBe(scene);
      expect(scene.tank).toEqual(productBaseScene().tank);
      expect(scene.fluidMaterials).toEqual(productBaseScene().fluidMaterials);
      if (id !== 'planete-eau' && id !== 'ondes-faraday')
        expect(scene.initialFluidRegions).toEqual(productBaseScene().initialFluidRegions);
      const experience = experiencesJson.experiences.find((experience) => experience.id === id);
      expect(experience?.scene).toBe(id);
      expect(scene.title).toBe(experience?.title.fr);
    }
    for (const id of GATE_SCENE_IDS) expect(sceneById(id)).toBe(T1_SCENES[id]);
    for (const unknown of ['absente', '__proto__', 'constructor']) expect(sceneById(unknown)).toBeUndefined();
  });

  it('uses lunar gravity and two catalog spheres whose bottoms start 10 cm above the water', () => {
    const scene = T2_SCENES['gravite-lunaire'];
    expect(scene.gravityMPerSecond2).toEqual([0, -1.62, 0]);
    expect(scene.cameras).toEqual(T1_SCENES['lacher-balle'].cameras);
    expect(scene.activeCameraId).toBe(T1_SCENES['lacher-balle'].activeCameraId);
    expect(scene.bodies.map((body) => body.pbrMaterialId)).toEqual(['pin', 'granite']);
    const level = scene.initialFluidRegions![0].bounds.max[1];
    for (const body of scene.bodies) {
      const radius = sphereRadius(body),
        solid = solids.get(body.pbrMaterialId)!;
      expect(radius).toBe(0.025);
      expect(body.transform.position[1] - radius - level).toBeCloseTo(0.1, 12);
      expect(body.massKg).toBeCloseTo(solid.densityKgPerM3.value * bodyVolumeM3('sphere', radius), 12);
      expect(body.velocityMPerSecond).toEqual([0, 0, 0]);
      for (let axis = 0; axis < 3; axis++) {
        expect(body.transform.position[axis] - radius).toBeGreaterThanOrEqual(scene.tank.bounds.min[axis]);
        expect(body.transform.position[axis] + radius).toBeLessThanOrEqual(scene.tank.bounds.max[axis]);
      }
    }
    expect(
      Math.hypot(
        ...scene.bodies[0].transform.position.map((v, axis) => v - scene.bodies[1].transform.position[axis]),
      ),
    ).toBeGreaterThanOrEqual(0.05);
  });

  it('starts upside-down gravity with Earth gravity and a closed tank lid for the player to invert', () => {
    const scene = T2_SCENES['gravite-inversee'];
    expect(scene.gravityMPerSecond2).toEqual(PRODUCT_TANK.gravityMPerSecond2);
    expect(scene.world).toEqual({ ...productBaseScene().world, tankTopBoundary: 'closed' });
    expect(scene.gravityFields).toEqual([]);
    expect(scene.bodies).toEqual(T1_SCENES['lacher-balle'].bodies);
  });

  it('prescribes a softened central attractor and a fluid volume that fits a sphere and its floating ball', () => {
    const scene = T2_SCENES['planete-eau'];
    expect(scene.gravityMPerSecond2).toEqual([0, 0, 0]);
    expect(scene.gravityFields).toEqual([
      {
        id: 'attracteur-central',
        kind: 'attractor',
        centerMetres: scene.tank.bounds.min.map((v, axis) => (v + scene.tank.bounds.max[axis]) / 2),
        rangeMetres: 0.3,
        softeningMetres: 0.03,
        maxAccelerationMPerSecond2: 9.81,
        profile: 'softened-quadratic-v1',
        contribution: 'external',
        affectOutsideTank: false,
        affectFluid: true,
        affectBodies: true,
        enabled: true,
      },
    ]);
    expect(scene.bodies).toEqual(T1_SCENES['lacher-balle'].bodies);
    const bounds = scene.initialFluidRegions![0].bounds;
    const volume = bounds.max.reduce((v, maximum, axis) => v * (maximum - bounds.min[axis]), 1);
    const radius = Math.cbrt((3 * volume) / (4 * Math.PI));
    expect(radius + sphereRadius(scene.bodies[0])).toBeLessThan(0.2);
    for (const corner of [bounds.min, bounds.max])
      expect(Math.hypot(...corner.map((v, a) => v - scene.gravityFields[0].centerMetres[a]))).toBeLessThan(
        scene.gravityFields[0].rangeMetres,
      );
  });
});
