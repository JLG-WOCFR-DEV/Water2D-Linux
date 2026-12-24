import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import experiences from '../src/next/content/experiences.json';
import { sceneById } from '../src/next/content/scenes';
import { APIC_LIMITS, apicLayout, TIERS } from '../src/next/liquid/apic/layout';
import { STRUCTURE_CHOICES } from '../src/next/liquid/apic/tuning';
import { readGraphicsPreference, saveGraphicsPreference } from '../src/next/liquid/graphicsPrefs';
import { PaceGovernor } from '../src/next/liquid/pace';
import { isLiquidTier, raiseToMinimum } from '../src/next/liquid/tier';
import { TRAY_OBJECTS, traySize } from '../src/next/ui/objectTray';

describe('O3: the ultra tier (524 k particles)', () => {
  it('is a tier the query, the preference and the pace governor know', () => {
    expect(isLiquidTier('ultra')).toBe(true);
    expect(TIERS.ultra.targetParticles).toBe(APIC_LIMITS.maxParticles);
    expect(STRUCTURE_CHOICES.targetParticles).toContain(524_288);
    expect(raiseToMinimum('ultra', 'default', null, 'default')).toBe('ultra');
    const governor = new PaceGovernor('ultra');
    let now = 0,
      sim = 0;
    for (let i = 0; i < 200; i++) {
      now += 50;
      sim += 0.025;
      governor.sample({ nowMs: now, simSeconds: sim, paused: false, visible: true, rate: 1 });
    }
    expect(governor.status().suggestedTier).toBe('high');
  });
  it('lays out every experience, a long tank with a larger cell than its budget asks', () => {
    for (const experience of experiences.experiences) {
      const scene = sceneById(experience.scene);
      if (!scene) continue;
      for (const tier of [TIERS.high, TIERS.ultra]) {
        const layout = apicLayout(scene, tier);
        expect(layout.ok, `${experience.id} at ${tier.targetParticles}`).toBe(true);
        if (layout.ok)
          expect(Math.max(...layout.value.dims)).toBeLessThanOrEqual(APIC_LIMITS.maxCellsPerAxis);
      }
    }
    const wave = apicLayout(sceneById('vague-solitaire')!, TIERS.ultra);
    expect(wave.ok && wave.value.dims[0]).toBe(255);
  });
});

describe('O3: the fine surface (two density voxels per solver cell)', () => {
  const density = readFileSync('src/next/render/core/water/01-density.wgsl', 'utf8');
  const renderer = readFileSync('src/next/render/core/WaterRenderer.ts', 'utf8');
  it('is a saved graphics option that halves the density voxel', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
    expect(readGraphicsPreference(storage)?.fineSurface).toBeUndefined();
    saveGraphicsPreference({ fineSurface: true }, storage);
    expect(readGraphicsPreference(storage)?.fineSurface).toBe(true);
    expect(renderer).toContain('const voxel = dx / this.surfaceDetail;');
    expect(renderer).toContain('return voxels * 16 <= budget ? voxel : dx;');
  });
  it('blurs in three separable passes, then raises the bulk to the solver-resolution field', () => {
    for (const entry of ['fn blurX(', 'fn blurY(', 'fn blurZ(', 'fn coarseX(', 'fn coarseY(']) {
      expect(density).toContain(entry);
      expect(renderer).toContain(`compute('${entry.slice(3, -1)}')`);
    }
    expect(density).toContain(
      'if (bulk >= F.volumeDims.w && coarseDensity(vec3i(id) + vec3i(0, 2 * stride, 0), rest) >= F.volumeDims.w)',
    );
    expect(renderer).toContain('if (this.surfaceDetail > 1) {');
  });
  it('fills the gap between the particles and an object under water only', () => {
    expect(density).toContain('var probe = vec3i(id) + vec3i(0, 2 * stride, 0);');
    expect(density).toContain('underBody = binomialTaps(probe, stride, true).sum / (4096.0 * rest);');
    expect(density).toContain('if (skipBodies && insideBody(tapPos)) { continue; }');
  });
  it('gives the voxels beside a fixed box the same rule: no air pocket between a pebble and the glass (S2)', () => {
    const resolve = density.slice(density.indexOf('fn resolve('), density.indexOf('const BULK_DEPTH'));
    expect(resolve).toContain('underBody = waterAroundBody(id, myPos, 0u, 0u, stride, rest);');
    expect(resolve).toContain(
      'underBody = near * min(waterAroundBody(id, myPos, nearMask, nObs, stride, rest), 1.0);',
    );
    expect(resolve).toContain('nearObstacleTaps(vec3i(id), nearMask, nObs, stride, submerged)');
    expect(resolve).toContain('densityVal = max(densityVal, underBody);');
    expect(density).toContain('if (blocked || (skipBodies && insideBody(tapPos))) { continue; }');
  });
  it('fills the gap under a body resting on the floor: the under-water test looks past the body', () => {
    expect(density).toMatch(/step < 32 && insideBody\([^)]*\(vec3f\(probe\) \+ 0\.5\)/);
    expect(density).toContain('underBody = near * min(underBody, 1.0);');
    expect(density).toContain('var density = max(sum / (4096.0 * rest), underBody);');
  });
});

