import { describe, expect, it } from 'vitest';
import { checkWaveMaker, LIQUID_LIMITS } from '../src/next/liquid/api';
import { waveMachinePiston, waveMachineShake, WAVE_HEIGHTS, WAVE_RHYTHMS } from '../src/next/ui/forces';
import { pistonHeightToStroke, waveNumber } from '../src/next/liquid/apic/waveMaker';

describe('P10 wave machine on the piston', () => {
  const length = 0.44,
    depth = 0.18;
  it('keeps the rhythm of the shake and asks the piston for the step height through the linear theory', () => {
    for (const rhythm of WAVE_RHYTHMS)
      for (const height of WAVE_HEIGHTS) {
        const piston = waveMachinePiston({ rhythm: rhythm.id, height: height.id }, length, depth);
        expect(checkWaveMaker(piston).ok).toBe(true);
        expect(piston.frequencyHz).toBeCloseTo(
          Math.min(3, waveMachineShake({ rhythm: rhythm.id, height: height.id }, length, depth).frequencyHz),
          6,
        );
        const ratio = pistonHeightToStroke(waveNumber(piston.frequencyHz, depth) * depth);
        if (piston.amplitudeMetres < LIQUID_LIMITS.waveMaker.amplitudeMetres.max)
          expect(2 * piston.amplitudeMetres * ratio).toBeCloseTo(2 * height.amplitudeMetres, 9);
      }
  });
  it('grows with the height step and never exceeds the piston limits', () => {
    const slow = WAVE_HEIGHTS.map(
      (height) => waveMachinePiston({ rhythm: 'slow', height: height.id }, length, depth).amplitudeMetres,
    );
    expect(slow[0]).toBeLessThan(slow[1]);
    expect(slow[1]).toBeLessThan(slow[2]);
    expect(slow[2]).toBeLessThanOrEqual(LIQUID_LIMITS.waveMaker.amplitudeMetres.max);
    expect(
      waveMachinePiston({ rhythm: 'fast', height: 'strong' }, length, depth).frequencyHz,
    ).toBeLessThanOrEqual(LIQUID_LIMITS.waveMaker.frequencyHz.max);
  });
});
