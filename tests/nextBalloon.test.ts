import { describe, expect, it } from 'vitest';
import { params } from '../src/next/params';
import { parseSceneForBackendV1, validateSceneDoc4 } from '../src/next/scene-v2/codec';
import { SIM_QUANTUM_SECONDS } from '../src/next/liquid/api';
import { DEFAULT_TIER, PARTICLES_PER_CELL, apicLayout, fluidVolume, seedParticles, toMetres } from '../src/next/liquid/apic/layout';
import { arrowExitSeconds, arrowKickTick, arrowWakeMetres, balloonPose, encodeMembrane, membraneTable, MEMBRANE_BYTES, MEMBRANE_CLOSED,
  MEMBRANE_SHELL_CELLS } from '../src/next/liquid/apic/balloon';
import { ballonScene } from '../src/next/content/scenes/ballonScene';
import { sceneById } from '../src/next/content/scenes';
import { EXPERIENCE_VIEWS } from '../src/next/play/views';
import type { SceneDoc4 } from '../src/next/scene-v2/types';

const spec = ballonScene.balloon!;
const layout = () => { const result = apicLayout(ballonScene, DEFAULT_TIER); if (!result.ok) throw new Error(result.detail); return result.value; };
const edit = (patch: (scene: Record<string, unknown>) => void) => { const copy = structuredClone(ballonScene) as unknown as Record<string, unknown>; patch(copy); return copy; };

describe('Ballon scene', () => {
  it('is registered, valid and framed', () => {
    expect(sceneById('ballon')).toEqual(ballonScene);
    expect(validateSceneDoc4(ballonScene, params).ok).toBe(true);
    expect(EXPERIENCE_VIEWS.ballon).toBeDefined();
    // The water sphere sits inside the membrane, leaving an air cap (a pressure reference in the closed balloon).
    const water = ballonScene.initialFluidRegions![0];
    expect(water.shape).toBe('ellipsoid');
    expect((water.bounds.max[0] - water.bounds.min[0]) / 2).toBeLessThan(spec.radiusMetres);
  });

  it('refuses a membrane outside the tank, a non-unit flight and the v1 projection', () => {
    expect(validateSceneDoc4(edit(s => { (s.balloon as { centerMetres: number[] }).centerMetres = [0.15, 0.2, 0]; }), params).ok).toBe(false);
    expect(validateSceneDoc4(edit(s => { (s.balloon as { arrowDirection: number[] }).arrowDirection = [1, 1, 0]; }), params).ok).toBe(false);
    expect(validateSceneDoc4(edit(s => { (s.balloon as { entrainmentMPerSecond: number }).entrainmentMPerSecond = 5; }), params).ok).toBe(false);
    expect(parseSceneForBackendV1(JSON.stringify(ballonScene), params).ok).toBe(false);
  });
});

describe('ellipsoid seed', () => {
  it('sizes the grid from the sphere volume and seeds only inside it', () => {
    const water = ballonScene.initialFluidRegions![0].bounds, r = (water.max[0] - water.min[0]) / 2;
    expect(fluidVolume(ballonScene)).toBeCloseTo(4 / 3 * Math.PI * r ** 3, 12);
    const grid = layout(), seed = seedParticles(ballonScene, grid);
    expect(grid.dxMetres).toBeCloseTo(Math.cbrt(fluidVolume(ballonScene) * PARTICLES_PER_CELL / DEFAULT_TIER.targetParticles), 12);
    expect(Math.abs(seed.length / 3 / DEFAULT_TIER.targetParticles - 1)).toBeLessThan(0.02);
    for (let i = 0; i < seed.length; i += 3) {
      const p = toMetres(grid, [seed[i], seed[i + 1], seed[i + 2]]);
      expect(Math.hypot(...p.map((v, a) => v - (water.min[a] + water.max[a]) / 2))).toBeLessThan(r);
    }
  });

  it('refuses an ellipsoid crossing the tank walls', () => {
    const scene = edit(s => { (s.initialFluidRegions as { bounds: { max: number[] } }[])[0].bounds.max[1] = 0.31; }) as unknown as SceneDoc4;
    expect(apicLayout(scene, DEFAULT_TIER).ok).toBe(false);
  });
});

