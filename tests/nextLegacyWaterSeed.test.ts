import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Sim } from '../src/sim';
import { censusLegacyWaterSeed } from '../src/next/scene-v2';

const example = (name: string) => readFileSync(new URL(`../docs/contracts/examples/c6/${name}`, import.meta.url), 'utf8');
const accepted = <T>(result: { ok: true; value: T } | { ok: false; detail: string }): T => {
  if (!result.ok) throw Error(result.detail);
  return result.value;
};

describe('RF-14 historical water seed census', () => {
  it('matches the actual 2D CPU spawn count after the tank clips its lattice', () => {
    const source = JSON.parse(example('valid-2d-ball.json'));
    source.simulation = { particleCount: 12000, waterFill: 0.5 };
    const census = accepted(censusLegacyWaterSeed(JSON.stringify(source), {
      particleCount: 3200, waterFill: 1, particleCapacity: 12000,
      viewportWorldUnits: { width: 400, height: 300 },
    }));
    const sim = new Sim(400, 300);
    sim.tankCfg = { w: source.tank.width, h: source.tank.height, cx: source.tank.centerX };
    sim.applyTank();
    sim.maxN = source.simulation.particleCount;
    sim.spawn(source.simulation.waterFill);
    expect(census.targetParticleCount).toBe(6000);
    expect(census.latticeCapacity).toBe(465);
    expect(census.spawnedParticleCount).toBe(sim.N);
    expect(census.limitedByLattice).toBe(true);
  });

  it('distinguishes fill fraction, device cap and 3D lattice capacity', () => {
    const source = JSON.parse(example('valid-3d-duck.json'));
    source.simulation = { particleCount: 6000, waterFill: 0.5 };
    const census = accepted(censusLegacyWaterSeed(JSON.stringify(source), {
      particleCount: 3200, waterFill: 1, particleCapacity: 4000,
    }));
    expect(census).toEqual({ requestedParticleCount: 6000,
      appliedMaxParticleCount: 4000, requestedFillFraction: 0.5,
      appliedFillFraction: 0.5, targetParticleCount: 2000,
      latticeCapacity: 26 * 26 * 17, spawnedParticleCount: 2000,
      limitedByLattice: false });
    source.tank = { kind: '3d', min: [0, 0, 0], max: [50, 50, 50] };
    const small = accepted(censusLegacyWaterSeed(JSON.stringify(source), {
      particleCount: 3200, waterFill: 1, particleCapacity: 4000,
    }));
    expect(small.latticeCapacity).toBe(1);
    expect(small.spawnedParticleCount).toBe(1);
    expect(small.limitedByLattice).toBe(true);
  });

  it('uses explicit runtime settings when absent and applies historical fill clamping', () => {
    const census = accepted(censusLegacyWaterSeed(example('valid-2d-ball.json'), {
      particleCount: 100, waterFill: 0, particleCapacity: 12000,
      viewportWorldUnits: { width: 1280, height: 800 },
    }));
    expect(census.requestedFillFraction).toBe(0);
    expect(census.appliedFillFraction).toBe(0.02);
    expect(census.targetParticleCount).toBe(2);
    expect(census.spawnedParticleCount).toBe(2);
  });

  it('refuses unrecorded runtime settings, viewport and invalid source geometry', () => {
    const source = example('valid-2d-ball.json');
    expect(censusLegacyWaterSeed(source, {
      particleCount: 3200, waterFill: 1, particleCapacity: 12000,
    }).ok).toBe(false);
    expect(censusLegacyWaterSeed(source, {
      particleCount: 3200, waterFill: 1, particleCapacity: 10000,
      viewportWorldUnits: { width: 1280, height: 800 },
    }).ok).toBe(false);
    const bad = JSON.parse(example('valid-3d-duck.json'));
    bad.tank.max[0] = bad.tank.min[0];
    expect(censusLegacyWaterSeed(JSON.stringify(bad), {
      particleCount: 6000, waterFill: 1, particleCapacity: 12000,
    }).ok).toBe(false);
    const huge = JSON.parse(source);
    huge.tank.width = Number.MAX_VALUE;
    expect(censusLegacyWaterSeed(JSON.stringify(huge), {
      particleCount: 3200, waterFill: 1, particleCapacity: 12000,
      viewportWorldUnits: { width: 1280, height: 800 },
    }).ok).toBe(false);
  });
});
