import { describe, expect, it } from 'vitest';
import { TUNE } from '../src/sim';
import { runRf20DyeColumnProbe } from '../scripts/rf20-dye-column-core';

describe('RF-20 legacy CPU dye-column observation', () => {
  it('keeps the closed tracer ledger and concentration bounds through advection and diffusion', async () => {
    const random = Math.random;
    const tune = { grav: TUNE.grav, vortEps: TUNE.vortEps, cohK: TUNE.cohK };
    const result = await runRf20DyeColumnProbe({ seed: 42, initialParticles: 128, steps: 120 });
    expect(result.measurementStatus).toBe('preliminary');
    expect(result.physicsVerdict).toBe('not-assessed');
    expect(result.checkpoints).toHaveLength(3);
    expect(result.checkpoints[0].dyeQ).toBe(result.fixture.initiallyDyedCarriers);
    expect(result.checkpoints.every(item => item.carrierCount === 128)).toBe(true);
    expect(result.checkpoints.every(item => Math.abs(item.ledgerResidualQ) < 1e-3)).toBe(true);
    expect(Math.random).toBe(random);
    expect({ grav: TUNE.grav, vortEps: TUNE.vortEps, cohK: TUNE.cohK }).toEqual(tune);
  });

  it('replays the same seeded short column and bounds the fixture', async () => {
    const fixture = { seed: 74, initialParticles: 64, steps: 60 };
    expect(await runRf20DyeColumnProbe(fixture)).toEqual(await runRf20DyeColumnProbe(fixture));
    const transportOnly = await runRf20DyeColumnProbe({ ...fixture, diffusionPerSecond: 0 });
    const withDiffusion = await runRf20DyeColumnProbe(fixture);
    expect(transportOnly.checkpoints[2].diffusionState).toBe('off');
    expect(transportOnly.checkpoints[2].dyeQ).toBe(transportOnly.fixture.initiallyDyedCarriers);
    expect(transportOnly.checkpoints.map(item => item.physicalStateSha256))
      .toEqual(withDiffusion.checkpoints.map(item => item.physicalStateSha256));
    await expect(runRf20DyeColumnProbe({ ...fixture, steps: 7201 })).rejects.toThrow(RangeError);
  });
});
