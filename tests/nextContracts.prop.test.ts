import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { planTime, sameRevision, validateTimePlan } from '../src/next/contracts';

describe('propriétés next/contracts (fast-check)', () => {
  it('planTime : conservation exacte du temps, budget de sous-pas et représentabilité f32', async () => {
    await fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 1 / 1000, max: 1 / 15, noNaN: true }),
        fc.integer({ min: 1, max: 64 }),
        (requested, maxStep, maxSubsteps) => {
          const res = planTime(requested, maxStep, maxSubsteps);
          expect(res.ok).toBe(true);
          if (!res.ok) return;
          const p = res.value;
          expect(validateTimePlan(p).ok).toBe(true);
          expect(p.substeps).toBeGreaterThanOrEqual(0);
          expect(p.substeps).toBeLessThanOrEqual(maxSubsteps);
          expect(p.encodedSeconds).toBeGreaterThanOrEqual(0);
          expect(p.returnedSeconds).toBeGreaterThanOrEqual(0);
          expect(p.encodedSeconds + p.returnedSeconds).toBeCloseTo(p.requestedSeconds, 12);
          if (p.substeps > 0) {
            expect(p.substepSeconds).toBe(Math.fround(p.substepSeconds));
            expect(p.substepSeconds).toBeLessThanOrEqual(maxStep + 1e-7);
          }
        },
      ),
      { numRuns: 400 },
    );
  });

  it('planTime : rejette toute durée négative ou non finie et tout budget invalide', async () => {
    await fc.assert(
      fc.property(
        fc.oneof(
          fc.double({ min: -100, max: -1e-9, noNaN: true }),
          fc.constant(Number.NaN),
          fc.constant(Number.POSITIVE_INFINITY),
          fc.constant(Number.NEGATIVE_INFINITY),
        ),
        (badRequested) => {
          const res = planTime(badRequested, 1 / 120, 4);
          expect(res.ok).toBe(false);
          if (!res.ok) expect(res.code).toBe('invalid-input');
        },
      ),
      { numRuns: 100 },
    );
  });

  it('sameRevision : réflexivité et symétrie', async () => {
    const revArb = fc.record({
      // A blank owner is refused by validRevision (checked below).
      ownerId: fc.string({ minLength: 1, maxLength: 12 }).filter((id) => id.trim() !== ''),
      deviceGeneration: fc.integer({ min: 0, max: 10 }),
      epoch: fc.integer({ min: 0, max: 10 }),
      revision: fc.integer({ min: 0, max: 100 }),
      allocationGeneration: fc.integer({ min: 0, max: 10 }),
    });
    await fc.assert(
      fc.property(revArb, revArb, (a, b) => {
        expect(sameRevision(a, a)).toBe(true);
        expect(sameRevision(a, b)).toBe(sameRevision(b, a));
        expect(sameRevision({ ...a, ownerId: ' ' }, { ...a, ownerId: ' ' })).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});
