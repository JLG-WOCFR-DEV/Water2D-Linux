import { expect, it } from 'vitest';
import { harmonicHeight, phaseAveragedHeight } from '../src/next/dev/forcesCheck';

it('recovers crest-to-trough wave height with independent phase, level and drift on a fractional-period window', () => {
  const samples = Array.from({ length: 91 }, (_, i) => {
    const seconds = 2.1 + i / 60;
    return {
      seconds,
      heightMetres: 0.12 + seconds * 0.0002 + 0.004 * Math.sin(2 * Math.PI * 0.8 * seconds + 0.9),
    };
  });
  const result = harmonicHeight(samples, 0.8);
  expect(result.heightMetres).toBeCloseTo(0.008, 12);
  expect(result.rmsResidualMetres).toBeLessThan(1e-12);
  expect(result.driftMPerSecond).toBeCloseTo(0.0002, 12);
});
it('measures the regular crest-to-trough height after independent cycle noise averages out', () => {
  const frequency = 1.25,
    samples = Array.from({ length: 384 }, (_, i) => ({
      seconds: i / 60,
      heightMetres:
        0.1 +
        0.004 * Math.cos((2 * Math.PI * frequency * i) / 60) +
        (Math.floor(i / 48) % 2 ? -0.001 : 0.001),
    }));
  const measured = phaseAveragedHeight(samples, frequency);
  expect(measured.heightMetres / 0.008 - 1).toBeLessThan(0.02);
  expect(measured.heightMetres / 0.008 - 1).toBeGreaterThan(-0.02);
  expect(measured.minimumSamplesPerBin).toBeGreaterThanOrEqual(8);
});
