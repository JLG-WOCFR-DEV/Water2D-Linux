import { describe, expect, it } from 'vitest';
import { checkWaveMakerPulse, type WaveMakerStatus } from '../src/next/liquid/api';
import { PULSE_STROKES, pulseCanReturn, pulseCanStart, pulseSpec } from '../src/next/ui/forces';

const pulse = (phase: 'advancing' | 'held' | 'returning' | 'parked'): WaveMakerStatus => ({
  mode: 'pulse',
  phase,
  strokeMetres: 0.036,
  durationSeconds: 0.5,
  positionMetres: 0,
  phaseRadians: 0,
  velocityMPerSecond: 0,
  thicknessMetres: 0.004,
});

describe('P11c one-stroke controls', () => {
  it('offers the two qualified strokes in half a second, both admitted by the engine', () => {
    expect(PULSE_STROKES.map((item) => item.strokeMetres)).toEqual([0.036, 0.06]);
    for (const item of PULSE_STROKES) {
      expect(pulseSpec(item.id)).toEqual({ strokeMetres: item.strokeMetres, durationSeconds: 0.5 });
      expect(checkWaveMakerPulse(pulseSpec(item.id)).ok).toBe(true);
    }
  });
  it('starts only with the piston at the wall and brings it back only once out', () => {
    expect(pulseCanStart(null)).toBe(true);
    expect(pulseCanStart(pulse('parked'))).toBe(true);
    for (const phase of ['advancing', 'held', 'returning'] as const)
      expect(pulseCanStart(pulse(phase))).toBe(false);
    expect(
      pulseCanStart({
        amplitudeMetres: 0.002,
        frequencyHz: 1,
        positionMetres: 0,
        phaseRadians: 0,
        velocityMPerSecond: 0,
        thicknessMetres: 0.004,
      }),
    ).toBe(false);
    expect([
      pulseCanReturn(pulse('advancing')),
      pulseCanReturn(pulse('held')),
      pulseCanReturn(pulse('returning')),
      pulseCanReturn(pulse('parked')),
      pulseCanReturn(null),
    ]).toEqual([true, true, false, false, false]);
  });
});
