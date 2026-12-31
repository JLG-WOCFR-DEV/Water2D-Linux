import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sceneById } from '../src/next/content/scenes';
import { aquariumTableScene } from '../src/next/content/scenes/aquariumTableScene';
import { debordementScene } from '../src/next/content/scenes/debordementScene';
import { torricelliScene } from '../src/next/content/scenes/torricelliScene';
import { needsFixedBoxSubsteps } from '../src/next/liquid/apic/ApicSim3d';
import { fixedGeometry, glassBoxMask } from '../src/next/liquid/apic/fixedObstacles';
import { apicLayout, TIERS } from '../src/next/liquid/apic/layout';
import { WATER_SHADER } from '../src/next/render/core/water';

describe('Water realism fixes (ceiling, streams, bubbles/mist, seams, floating belly)', () => {
  it('opens the solver ceiling to atmospheric air under downward gravity while keeping solid lids for inverted/zero-g/cavity', () => {
    const solver = readFileSync('src/next/liquid/apic/apic3d.wgsl', 'utf8');
    const fixed = readFileSync('src/next/liquid/apic/fixedObstacles.wgsl', 'utf8');
    // Leaning gravity rests the water against the lid: past 20 degrees it is solid again.
    expect(solver).toContain('length(P.gravity.xz) < -OPEN_CEILING_LEAN * P.gravity.y');
    expect(solver).toContain('return USE_OPEN_TOP || (!USE_GRAVITY_FIELDS && !FIXED_CAVITY && upright);');
    // Water thrown over the rim flies on; only a box being resized keeps the lid under an open ceiling.
    expect(solver).toContain(
      'fn freeFlight() -> bool { return !USE_OPEN_TOP && P.wallVel.w <= 0.5 && openCeiling(); }',
    );
    expect(solver).toContain('if (freeFlight()) { top.y = FLIGHT_CEILING; }');
    expect(solver).toContain(
      'if (!USE_OPEN_TOP && openCeiling() && !freeFlight() && x.y > particleHi().y - 0.001) { v.y = min(v.y, 0.0); }',
    );
    expect(fixed).toContain('if(openCeiling()) { hi.y=i32(P.dims.y)-2; }');
  });

  it('mirrors the brim of the glass panes across their side, and only theirs (S1)', () => {
    const fixed = readFileSync('src/next/liquid/apic/fixedObstacles.wgsl', 'utf8');
    expect(fixed).toContain('if(q.y>-BRIM_DEPTH.x && q[side]>-BRIM_DEPTH.y) {');
    expect(fixed).toContain('let reflected=fixedGridSample(point-2.0*depth*normal);');
    for (const scene of [debordementScene, aquariumTableScene('large')]) {
      const layout = apicLayout(scene, TIERS.default);
      if (!layout.ok) throw new Error(layout.detail);
      const boxes = fixedGeometry(scene, layout.value);
      if (!boxes.ok) throw new Error(boxes.detail);
      const mask = glassBoxMask(scene, boxes.value);
      const glass = scene.world.glassColliderIds ?? [];
      expect(glass.length).toBeGreaterThan(0);
      scene.colliders.forEach((collider, i) =>
        expect((mask >> i) & 1).toBe(Number(glass.includes(collider.id))),
      );
    }
    const torricelli = apicLayout(torricelliScene, TIERS.default);
    if (!torricelli.ok) throw new Error(torricelli.detail);
    const boxes = fixedGeometry(torricelliScene, torricelli.value);
    if (!boxes.ok) throw new Error(boxes.detail);
    expect(glassBoxMask(torricelliScene, boxes.value)).toBe(0);
  });

  it('bounds the affine term under the brim of a glass pane by the speed of its particle (S2)', () => {
    const fixed = readFileSync('src/next/liquid/apic/fixedObstacles.wgsl', 'utf8');
    const solver = readFileSync('src/next/liquid/apic/apic3d.wgsl', 'utf8');
    expect(fixed).toContain('if((GLASS_BOXES&(1u<<i))==0u) { continue; }');
    expect(fixed).toContain('if(q.y<0.0 && q.y>-BRIM_REACH && max(q.x,q.z)<BRIM_REACH) { return true; }');
    expect(solver).toContain('if ((LIVELY_SPEED > 0.0 || VESSEL_BRIM) && besideBrim(p.pos.xyz)) {');
    expect(solver).toContain('let limit = BRIM_AFFINE * length(v) /');
    expect(solver).toContain('for (var a = 0; a < 3; a++) { rows[a] *= min(limit, 1.0); }');
  });

  it('damps the waves of a few cells in nearly still water between glass panes only (S3)', () => {
    const solver = readFileSync('src/next/liquid/apic/apic3d.wgsl', 'utf8');
    const sim = readFileSync('src/next/liquid/apic/ApicSim3d.ts', 'utf8');
    expect(solver).toContain('override SLOW_VISCOSITY: f32 = 0.0;');
    // Above 45 mm/s nothing is taken: up to LIVELY_SPEED, a dropped pebble threw out 15 % less water.
    expect(solver).toContain('const STILL_BAND = vec2f(0.05, 0.15);');
    expect(solver).toContain('min(8.0 * SLOW_VISCOSITY * P.sim.x, 1.0);');
    expect(sim).toContain(
      'SLOW_VISCOSITY: this.glassBoxes ? SLOW_VISCOSITY_M2_PER_SECOND / this.layout.dxMetres ** 2 : 0,',
    );
  });

  it('fades the fine ripples towards their neighbours, never towards zero, where the level is steep (S3)', () => {
    // Pulled to zero along a glass wall, their height kept a step there that fed them until they covered still water.
    expect(WATER_SHADER).toContain(
      'let height = mix(around, clamp(h, -RIPPLE_MAX_MM, RIPPLE_MAX_MM), calm);',
    );
    expect(WATER_SHADER).toContain('vec4f(height, calm * here.g, 1.0, level), free));');
  });

  it('spreads pumped and poured particles along the quantum travel segment to prevent discrete stream pulses', () => {
    const pump = readFileSync('src/next/liquid/apic/pump.wgsl', 'utf8');
    const materials = readFileSync('src/next/liquid/apic/materials.wgsl', 'utf8');
    const system = readFileSync('src/next/liquid/apic/MaterialSystem.ts', 'utf8');
    expect(pump).toContain('let axial = item.velocity.xyz * (item.velocity.w * pumpHash(seed + 2u));');
    expect(materials).toContain('let axial = E.velocity.xyz * (E.velocity.w * hash(i * 2u + 2u));');
    expect(system).toContain('let spreadSeconds = this.quantumSeconds;');
    // Le verre d'eau: seen from near, the water of a step also falls as it leaves the tap, or the stream comes in beads.
    expect(materials).toContain('velocity.y += fall * age; offset.y += 0.5 * fall * age * age;');
  });

  it('keeps mist inside the tank, keeps foam off underwater glass/obstacles, and thresholds fine bubble clouds', () => {
    expect(WATER_SHADER).toContain('fn freeSurfaceAir(p: vec3f, n: vec3f) -> bool');
    expect(WATER_SHADER).toContain('if (glued <= 0.002 || !freeSurfaceAir(in.world, in.normal))');
    expect(WATER_SHADER).toContain('const CLOUD_ONSET = 0.09;');
    expect(WATER_SHADER).toContain('const CLOUD_MAX_ALPHA = 0.55;');
    expect(WATER_SHADER).toContain('if (kind == 2.0 && (rho < 0.45 || insideObstacle(p, 0.0) >= 0))');
  });

  it('resolves coplanar fixed-box seams to the exposed ray-facing normal, merges glass corners, and fills submerged floating-body bellies', () => {
    const bodies = readFileSync('src/next/render/core/water/04-bodies.wgsl', 'utf8');
    const density = readFileSync('src/next/render/core/water/01-density.wgsl', 'utf8');
    expect(bodies).toContain('fn obstacleSignedDist(i: u32, p: vec3f) -> f32');
    expect(bodies).toContain('insideObstacle(p + cand * 0.0006, -0.0001) < 0');
    expect(bodies).toContain('if (span.y > max(span.x, 0.0) && span.x <= out.t + 5e-4 && span.y > out.t)');
    expect(density).toContain('fn bodyIndexAt(p: vec3f) -> i32');
    expect(density).toContain('if (wetSides > 0u && wetSides * 2u >= validSides)');
  });

  it('R19: joins only the particles of a stream into the jet surface, shares a starving pump between its nozzles', () => {
    const jets = readFileSync('src/next/render/core/water/11-jets.wgsl', 'utf8');
    const pump = readFileSync('src/next/liquid/apic/pump.wgsl', 'utf8');
    expect(jets).toContain('let share = streamShare(drop.centre);');
    expect(jets).toContain('dropParticlesOut[atomicAdd(&jetDraw[13], 1u)]');
    expect(jets).toContain('let leaving = refract(entering, -back, WATER_IOR);');
    expect(pump).toContain('return vec2u(before * available / asked, after * available / asked);');
  });

  it('R19: draws a lone drop as a ball lens, as its mean when small, its streak by the share of the exposure', () => {
    const jets = readFileSync('src/next/render/core/water/11-jets.wgsl', 'utf8');
    const splashes = readFileSync('src/next/render/core/water/08-splashes.wgsl', 'utf8');
    expect(jets).toContain('let leaving = refract(inside, -exitNormal, WATER_IOR);');
    expect(jets).toContain('mean = mean / 7.0 + vec3f(3.0 / 122.0 * 3.0 * sunVis);');
    expect(jets).toContain('/ (1.0 + in.normal.z);');
    expect(splashes).toContain('let drawn = max(radius, DROP_MIN_PIXELS / pixelsPerMetre);');
  });

  it('pours Torricelli spouts from the upper rim at realistic speed', () => {
    for (const spout of torricelliScene.emitters) {
      expect(spout.bounds.min[1]).toBeGreaterThanOrEqual(0.23);
      expect(spout.velocityMPerSecond[1]).toBeLessThanOrEqual(-1.5);
    }
  });

  it('reads the glass as solid and separates particles pressed into one point, the round bowl keeping its own level set', () => {
    const solver = readFileSync('src/next/liquid/apic/apic3d.wgsl', 'utf8');
    const sim = readFileSync('src/next/liquid/apic/ApicSim3d.ts', 'utf8');
    const between = (from: string, to: string) =>
      solver.slice(solver.indexOf(from), solver.indexOf(to, solver.indexOf(from)));
    // Marked while the level set is built, before redistancing, so no false free surface runs down the panes.
    expect(between('fn levelSet', 'fn crossingDistance')).toContain(
      'let insideFixed = USE_FIXED_OBSTACLES && !FIXED_CAVITY && textureLoad(fixedCuts, cellOf(id.x), 0).w <= 1e-6;',
    );
    expect(sim).toContain("|| entry === 'levelSet'");
    // Deep water beside the glass is corrected both ways.
    expect(between('fn cellDensity', '@compute')).toContain(
      'if (cellPhi(c) < -2.0) { return CellDensity(liveMargin(densityBesideFixed(c), 0.05), true, true); }',
    );
    // Missing ghost nodes at an edge must not read a plain fall as a gradient.
    expect(between('fn g2pParticle', 'fn accumulateBodyForces')).toContain(
      'if (USE_FIXED_OBSTACLES && !FIXED_CAVITY && gaps && total > 1e-6) { row -= sum / total * lever; }',
    );
    const shift = between('fn applyShift', 'fn diagnoseDivergence');
    // In the round bowl too: its water gathered in one point after a hard slosh (24 December).
    expect(shift).toContain('if (USE_FIXED_OBSTACLES) {');
    expect(shift.indexOf('crowdDirection(id.x)')).toBeLessThan(shift.indexOf('fixedContact('));
  });

  it('corrects excess density on all fixed-box scenes via exact open cell volume and reserves short substeps for enclosed/pinching geometries', () => {
    const solver = readFileSync('src/next/liquid/apic/apic3d.wgsl', 'utf8');
    const sim = readFileSync('src/next/liquid/apic/ApicSim3d.ts', 'utf8');
    expect(solver).toContain(
      'let openVol = textureLoad(fixedCuts, c, 0).w * boxInside.x * boxInside.y * boxInside.z;',
    );
    expect(solver).toContain('let restFixed = max(P.sim.z * openVol, 2.0);');
    expect(sim).toContain('CORRECT_DENSITY_AT_FIXED: Number(this.fixedUniform !== null),');
    expect(sim).toContain("entry === 'faces' || entry === 'densityMean' || entry === 'densityRhs'");

    const needs = (id: string) => {
      const scene = sceneById(id)!;
      const layout = apicLayout(scene, TIERS.high);
      if (!layout.ok) throw new Error(layout.detail);
      const boxes = fixedGeometry(scene, layout.value, false);
      if (!boxes.ok) throw new Error(boxes.detail);
      return needsFixedBoxSubsteps(scene, boxes.value);
    };
    // Open terrain keeps the tier's substeps (3x faster at High/Ultra).
    expect(needs('ile')).toBe(false);
    expect(needs('plage')).toBe(false);
    // Cavities, jets/overflows and split-level vessels keep the short CFL substep.
    expect(needs('bocal-rond')).toBe(true);
    expect(needs('debordement')).toBe(true);
    expect(needs('vases-communicants')).toBe(true);
    expect(needs('fontaine-vasques')).toBe(true);
    expect(needs('jets-torricelli')).toBe(true);
  });
});
