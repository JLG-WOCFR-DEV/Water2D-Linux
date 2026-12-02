import { describe, expect, it } from 'vitest';
import {
  LAB_EXPERIMENTS,
  LAB_MATERIALS,
  LAB_PARTICLE_COUNT,
  LAB_SCENE_SDF_WGSL,
  acousticLevitationForce,
  getExperimentSpec,
  getMaterialProfile,
  pipeCenterlinePoint,
  sdCapsule3,
} from '../src/waterLabSim';

describe('waterLabSim — 3D fluid experiments catalog & physics oracles', () => {
  it('defines 5 distinct experiments covering pipes, fountain, wheel, and exotic physics', () => {
    expect(LAB_EXPERIMENTS.map((e) => e.id)).toEqual([
      'pipes',
      'fountain',
      'wheel',
      'antigrav',
      'levitation',
    ]);
    expect(LAB_EXPERIMENTS.filter((e) => e.exoticPhysics).length).toBe(2);
    expect(LAB_PARTICLE_COUNT).toBeGreaterThanOrEqual(4096);
    expect(getExperimentSpec('fountain').index).toBe(1);
    expect(getExperimentSpec('unknown').id).toBe('pipes');
  });

  it('defines 4 distinct optical fluid material profiles with physical IOR/F0 bounds', () => {
    expect(LAB_MATERIALS.map((m) => m.id)).toEqual(['crystal', 'lagoon', 'mercury', 'biolum']);
    for (const m of LAB_MATERIALS) {
      expect(m.ior).toBeGreaterThan(1.0);
      expect(m.f0).toBeGreaterThan(0.0);
      expect(m.f0).toBeLessThanOrEqual(1.0);
    }
    expect(getMaterialProfile('mercury').metallic).toBeGreaterThan(0.9);
    expect(getMaterialProfile(null).id).toBe('crystal');
  });

  it('keeps the glass pipe centerline descending monotonically from inlet to exit', () => {
    const start = pipeCenterlinePoint(0);
    const mid = pipeCenterlinePoint(0.5);
    const end = pipeCenterlinePoint(1);
    expect(start[1]).toBeGreaterThan(mid[1]);
    expect(mid[1]).toBeGreaterThan(end[1]);
    expect(end[0]).toBeGreaterThan(start[0]);
  });

  it('computes exact 3D capsule signed distance for pipe geometry', () => {
    // Center of segment (0,0,0) -> (2,0,0) with radius 0.25 => -0.25
    expect(sdCapsule3(1, 0, 0, 0, 0, 0, 2, 0, 0, 0.25)).toBeCloseTo(-0.25, 6);
    // Point 0.5 above midpoint => 0.25 outside
    expect(sdCapsule3(1, 0.5, 0, 0, 0, 0, 2, 0, 0, 0.25)).toBeCloseTo(0.25, 6);
  });

  it('pulls particles smoothly toward the nearest acoustic levitation node in 0g', () => {
    const f = acousticLevitationForce(0.3, 1.55, 0.0, 0.0);
    // Node 0 is at (0, 1.55, 0) at t=0, so force must point in -X
    expect(f[0]).toBeLessThan(-0.5);
    expect(Math.abs(f[1])).toBeLessThan(1e-3);
  });

  it('exports unified WGSL SDF helpers used by both physics collision and raymarching', () => {
    expect(LAB_SCENE_SDF_WGSL).toContain('fn evalSceneSdf(');
    expect(LAB_SCENE_SDF_WGSL).toContain('fn sdPipeGlassShell(');
    expect(LAB_SCENE_SDF_WGSL).toContain('fn sdWaterWheel(');
    expect(LAB_SCENE_SDF_WGSL).toContain('fn sdBowl(');
  });
});
