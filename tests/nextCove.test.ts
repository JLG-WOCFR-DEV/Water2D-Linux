import { describe, expect, it } from 'vitest';
import { params } from '../src/next/params';
import { sceneById } from '../src/next/content/scenes';
import {
  COVE_DEPTH_METRES,
  COVE_ID,
  COVE_ROCK,
  COVE_SPACED_WAVES,
} from '../src/next/content/scenes/coveScene';
import { fixedFluidVolume, fixedGeometry } from '../src/next/liquid/apic/fixedObstacles';
import { apicLayout, TIERS } from '../src/next/liquid/apic/layout';
import { bakeRock, ROCK_NODES_PER_CELL, rockDistance } from '../src/next/liquid/apic/rockField';
import { freeVolume, reliefReach, rockShape, sampleRock } from '../src/next/liquid/rock';
import { minimumTierFor } from '../src/next/play/quality';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';
import { splitAt } from '../src/next/ui/ViewDivider';
import { floorStyleOf } from '../src/next/render/core/scene/environment';

const scene = sceneById(COVE_ID)!,
  { min, max } = scene.tank.bounds,
  layout = (() => {
    const result = apicLayout(scene, TIERS.default);
    if (!result.ok) throw new Error(result.detail);
    return result.value;
  })(),
  rock = bakeRock(COVE_ROCK, layout),
  shape = rockShape(COVE_ROCK),
  cells = (p: readonly number[]) => p.map((v, a) => (v - layout.originMetres[a]) / layout.dxMetres);

describe('La crique', () => {
  it('bakes the same rock each time, with a slope of one near its surface', () => {
    expect(rock.nodes).toEqual(layout.dims.map((n) => n * ROCK_NODES_PER_CELL + 1));
    expect(bakeRock(COVE_ROCK, layout).distances).toEqual(rock.distances);
    const [nx, ny, nz] = rock.nodes,
      at = (i: number, j: number, k: number) => rock.distances[i + nx * (j + ny * k)],
      slopes: number[] = [];
    for (let k = 1; k < nz - 1; k++)
      for (let j = 1; j < ny - 1; j++)
        for (let i = 1; i < nx - 1; i++)
          if (Math.abs(at(i, j, k)) < 1.5)
            slopes.push(
              Math.hypot(
                at(i + 1, j, k) - at(i - 1, j, k),
                at(i, j + 1, k) - at(i, j - 1, k),
                at(i, j, k + 1) - at(i, j, k - 1),
              ),
            ); // two half cells apart: a cell
    slopes.sort((a, b) => a - b);
    expect(slopes.length).toBeGreaterThan(1000);
    expect(slopes[Math.floor(slopes.length / 2)]).toBeCloseTo(1, 1);
  });
  it('keeps the stone where the shape puts it, within the relief', () => {
    let apart = 0,
      seen = 0;
    for (let x = min[0] + 0.03; x < max[0]; x += 0.05)
      for (let y = 0.02; y < max[1]; y += 0.04)
        for (let z = min[2] + 0.03; z < max[2]; z += 0.05) {
          const wanted = shape(x, y, z);
          if (Math.abs(wanted) < reliefReach(COVE_ROCK)) continue;
          seen++;
          if (Math.sign(wanted) !== Math.sign(rockDistance(rock, cells([x, y, z])))) apart++;
        }
    expect(seen).toBeGreaterThan(500);
    expect(apart / seen).toBeLessThan(0.01);
  });
  it('is read from its shape to the bit near the surface, and on the right side of it elsewhere', () => {
    const step = 0.011,
      nodes = [90, 34, 60],
      first = [min[0] - 0.002, 0.003, min[2] + 0.001],
      seen = sampleRock(
        COVE_ROCK,
        new Float64Array(nodes[0] * nodes[1] * nodes[2]),
        nodes,
        first,
        [step, step, step],
        step,
      );
    let near = 0,
      wrong = 0;
    for (let k = 0, at = 0; k < nodes[2]; k++)
      for (let j = 0; j < nodes[1]; j++)
        for (let i = 0; i < nodes[0]; i++, at++) {
          const wanted = shape(first[0] + i * step, first[1] + j * step, first[2] + k * step) / step;
          if (Math.abs(wanted) <= 2) near++;
          if (Math.abs(wanted) <= 2 ? seen[at] !== wanted : seen[at] < 0 !== wanted < 0) wrong++;
        }
    expect(near).toBeGreaterThan(5000);
    expect(wrong).toBe(0);
  });
  it('gives the solver the volume the rock leaves to the sea', () => {
    const boxes = fixedGeometry(scene, layout);
    if (!boxes.ok) throw new Error(boxes.detail);
    const wanted = freeVolume(COVE_ROCK, [...min], [max[0], COVE_DEPTH_METRES, max[2]]);
    expect(fixedFluidVolume(scene, boxes.value, layout) / wanted).toBeCloseTo(1, 1);
    expect(wanted).toBeLessThan(0.75 * COVE_DEPTH_METRES * (max[0] - min[0]) * (max[2] - min[2]));
  });
  it('leaves the piston its stroke, and never opens below the normal quality', () => {
    const strokes = [scene.waveMaker!, COVE_SPACED_WAVES].map((waves) => waves.amplitudeMetres * 2),
      reach = Math.max(...strokes) + 0.02;
    for (let y = 0.05; y < COVE_DEPTH_METRES; y += 0.02)
      for (let z = min[2] + 0.02; z < 0.3; z += 0.03) expect(shape(min[0] + reach, y, z)).toBeGreaterThan(0);
    expect(minimumTierFor(COVE_ID)).toBe('default');
    expect(floorStyleOf(COVE_ID)).toBe('sand');
    expect(floorStyleOf('piscine')).toBe('pool');
    expect(floorStyleOf('calme')).toBe('atelier');
  });
  it('is refused with a rock that is not one', () => {
    const ok = (value: unknown) =>
      validateSceneDoc4({ ...scene, world: { ...scene.world, rock: value } }, params).ok;
    expect(ok(COVE_ROCK)).toBe(true);
    expect(ok({ ...COVE_ROCK, blocks: [] })).toBe(false);
    expect(ok({ ...COVE_ROCK, blendMetres: -1 })).toBe(false);
    expect(ok({ ...COVE_ROCK, blocks: [{ ...COVE_ROCK.blocks[0], halfExtentMetres: [0, 1, 1] }] })).toBe(
      false,
    );
  });
});

describe('the divider of the debug views', () => {
  it('follows the pointer and never leaves the picture', () => {
    expect(splitAt(250, 1000)).toBe(0.25);
    expect(splitAt(-40, 1000)).toBe(0.04);
    expect(splitAt(2000, 1000)).toBe(0.96);
    expect(splitAt(10, 0)).toBe(0.5);
  });
});
