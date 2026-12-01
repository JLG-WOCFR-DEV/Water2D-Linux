import { expect, it } from 'vitest';
import { scoreRun } from '../scripts/challenge-report.mjs';
import type { ChallengeDef } from '../src/next/content/schema';

const goal: ChallengeDef = {
  id: 'water',
  scene: 'calme',
  title: { fr: 'Eau', en: 'Water' },
  brief: { fr: 'Eau', en: 'Water' },
  objective: {
    kind: 'volume-in-region',
    parameters: { materialId: 'eau', regionMetres: { min: [0, 0, 0], max: [1, 1, 1] } },
  },
  comparison: 'at-least',
  stars: [1, 2, 3],
};
function measurement(mode: string, peak: number | null) {
  const run = {
    id: goal.id,
    scene: goal.scene,
    objective: goal.objective,
    mode,
    protocol: { ticks: 2400, action: 'fixture' },
    sampleIntervalSeconds: 0.05,
    thresholds: [0.1, 0.2, 0.3],
    samples: Array.from({ length: 401 }, (_, i) => ({ tick: i * 6, value: i === 390 ? peak : 0 })),
  };
  return {
    query: `counts=65536&challengeMode=${mode}`,
    errors: [],
    result: { status: 'fail', challenges: { results: [run] } },
  };
}
it('detects an unattended late success and re-scores every sample using the final thresholds', () => {
  const scored = scoreRun(goal, measurement('natural', 2.5), { counts: 65536, mode: 'natural' });
  expect(scored).toMatchObject({
    best: { tick: 2340, value: 2.5 },
    stars: 2,
    passed: false,
    thresholdsRescored: true,
    reachedAtTick: [2340, 2340, null],
  });
  expect(scoreRun(goal, measurement('minimal', 1.5), { counts: 65536, mode: 'minimal' }).passed).toBe(true);
  expect(scoreRun(goal, measurement('minimal', 2.5), { counts: 65536, mode: 'minimal' }).passed).toBe(false);
});
it('rejects missing end samples, a different region, a wrong tier and GPU errors', () => {
  const incomplete = measurement('natural', 0);
  incomplete.result.challenges.results[0].samples.pop();
  expect(() => scoreRun(goal, incomplete, { counts: 65536, mode: 'natural' })).toThrow('incomplete timeline');
  const changed = {
    ...goal,
    objective: { ...goal.objective, parameters: { ...goal.objective.parameters, materialId: 'miel' } },
  } as ChallengeDef;
  expect(() => scoreRun(changed, measurement('natural', 0), { counts: 65536, mode: 'natural' })).toThrow(
    'incompatible measurement',
  );
  expect(() => scoreRun(goal, measurement('natural', 0), { counts: 32768, mode: 'natural' })).toThrow(
    'incompatible measurement',
  );
  expect(() =>
    scoreRun(
      goal,
      { ...measurement('natural', 0), errors: ['GPU validation'] },
      { counts: 65536, mode: 'natural' },
    ),
  ).toThrow('incompatible measurement');
});
it('uses the minimum for at-most goals and never treats an empty height reading as zero', () => {
  const raw = measurement('full', 0.5);
  for (const sample of raw.result.challenges.results[0].samples) if (sample.tick !== 2340) sample.value = 5;
  expect(
    scoreRun({ ...goal, comparison: 'at-most', stars: [3, 2, 1] }, raw, { counts: 65536, mode: 'full' }),
  ).toMatchObject({ best: { tick: 2340, value: 0.5 }, stars: 3, passed: true });
  for (const sample of raw.result.challenges.results[0].samples) sample.value = null;
  expect(scoreRun(goal, raw, { counts: 65536, mode: 'full' })).toMatchObject({
    best: { value: null },
    stars: 0,
    passed: false,
  });
});
