import { expect, it } from 'vitest';
import {
  fixedBoxes,
  boxDistance,
  simplexOpenFraction,
  encodeFixedBoxes,
  FIXED_BOX_BYTES,
  fixedFractions,
  fixedFluidVolume,
  fixedGeometry,
  SLIVER_CELLS,
} from '../src/next/liquid/apic/fixedObstacles';
import { valveStops } from '../src/next/liquid/apic/valve';
import { TIERS, apicLayout } from '../src/next/liquid/apic/layout';
import * as sceneSets from '../src/next/content/scenes';
import type { SceneDoc4 } from '../src/next/scene-v2/types';
import type { Result } from '../src/next/contracts/common';
import { productBaseScene } from '../src/next/liquid/productTank';
import type { Collider } from '../src/next/contracts/scene';
import type { ApicLayout } from '../src/next/liquid/apic/layout';
const layout: ApicLayout = {
  dxMetres: 0.1,
  dims: [4, 4, 4],
  lo: [0, 0, 0],
  hi: [4, 4, 4],
  originMetres: [0, 0, 0],
  tank: { min: [0, 0, 0], max: [0.4, 0.4, 0.4] },
};
const box: Collider = {
  id: 'box',
  friction: 0,
  shape: { kind: 'box', halfExtentMetres: [0.2, 0.1, 0.3] },
  transform: { position: [0.1, 0.2, 0.3], orientation: [0, 0, 0, 1], scale: [1, 1, 1] },
};
it('uses SI, xyzw rotations and local scaling; encodes the immutable ABI', () => {
  const theta = Math.atan(0.5),
    c = {
      ...box,
      transform: {
        ...box.transform,
        orientation: [0, 0, Math.sin(theta / 2), Math.cos(theta / 2)] as const,
        scale: [2, 1, 1] as const,
      },
    };
  const boxes = fixedBoxes([c], layout);
  if (!boxes.ok) throw new Error(boxes.detail);
  const b = boxes.value[0];
  expect(b.center).toEqual([1, 2, 2.9999999999999996]);
  expect(boxDistance(b, b.center)).toBeCloseTo(-1);
  const surface = b.center.map((v, a) => v + 4 * b.axes[0][a]);
  expect(boxDistance(b, surface)).toBeCloseTo(0);
  const encoded = encodeFixedBoxes(boxes.value);
  expect(encoded.byteLength).toBe(FIXED_BOX_BYTES);
  expect(new Uint32Array(encoded)[0]).toBe(1);
  expect(fixedBoxes([], layout)).toEqual({ ok: true, value: [] });
});
it('refuses unsupported shapes, friction, thin boxes and invalid transforms before GPU allocation', () => {
  for (const c of [
    { ...box, shape: { kind: 'sphere', radiusMetres: 0.1 } },
    { ...box, friction: 0.2 },
    { ...box, transform: { ...box.transform, scale: [1, 0, 1] } },
    { ...box, transform: { ...box.transform, orientation: [0, 0, 0, 2] } },
    { ...box, shape: { kind: 'box', halfExtentMetres: [0.2, 0.01, 0.2] } },
  ] as Collider[])
    expect(fixedBoxes([c], layout).ok).toBe(false);
  expect(fixedBoxes(Array(8).fill(box), layout).ok).toBe(true); // Fontaine: eight boxes, four before
  expect(fixedBoxes(Array(9).fill(box), layout).ok).toBe(false);
});
it('clips simplex areas and volumes against independent analytic plane cuts', () => {
  const triangle = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    ],
    tetra = [...triangle, [0, 0, 1]];
  expect(
    simplexOpenFraction(
      triangle,
      triangle.map((p) => p[0] - 0.5),
    ),
  ).toBeCloseTo(0.25, 12);
  expect(
    simplexOpenFraction(
      tetra,
      tetra.map((p) => p[0] - 0.5),
    ),
  ).toBeCloseTo(0.125, 12);
  expect(
    simplexOpenFraction(
      tetra,
      tetra.map((p) => 0.5 - p[0]),
    ),
  ).toBeCloseTo(0.875, 12);
  for (const offset of [-1, 0, 0.1, 0.35, 0.8, 1, 2]) {
    const a = simplexOpenFraction(
      tetra,
      tetra.map((p) => p[0] + p[1] + p[2] - offset),
    );
    expect(a).toBeCloseTo(1 - Math.max(0, Math.min(1, offset)) ** 3, 11);
  }
});
it('shares exact planar face cuts with cell volumes and keeps fractions bounded', () => {
  const b = {
    center: [2, -1, 2] as const,
    half: [5, 1.5, 5] as const,
    axes: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ] as const,
  };
  const cuts = fixedFractions([b], layout),
    i = 0;
  expect(cuts[i * 4]).toBeCloseTo(0.5);
  expect(cuts[i * 4 + 1]).toBe(0);
  expect(cuts[i * 4 + 2]).toBeCloseTo(0.5);
  expect(cuts[i * 4 + 3]).toBeCloseTo(0.5);
  expect([...cuts].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true);
});
it('subtracts submerged union volume once, including overlapping boxes and rotated cuts', () => {
  const base = productBaseScene(),
    bounds = layout.tank;
  const scene = {
    ...base,
    tank: { ...base.tank, bounds },
    initialFluidRegions: [{ ...base.initialFluidRegions![0], bounds }],
  };
  const boxes = fixedBoxes([box], layout);
  if (!boxes.ok) throw new Error(boxes.detail);
  expect(fixedFluidVolume(scene, boxes.value, layout)).toBeCloseTo(0.04, 12);
  expect(fixedFluidVolume(scene, [...boxes.value, ...boxes.value], layout)).toBeCloseTo(0.04, 12);
  const rotated = {
    center: [0, 0, 0] as const,
    half: [20, 20, 20] as const,
    axes: [
      [Math.SQRT1_2, Math.SQRT1_2, 0],
      [-Math.SQRT1_2, Math.SQRT1_2, 0],
      [0, 0, 1],
    ] as const,
  };
  expect(fixedFluidVolume(scene, [rotated], layout)).toBeCloseTo(0, 12);
});

