import { describe, expect, it } from 'vitest';
import { sceneById } from '../src/next/content/scenes';
import {
  BLOWHOLE_DEPTH_METRES,
  BLOWHOLE_ID,
  BLOWHOLE_ROCK,
  BLOWHOLE_WAVES,
} from '../src/next/content/scenes/blowholeScene';
import { fixedFluidVolume, fixedGeometry } from '../src/next/liquid/apic/fixedObstacles';
import { apicLayout, TIERS } from '../src/next/liquid/apic/layout';
import { freeVolume, rockShape } from '../src/next/liquid/rock';
import { minimumTierFor } from '../src/next/play/quality';
import { floorStyleOf } from '../src/next/render/core/scene/environment';
import { pistonOnly, sceneRhythms, waveMachinePiston } from '../src/next/ui/forces';

const scene = sceneById(BLOWHOLE_ID)!,
  { min, max } = scene.tank.bounds,
  layout = (() => {
    const result = apicLayout(scene, TIERS.default);
    if (!result.ok) throw new Error(result.detail);
    return result.value;
  })(),
  shape = rockShape(BLOWHOLE_ROCK);

describe('Le souffleur', () => {
  it('leaves the water one way through, from the sea to the top of the chimney, three cells wide at least', () => {
    const z = max[2] - 0.02,
      free = (x: number, y: number) => shape(x, y, z) > 0;
    for (let x = 0; x < 0.33; x += 0.01) expect(free(x, 0.095), `cave at ${x}`).toBe(true);
    for (let y = 0.09; y < 0.3; y += 0.01) {
      let open = 0;
      for (let x = 0.25; x < 0.42; x += 0.002) if (free(x, y)) open += 0.002;
      expect(open, `chimney at ${y}`).toBeGreaterThan(3 * layout.dxMetres);
    }
    // Roofed over between the sea and the chimney, and closed at the back.
    expect(free(0.22, 0.18)).toBe(false);
    expect(free(0.45, 0.095)).toBe(false);
  });
  it('gives the solver the volume the rock leaves to the sea', () => {
    const boxes = fixedGeometry(scene, layout);
    if (!boxes.ok) throw new Error(boxes.detail);
    const wanted = freeVolume(BLOWHOLE_ROCK, [...min], [max[0], BLOWHOLE_DEPTH_METRES, max[2]]);
    expect(fixedFluidVolume(scene, boxes.value, layout) / wanted).toBeCloseTo(1, 1);
  });
  it('leaves the piston its stroke, and offers its own rhythm or one far off it', () => {
    const reach = 2 * BLOWHOLE_WAVES.amplitudeMetres + 0.02;
    for (let y = 0.05; y < BLOWHOLE_DEPTH_METRES; y += 0.02)
      for (let z = min[2] + 0.02; z < max[2]; z += 0.03)
        expect(shape(min[0] + reach, y, z)).toBeGreaterThan(0);
    expect(pistonOnly(BLOWHOLE_ID)).toBe(true);
    expect(sceneRhythms(BLOWHOLE_ID)).toEqual(['resonance', 'offbeat']);
    const piston = (rhythm: 'resonance' | 'offbeat') =>
      waveMachinePiston(
        { rhythm, height: 'medium' },
        max[0] - min[0],
        BLOWHOLE_DEPTH_METRES,
        scene.waveMaker,
      );
    expect(piston('resonance')).toEqual(BLOWHOLE_WAVES);
    expect(piston('offbeat').frequencyHz).toBeLessThan(0.3);
    expect(minimumTierFor(BLOWHOLE_ID)).toBe('default');
    expect(floorStyleOf(BLOWHOLE_ID)).toBe('sand');
  });
});