describe('O3: a large heavy object raises the water by its volume', () => {
  it('offers a boulder sized to the tank', () => {
    const boulder = TRAY_OBJECTS.find((o) => o.id === 'boulder')!;
    expect(boulder.materialId).toBe('granite');
    const basin = { min: [-0.3, 0, -0.2], max: [0.3, 0.3, 0.2] };
    expect(traySize(boulder, basin)).toBeCloseTo(0.08);
    const cup = { min: [-0.0375, 0, -0.0375], max: [0.0375, 0.1, 0.0375] };
    expect(traySize(boulder, cup)).toBeCloseTo(0.015);
    const other = TRAY_OBJECTS.find((o) => o.tankFraction === undefined)!;
    expect(traySize(other, cup)).toBe(other.sizeMetres);
  });
  it('compares the kernel sum beside a body with the rest weight of its open part, both ways', () => {
    const wgsl = readFileSync('src/next/liquid/apic/apic3d.wgsl', 'utf8');
    const rhs = wgsl.slice(wgsl.indexOf('fn cellDensity'), wgsl.indexOf('fn densityShift'));
    expect(wgsl).toContain('fn openKernelWeight(c: vec3i, bodies: bool, surface: bool) -> f32');
    // Beside a body alone the closed part is the body's fill itself, bit for bit as before the surface weights.
    expect(wgsl).toContain('if (bodies) { closed = bodyFillAt(vec3f(n) + 0.5); }');
    expect(rhs).toContain('open = openKernelWeight(c, true, false);');
    expect(rhs).toContain('if (open < 3.0) { bulk = false; }');
    expect(rhs).toContain('let kernel = sum / (max(open, 0.5) * P.sim.z) - 1.0;');
  });
  it('reads calming water by particle count, corrects its bulk drift, and leaves live water as it was', () => {
    const wgsl = readFileSync('src/next/liquid/apic/apic3d.wgsl', 'utf8');
    const sim = readFileSync('src/next/liquid/apic/ApicSim3d.ts', 'utf8');
    const cell = wgsl.slice(wgsl.indexOf('fn cellDensity'), wgsl.indexOf('fn densityShift'));
    // Count only where nothing cuts the cell, scaled by the part inside the tank; both ways under the surface.
    expect(cell).toContain('let rest = P.sim.z * inside.x * inside.y * inside.z;');
    // Live too between glass panes (S2), where LIVELY_SPEED is set; 0 elsewhere.
    expect(cell).toContain('if (whole && (P.calm.z > 0.0 || LIVELY_SPEED > 0.0) && rest >= 0.5 * P.sim.z) {');
    expect(wgsl).toContain('override LIVELY_SPEED: f32 = 0.0;');
    expect(cell).toContain(
      'if (cellPhi(c) < -1.0) { return CellDensity(liveMargin(particles / rest - 1.0, 0.3), true, true); }',
    );
    // At the surface: excess only, from the wet part of the kernels or the count beyond one particle of noise.
    expect(cell).toContain('let packed = (particles - 1.0) / rest - 1.0;');
    expect(cell).toContain('let excess = max(sum / (max(wet, 0.5) * P.sim.z) - 1.0, packed);');
    expect(cell).toContain('return CellDensity(share * excess, false, true);');
    // Whole once the water calms; live, between glass panes, a small part, and nothing for a particle or two (S3).
    expect(cell).toContain(
      'let share = select(min(LIVE_SURFACE_GAIN / densityGain(), 1.0), 1.0, P.calm.z > 0.0);',
    );
    expect(wgsl).toContain('if (LIVELY_SPEED <= 0.0 || P.calm.z > 0.0) { return error; }');
    expect(cell).toContain('return CellDensity(kernel, bulk, true);');
    for (const cut of [
      'FIXED_CAVITY) {\n    whole = false;',
      'bulk = false; whole = false; }',
      '      whole = false;\n      open',
    ])
      expect(cell).toContain(cut);
    // The drift of the bulk is read only while calming, and summed then only.
    expect(cell).toContain('let drift = select(0.0, bulkDrift(), cell.bulk && P.calm.z > 0.0);');
    expect(sim).toContain("if (calm[q].amount > 0) run('densityMean', 'densityMean', cellGroups);");
    expect(sim).toContain('encoder.clearBuffer(this.buffers.densityMean);');
    expect(sim).toMatch(/const densityCells = \{[^}]*3: b\.cellCount,/s);
  });
  it('excludes bodies from the free-surface level set and shifts particles after G2P with body contact', () => {
    const wgsl = readFileSync('src/next/liquid/apic/apic3d.wgsl', 'utf8');
    const sim = readFileSync('src/next/liquid/apic/ApicSim3d.ts', 'utf8');
    const ls = wgsl.slice(wgsl.indexOf('fn levelSet'), wgsl.indexOf('fn crossingDistance'));
    const shift = wgsl.slice(wgsl.indexOf('fn applyShift'), wgsl.indexOf('fn diagnoseDivergence'));
    expect(ls).toContain('let insideBody = body.x >= 0.0 && body.y < 0.0;');
    expect(ls).toContain('cellType[id.x] = select(0u, 3u, insideBody || insideFixed);');
    expect(wgsl).toContain('if (!insideCells(nb) || cellType[cellIndex(nb)] == 3u) { continue; }');
    expect(shift).toContain('let distance = bodyDistance(i, shifted);');
    expect(shift).toContain('if (count > P.sim.z)');
    const g2p = sim.indexOf("run('g2p', 'g2p'");
    expect(sim.indexOf("if (runShift && !this.roundWall) run('applyShift'")).toBeGreaterThan(g2p);
    // The round tanks shift before the particles move, where the shift was read.
    const bowl = sim.indexOf("if (runShift && this.roundWall) run('applyShift'");
    expect(bowl).toBeGreaterThan(-1);
    expect(bowl).toBeLessThan(g2p);
  });
});