const take = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(result.detail);
  return result.value;
};
const everyScene = Object.values(sceneSets).flatMap((set) =>
  typeof set === 'object' && set !== null && !Array.isArray(set)
    ? Object.values(set as Record<string, SceneDoc4>).filter((scene) => scene?.world && scene.colliders)
    : [],
);
it('leaves no sliver of a cell beside a box, in any scene or quality, nor at any stop of a gate', () => {
  const seen = new Set<string>();
  for (const scene of everyScene) {
    if (seen.has(scene.id) || !scene.colliders.length || scene.world.rock || scene.world.tankShape) continue;
    seen.add(scene.id);
    for (const tier of Object.values(TIERS)) {
      const first = take(apicLayout(scene, tier)),
        volume = fixedFluidVolume(scene, take(fixedGeometry(scene, first, false)), first),
        layout = take(apicLayout(scene, tier, volume)),
        boxes = take(fixedGeometry(scene, layout, false)),
        stops = (tier === TIERS.default ? (scene.world.valves ?? []) : []).flatMap((valve) => {
          const gate = scene.colliders.findIndex((c) => c.id === valve.colliderId);
          return valveStops(valve, gate, boxes, layout).boxes;
        });
      for (const box of [boxes, ...stops].flat()) {
        if (box.axes.some((axis, a) => axis[a] < 1 - 1e-9)) continue;
        box.center.forEach((c, a) => {
          const from = c - box.half[a],
            to = c + box.half[a];
          // Laid against the far glass, a box leaves nothing open behind it either.
          if (a !== 1 && to >= layout.hi[a]) expect(to).toBeGreaterThanOrEqual(Math.ceil(layout.hi[a]));
          const open = [
            from > layout.lo[a] ? from - Math.floor(from) : 0,
            to < layout.hi[a] ? Math.ceil(to) - to : 0,
          ];
          for (const gap of open)
            expect(
              gap < 1e-6 || gap >= SLIVER_CELLS,
              `${scene.id} ${tier.targetParticles} ${'xyz'[a]} ${gap}`,
            ).toBe(true);
        });
      }
    }
  }
  expect([...seen]).toEqual(
    expect.arrayContaining(['ecluse', 'siphon', 'moulin', 'vanne', 'fontaine-vasques']),
  );
});