describe('balloon clock', () => {
  it('flies the arrow at constant speed through the centre', () => {
    const atImpact = balloonPose(spec, spec.impactSeconds);
    atImpact.arrowTipMetres.forEach((v, a) => expect(v).toBeCloseTo(spec.centerMetres[a] - spec.radiusMetres * spec.arrowDirection[a], 12));
    const later = balloonPose(spec, spec.impactSeconds + 0.001);
    expect(later.arrowTipMetres[0] - atImpact.arrowTipMetres[0]).toBeCloseTo(spec.arrowSpeedMPerSecond * 0.001, 12);
    expect(arrowExitSeconds(spec) - spec.impactSeconds).toBeCloseTo(2 * spec.radiusMetres / spec.arrowSpeedMPerSecond, 12);
  });

  it('keeps the membrane closed before the impact, opens the entry then the exit, and bursts once the caps meet', () => {
    expect(balloonPose(spec, 0)).toMatchObject({ entryRadians: MEMBRANE_CLOSED, exitRadians: MEMBRANE_CLOSED, burst: false });
    const between = balloonPose(spec, (spec.impactSeconds + arrowExitSeconds(spec)) / 2);
    expect(between.entryRadians).toBeGreaterThan(0); expect(between.exitRadians).toBe(MEMBRANE_CLOSED);
    const t = spec.impactSeconds + 0.002, pose = balloonPose(spec, t);
    expect(pose.entryRadians).toBeCloseTo(spec.retractionSpeedMPerSecond * 0.002 / spec.radiusMetres, 12);
    // Entry and exit caps meet when their arcs add up to half a circumference.
    const meet = (Math.PI * spec.radiusMetres / spec.retractionSpeedMPerSecond + spec.impactSeconds + arrowExitSeconds(spec)) / 2;
    expect(balloonPose(spec, meet - 1e-6).burst).toBe(false);
    expect(balloonPose(spec, meet + 1e-6).burst).toBe(true);
  });

  it('encodes the substep membrane in cells and a table that ends burst', () => {
    const grid = layout(), steps = DEFAULT_TIER.substepsPerQuantum;
    const record = encodeMembrane(spec, grid, 0, 0, steps);
    expect(record.length * 4).toBe(MEMBRANE_BYTES);
    expect(record[3]).toBeCloseTo(spec.radiusMetres / grid.dxMetres, 5);
    expect([...record.slice(4, 7)]).toEqual(spec.arrowDirection);
    expect([record[7], record[8], record[9], record[10]]).toEqual([MEMBRANE_CLOSED, MEMBRANE_CLOSED, MEMBRANE_SHELL_CELLS, 1]);
    expect(record[12]).toBeCloseTo(spec.entrainmentMPerSecond / grid.dxMetres, 3);
    expect(record[13]).toBeCloseTo(arrowWakeMetres(grid) / grid.dxMetres, 5);
    const table = membraneTable(spec, grid, steps), records = table.length * 4 / MEMBRANE_BYTES;
    expect(records / steps).toBeGreaterThan(arrowKickTick(spec));
    expect(table[(records - 1) * 16 + 10]).toBe(0); // the last record, standing for every later tick, has no membrane
    expect(table[(arrowKickTick(spec) - 1) * steps * 16 + 10]).toBe(1);
  });

  it('kicks at the quantum of impact, from simulated ticks alone', () => {
    expect(arrowKickTick(spec)).toBe(Math.round(spec.impactSeconds / SIM_QUANTUM_SECONDS));
    expect(arrowKickTick({ ...spec, impactSeconds: 0.251 })).toBe(31);
  });
});
