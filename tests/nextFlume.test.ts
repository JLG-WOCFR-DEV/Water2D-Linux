import { describe, expect, it } from 'vitest';
import { sceneById } from '../src/next/content/scenes';
import {
  FLUME_BAR,
  FLUME_DEPTH_METRES,
  FLUME_END_METRES,
  FLUME_ID,
  FLUME_PULSES,
  FLUME_ROCK,
  FLUME_SLOPE,
} from '../src/next/content/scenes/flumeScene';
import { checkWaveMakerPulse } from '../src/next/liquid/api';
import { fixedFluidVolume, fixedFractions, fixedGeometry } from '../src/next/liquid/apic/fixedObstacles';
import { apicLayout, TIERS } from '../src/next/liquid/apic/layout';
import { decodeRockPush, gaugedCells, pushRegion, ROCK_PUSH_BYTES } from '../src/next/liquid/apic/RockPush';
import { rockShape } from '../src/next/liquid/rock';
import { openingFor } from '../src/next/play/openings';
import { minimumTierFor } from '../src/next/play/quality';
import { drawnRock, waterShader } from '../src/next/render/core/water';
import { pistonOnly, pulseLabel, pulseOptionsFor } from '../src/next/ui/forces';
import { pushCurve } from '../src/next/ui/PushGauge';

const scene = sceneById(FLUME_ID)!,
  { min, max } = scene.tank.bounds,
  layout = (() => {
    const result = apicLayout(scene, TIERS.default);
    if (!result.ok) throw new Error(result.detail);
    return result.value;
  })();

