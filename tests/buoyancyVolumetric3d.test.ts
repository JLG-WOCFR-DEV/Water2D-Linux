import { describe, expect, it } from 'vitest';
import {
  computeVolumetricBuoyancyWrench,
  createBodyBuoyancyProfile,
  rotateByQuat,
  sphericalCapSubmergedFraction,
  sphericalCapCentroidOffsetY,
  stepVolumetricBuoyancy,
  type FluidFieldSample3D,
  type RigidBodyState3D,
} from '../src/buoyancyVolumetric3d';

const calmWater = (waterY: number): FluidFieldSample3D => ({
  heightAt: () => waterY,
});

describe('Multi-body volumetric Archimedes buoyancy & righting torque', () => {
  it('computes exact spherical cap submerged volume fraction', () => {
    expect(sphericalCapSubmergedFraction(150, 20, 100)).toBe(0);
    expect(sphericalCapSubmergedFraction(100, 20, 100)).toBeCloseTo(0.5, 6);
    expect(sphericalCapSubmergedFraction(50, 20, 100)).toBe(1);
    // Quarter-diameter immersion: h = r/2 => u = 0.5 => V/Vtot = 0.25 * 2.5 / 4 = 5/32 = 0.15625
    expect(sphericalCapSubmergedFraction(110, 20, 100)).toBeCloseTo(5 / 32, 6);
  });

  it('places the centroid of a half-submerged sphere at −3r/8', () => {
    expect(sphericalCapCentroidOffsetY(100, 20, 100)).toBe(-7.5);
    expect(sphericalCapCentroidOffsetY(100, 20, 120)).toBe(0);
  });

  it('settles a floating ball at exact Archimedes equilibrium (submergedFraction ≈ densityRatio)', () => {
    const profile = createBodyBuoyancyProfile('ball', 24, 0.45);
    const state: RigidBodyState3D = {
      position: [0, 112, 0],
      velocity: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
      angularVelocity: [0, 0, 0],
    };
    const fluid = calmWater(100);
    let last = computeVolumetricBuoyancyWrench(profile, state, fluid, 980);
    for (let step = 0; step < 900; step++) {
      last = stepVolumetricBuoyancy(profile, state, fluid, 980, 1 / 60);
    }
    expect(last.submergedFraction).toBeCloseTo(0.45, 2);
    expect(Math.abs(state.velocity[1])).toBeLessThan(1.0);
  });

  it('immerses and rebounds once visibly on an oblique throw, with a slightly higher rise for the board', () => {
    const fluid = calmWater(100);
    const rises = [];
    for (const kind of ['ball', 'surfboard'] as const) {
      const ball = kind === 'ball';
      const profile = createBodyBuoyancyProfile(kind, ball ? 22 : 24, ball ? 0.10 : 0.34);
      const pitch = ball ? 0 : -0.19;
      const state: RigidBodyState3D = {
        position: [0, ball ? 165 : 147, 0], velocity: [0, -28, ball ? 102 : 155],
        quaternion: [Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2)], angularVelocity: [0, 0, 0],
      };
      const extrema: number[] = [];
      for (let frame = 0; frame < 360; frame++) {
        const before = state.velocity[1];
        stepVolumetricBuoyancy(profile, state, fluid, 1500, 1 / 120);
        if (extrema.length < 2 && before * state.velocity[1] < 0) extrema.push(state.position[1]);
        if (frame >= 240) expect(Math.abs(state.velocity[1])).toBeLessThan(2);
      }
      expect(extrema).toHaveLength(2);
      if (ball) {
        const immersedDiameter = (100 - (extrema[0] - 22)) / 44;
        expect(immersedDiameter).toBeGreaterThan(0.35);
        expect(immersedDiameter).toBeLessThan(0.6);
      } else {
        expect(rotateByQuat(state.quaternion, [0, 1, 0])[1]).toBeGreaterThan(0.999);
      }
      expect(state.position[2]).toBeGreaterThan(45);
      rises.push(extrema[1] - extrema[0]);
    }
    const [ballRise, boardRise] = rises;
    expect(ballRise).toBeGreaterThan(8);
    expect(boardRise).toBeGreaterThan(ballRise);
    expect(boardRise).toBeLessThan(ballRise * 1.5);
  });

  it('sinks a dense body (densityRatio > 1) monotonically under gravity', () => {
    const heavy = createBodyBuoyancyProfile('ball', 20, 1.45);
    const state: RigidBodyState3D = {
      position: [0, 100, 0],
      velocity: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
      angularVelocity: [0, 0, 0],
    };
    const fluid = calmWater(120);
    for (let step = 0; step < 60; step++) {
      stepVolumetricBuoyancy(heavy, state, fluid, 980, 1 / 60);
    }
    expect(state.position[1]).toBeLessThan(60);
    expect(state.velocity[1]).toBeLessThan(-50);
  });

  it('pitches a surfboard to align with a sloped wave surface', () => {
    const board = createBodyBuoyancyProfile('surfboard', 24, 0.32);
    const state: RigidBodyState3D = {
      position: [0, 100, 0],
      velocity: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
      angularVelocity: [0, 0, 0],
    };
    // Wave rises along +Z => nose (+Z) is pushed upward, creating negative pitch around +X
    const slopedWave: FluidFieldSample3D = {
      heightAt: (_x, z) => 100 + 0.18 * z,
    };
    const wrench = computeVolumetricBuoyancyWrench(board, state, slopedWave, 980);
    // Lever (0, 0, +z) × Force (0, +Fy, 0) = (-z*Fy, 0, 0) => negative X torque lifts nose (+Z)
    expect(wrench.torque[0]).toBeLessThan(0);

    for (let step = 0; step < 240; step++) {
      stepVolumetricBuoyancy(board, state, slopedWave, 980, 1 / 60);
    }
    const worldForward = rotateByQuat(state.quaternion, [0, 0, 1]);
    expect(worldForward[1]).toBeGreaterThan(0.10);
  });

  it('rights a tilted rubber duck back toward upright via low-keel center of buoyancy', () => {
    const duck = createBodyBuoyancyProfile('duck', 26, 0.55);
    const tiltRad = 0.55; // ~31 degrees roll around Z
    const state: RigidBodyState3D = {
      position: [0, 96, 0],
      velocity: [0, 0, 0],
      quaternion: [0, 0, Math.sin(tiltRad / 2), Math.cos(tiltRad / 2)],
      angularVelocity: [0, 0, 0],
    };
    const initialUpY = rotateByQuat(state.quaternion, [0, 1, 0])[1];
    const fluid = calmWater(100);
    for (let step = 0; step < 300; step++) {
      stepVolumetricBuoyancy(duck, state, fluid, 980, 1 / 60);
    }
    const finalUpY = rotateByQuat(state.quaternion, [0, 1, 0])[1];
    expect(finalUpY).toBeGreaterThan(initialUpY + 0.08);
  });
});
