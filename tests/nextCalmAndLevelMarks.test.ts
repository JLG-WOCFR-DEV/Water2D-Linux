import { describe, expect, it } from 'vitest';
import {
  CALM_AFTER_SECONDS,
  CALM_RAMP_SECONDS,
  CALM_RATE_PER_SECOND,
  calmFactors,
  LIVE,
} from '../src/next/liquid/apic/calm';
import { sceneById } from '../src/next/content/scenes';
import { VASES_LEVELS } from '../src/next/content/scenes/vasesScene';
import { params } from '../src/next/params';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';
import { levelMarksFor } from '../src/next/liquid/runtime';
import { readFileSync } from 'node:fs';
import { FOAM_DECAY_FRESH_SECONDS, FOAM_DECAY_SEA_SECONDS } from '../src/next/render/core/WaterRenderer';

describe('O3: calm water drawn flat, foam that fades as water does', () => {
  const density = readFileSync('src/next/render/core/water/01-density.wgsl', 'utf8');
  const splashes = readFileSync('src/next/render/core/water/08-splashes.wgsl', 'utf8');
  it('levels the splatted surface on the median of the solver columns, inside an obstacle at the water beside it', () => {
    expect(density.match(/levelled\(myPos, /g)?.length).toBe(1);
    expect(density).toContain('const CALM_WINDOW = 3;');
    expect(density).toContain(
      'let column = select(myPos.xz, here.centroid, inObstacle && here.weight > 0.5);',
    );
    expect(density).toContain('levelled(vec3f(column.x, myPos.y, column.y), densityVal)');
    expect(density).toContain('if (calm <= 0.0) { return raw; }');
  });
  it('draws calm water at its volume: particle counts per column, area-weighted over the basin, trapped water left out', () => {
    const solver = readFileSync('src/next/liquid/apic/apic3d.wgsl', 'utf8');
    const sim = readFileSync('src/next/liquid/apic/ApicSim3d.ts', 'utf8');
    const renderer = readFileSync('src/next/render/core/WaterRenderer.ts', 'utf8');
    // Solver, display only: what the particles fill beyond the open room under the top cell stands over its open area.
    expect(solver).toContain('out = vec2f(P.lo.w + (f32(top) + (water - room) / area) * P.hi.w, area);');
    expect(solver).toContain('let floor = max(P.lo.y, 0.0);');
    expect(sim).toContain("if (calm[q].amount > 0) run('massLevel', 'massLevel', ...columns);");
    expect(sim).toContain("format: 'rg32float',");
    // Renderer: blocks of 4 x 4 columns, one basin (half a cell), outliers beyond a cell and a half left out.
    expect(density).toContain('const CALM_BLOCK_WINDOW = 8;');
    expect(density).toContain('abs(mass.x - h) > CALM_MASS_OUTLIER * R.surface.z');
    expect(density).toContain('abs(block.z / block.w - median) > 0.5 * R.surface.z');
    expect(density).toContain(
      'calmLevels[index] = select(median, sum / max(weight, 1e-6), weight >= CALM_MASS_WEIGHT);',
    );
    expect(renderer).toContain("compute('calmMassBlocks'),");
    expect(renderer).toContain('[64, { buffer: blocks }],');
  });
  it('draws foam lives from the measured exponential decay, fresh and sea water', () => {
    expect(FOAM_DECAY_FRESH_SECONDS).toBe(2.5);
    expect(FOAM_DECAY_SEA_SECONDS).toBe(3.9);
    expect(splashes).toContain('min(-tau * log(max(u, 1e-4)), 4.0 * tau)');
    expect(splashes).not.toContain('5.0 + 5.0 * hash1(seed + 4u)');
  });
});

describe('O3: water against a fixed obstacle (the partition of the communicating vessels)', () => {
  const density = readFileSync('src/next/render/core/water/01-density.wgsl', 'utf8');
  const shading = readFileSync('src/next/render/core/water/06-shading.wgsl', 'utf8');
  it('reads particles packed against a solid face as rest density, only under the free surface', () => {
    expect(density).toContain('const BULK_DEPTH = 3;');
    expect(density).toContain(
      'nearObstacleTaps(vec3i(id) + vec3i(0, 2 * stride, 0), nearMask, nObs, stride, false)',
    );
    expect(density).toContain('packed = max(packed, deep.sum / (deep.weight * rest));');
    expect(density).toContain('densityVal /= packed;');
  });
  it('sees a solid that touches a pane wet beside water at its height, and finds no water surface inside it', () => {
    expect(shading.match(/= wetAtGlass\(/g)?.length).toBe(3);
    expect(shading).toMatch(/if \(insideObstacle\(q, 0\.0\) < 0\) \{[^{}]*for[^]*?return wet\(clamp\(/);
    expect(shading).toContain('if (plate > 2e-5) { t = marchSurface(origin, direction, limit, inWater); }');
  });
});

const QUANTUM = 1 / 120,
  SUBSTEP = QUANTUM / 2,
  ticks = (seconds: number) => Math.round(seconds / QUANTUM);

describe('calm (O3: water left alone settles)', () => {
  it('leaves the water live until the idle delay', () => {
    expect(calmFactors(0, QUANTUM, SUBSTEP)).toBe(LIVE);
    expect(calmFactors(ticks(CALM_AFTER_SECONDS), QUANTUM, SUBSTEP)).toBe(LIVE);
  });

  it('ramps the damping in and the FLIP share out', () => {
    const mid = calmFactors(ticks(CALM_AFTER_SECONDS + CALM_RAMP_SECONDS / 2), QUANTUM, SUBSTEP);
    expect(mid.amount).toBeCloseTo(0.5, 6);
    expect(mid.flipScale).toBeCloseTo(0.5, 6);
    expect(mid.keep).toBeCloseTo(Math.exp(-CALM_RATE_PER_SECOND * 0.5 * SUBSTEP), 9);
    const full = calmFactors(ticks(CALM_AFTER_SECONDS + CALM_RAMP_SECONDS + 30), QUANTUM, SUBSTEP);
    expect(full).toEqual({ keep: Math.exp(-CALM_RATE_PER_SECOND * SUBSTEP), flipScale: 0, amount: 1 });
  });

  it('never stops the water outright: a second of full calm keeps e^-2 of a velocity', () => {
    const full = calmFactors(ticks(60), QUANTUM, SUBSTEP);
    expect(full.keep ** (1 / SUBSTEP)).toBeCloseTo(Math.exp(-CALM_RATE_PER_SECOND), 9);
  });
});

describe('level marks (O3)', () => {
  it('puts one scale on each side of the vases partition, numbers away from it', () => {
    const marks = sceneById('vases-communicants')!.world.levelMarks!;
    expect(marks.stepMetres).toBe(0.01);
    expect(marks.majorEvery).toBe(5);
    expect(marks.scales.map((s) => [Math.sign(s.xMetres), s.labelSide])).toEqual([
      [-1, 'left'],
      [1, 'right'],
    ]);
  });

  it('widens the vases hole to 3.2 x 1.6 cm so the branches level out in about ten seconds', () => {
    expect(VASES_LEVELS.hole).toBeCloseTo(0.016, 9);
    expect(VASES_LEVELS.holeWidth).toBeCloseTo(0.032, 9);
  });

  it('shows Torricelli its scale on the reservoir and the other tanks one at each end', () => {
    expect(sceneById('jets-torricelli')!.world.levelMarks!.scales).toHaveLength(1);
    const calme = sceneById('calme')!;
    expect(calme.world.levelMarks).toBeUndefined();
    const marks = levelMarksFor(calme);
    expect(marks.scales.map((s) => s.labelSide)).toEqual(['right', 'left']);
    expect(marks.scales[0].xMetres).toBeCloseTo(calme.tank.bounds.min[0] + 0.03, 9);
  });

  it('rejects a fractional major step and more than four scales', () => {
    const scene = sceneById('vases-communicants')!;
    const withMarks = (levelMarks: unknown) =>
      validateSceneDoc4({ ...scene, world: { ...scene.world, levelMarks } }, params);
    expect(withMarks(scene.world.levelMarks).ok).toBe(true);
    expect(withMarks({ ...scene.world.levelMarks, majorEvery: 2.5 }).ok).toBe(false);
    const scale = { xMetres: 0, labelSide: 'left' };
    expect(
      withMarks({ stepMetres: 0.01, majorEvery: 5, scales: [scale, scale, scale, scale, scale] }).ok,
    ).toBe(false);
  });
});