describe("Le canal d'essai", () => {
  it('lays a round bar from pane to pane, just over the water', () => {
    const shape = rockShape(FLUME_ROCK),
      { x, y, radiusMetres: r } = FLUME_BAR;
    for (const z of [min[2], 0, max[2]])
      for (let a = 0; a < 2 * Math.PI; a += 0.3)
        expect(shape(x + 1.3 * r * Math.cos(a), y + 1.3 * r * Math.sin(a), z)).toBeCloseTo(0.3 * r, 4);
    expect(y - r).toBeGreaterThanOrEqual(FLUME_DEPTH_METRES);
    expect(y - r - FLUME_DEPTH_METRES).toBeLessThan(0.02);
    // Where the water at rest meets the slope.
    const waterline =
      FLUME_SLOPE.toeMetres +
      ((FLUME_END_METRES - FLUME_SLOPE.toeMetres) * FLUME_DEPTH_METRES) / FLUME_SLOPE.topMetres;
    const boxes = fixedGeometry(scene, layout);
    if (!boxes.ok) throw new Error(boxes.detail);
    expect(fixedFluidVolume(scene, boxes.value, layout)).toBeCloseTo(
      (waterline - min[0] - (waterline - FLUME_SLOPE.toeMetres) / 2) * FLUME_DEPTH_METRES * (max[2] - min[2]),
      4,
    );
  });
  it('ends on a slope of sand from the floor to the far pane, well past the bar', () => {
    const shape = rockShape(FLUME_ROCK),
      run = FLUME_END_METRES - FLUME_SLOPE.toeMetres;
    for (const share of [0.1, 0.5, 0.95])
      expect(shape(FLUME_SLOPE.toeMetres + share * run, share * FLUME_SLOPE.topMetres, 0)).toBeCloseTo(0, 4);
    expect(shape(FLUME_SLOPE.toeMetres - 0.05, 0.001, 0)).toBeGreaterThan(0);
    expect(shape(FLUME_END_METRES - 0.001, 0.001, 0)).toBeLessThan(0); // no hollow under it
    // The picture tells them apart by the place along the tank.
    const paintedTo = Number(waterShader('box', 'painted').match(/const PAINTED_TO = ([\d.]+);/)![1]);
    expect(paintedTo).toBeGreaterThan(FLUME_BAR.x + FLUME_BAR.radiusMetres);
    expect(paintedTo).toBeLessThan(FLUME_SLOPE.toeMetres);
  });
  it('leaves the strongest stroke clear of the bar, and offers three that come home by themselves', () => {
    const strokes = pulseOptionsFor(FLUME_ID);
    expect(strokes.map((option) => option.id)).toEqual(['small', 'medium', 'strong']);
    for (const { spec } of strokes) {
      expect(checkWaveMakerPulse(spec).ok).toBe(true);
      expect(spec.holdSeconds).toBeGreaterThan(1); // the wave has struck
      expect(min[0] + spec.strokeMetres).toBeLessThan(FLUME_BAR.x - FLUME_BAR.radiusMetres - 0.1);
    }
    expect(pulseLabel(strokes[2], strokes, 'fr')).toBe('300 mm');
    expect(pistonOnly(FLUME_ID)).toBe(true);
    expect(minimumTierFor(FLUME_ID)).toBe('default');
    expect(openingFor(FLUME_ID)).toEqual([{ tick: 60, kind: 'piston', pulse: FLUME_PULSES.medium }]);
  });
  it('gauges the cells the bar shuts in part, and those only', () => {
    const boxes = fixedGeometry(scene, layout);
    if (!boxes.ok) throw new Error(boxes.detail);
    const { lo, size } = pushRegion(
        fixedFractions(boxes.value, layout),
        layout.dims,
        gaugedCells(FLUME_ROCK, layout),
      )!,
      cells = (2 * FLUME_BAR.radiusMetres) / layout.dxMetres,
      centre = [FLUME_BAR.x, FLUME_BAR.y].map((v, a) => (v - layout.originMetres[a]) / layout.dxMetres);
    for (const a of [0, 1]) {
      expect(size[a]).toBeGreaterThanOrEqual(Math.ceil(cells));
      expect(size[a]).toBeLessThanOrEqual(Math.ceil(cells) + 2);
      expect(Math.abs(lo[a] + size[a] / 2 - centre[a])).toBeLessThan(1);
    }
    expect(size[2] * layout.dxMetres).toBeGreaterThanOrEqual(max[2] - min[2]);
    expect(pushRegion(new Float32Array(4 * 4 * 4 * 4).fill(1), [3, 3, 3])).toBeNull();
  });
  it('reads the ring from its oldest quantum to the newest, before and after it has gone round', () => {
    const ring = (written: number) => {
      const bytes = new ArrayBuffer(ROCK_PUSH_BYTES),
        slots = (ROCK_PUSH_BYTES - 16) / 8,
        forces = new Float32Array(bytes, 16);
      new Uint32Array(bytes)[0] = written;
      for (let q = Math.max(0, written - slots); q < written; q++) forces.set([q, -q], 2 * (q % slots));
      return decodeRockPush(bytes, 2);
    };
    expect(ring(0).forces).toEqual([]);
    expect(ring(3).forces.map(([along]) => along)).toEqual([0, 2, 4]);
    const round = ring(1000).forces;
    expect(round).toHaveLength(512);
    expect(round[0]).toEqual([2 * 488, -2 * 488]);
    expect(round.at(-1)).toEqual([2 * 999, -2 * 999]);
  });
  it('draws the newest push at the right edge, on a scale that still water leaves flat', () => {
    const flat = pushCurve([0, 0.01, 0], { width: 100, height: 40 }, 5);
    expect(flat.line.split(' ').map((p) => Number(p.split(',')[0]))).toEqual([50, 75, 100]);
    for (const point of flat.line.split(' ')) expect(Number(point.split(',')[1])).toBeCloseTo(flat.zero, 0);
    const hit = pushCurve([0, 10, -5], { width: 100, height: 40 })
      .line.split(' ')
      .map((p) => Number(p.split(',')[1]));
    expect(hit[1]).toBeCloseTo(1);
    expect(hit[2]).toBeCloseTo(39);
  });
  it('is painted, where the cove is stone', () => {
    expect(drawnRock(scene.world.rock)).toBe('painted');
    expect(drawnRock(sceneById('crique')!.world.rock)).toBe('stone');
    expect(drawnRock(undefined)).toBe(false);
    expect(waterShader('box', 'painted')).toContain('const PAINTED = true;');
    expect(waterShader('box', 'stone')).toContain('const PAINTED = false;');
  });
});
