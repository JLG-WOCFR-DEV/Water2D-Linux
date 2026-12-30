import { describe, expect, it } from 'vitest';
import {
  compileOrder,
  openingPipelines,
  readsUnitFractions,
  variantSuffix,
  type SolverShape,
  type VariantState,
} from '../src/next/liquid/apic/pipelineVariants';

const shape: SolverShape = {
  tiled: true,
  sortedG2p: true,
  fixedBoxes: false,
  spillTrace: false,
  pressureSolver: 'mgpcg',
  fusedCg: true,
  unitFineWeights: true,
  surfaceForces: true,
};
const still: VariantState = {
  gravityFields: false,
  motion: false,
  bodies: false,
  shaped: false,
  matter: false,
  salinity: false,
  population: false,
  openTop: false,
  physics: false,
  piston: false,
};

describe('solver kernels compiled before the first image', () => {
  it('names a variant by what the quantum needs, in the order of the compiled names', () => {
    expect(variantSuffix('g2p', still)).toBe('');
    expect(
      variantSuffix('g2p', { ...still, matter: true, population: true, openTop: true, piston: true }),
    ).toBe('.matter.population.open.wave');
    expect(
      variantSuffix('integrateBodies', {
        ...still,
        gravityFields: true,
        motion: true,
        shaped: true,
        openTop: true,
      }),
    ).toBe('.fields.motion.shapes.open');
    expect(variantSuffix('faces', { ...still, salinity: true })).toBe('.salinity');
    expect(variantSuffix('faces', { ...still, salinity: true, physics: true })).toBe('');
    expect(variantSuffix('project', { ...still, physics: true, openTop: true })).toBe('.open.materials');
  });

  it('opens still water without bodies, walls, piston or brush, ready for a push', () => {
    const names = openingPipelines(shape, still);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('g2pSorted');
    expect(names).toContain('applyImpulses');
    expect(names).toContain('mg.smoothLevel.unit');
    for (const absent of ['g2p', 'p2g', 'integrateBodies', 'fixedGhostP2g', 'applyBrush', 'mg.smoothLevel'])
      expect(names).not.toContain(absent);
  });

  it('has the piston ready too when the opening strikes with it', () => {
    const names = openingPipelines(shape, still, true);
    expect(new Set(names).size).toBe(names.length);
    for (const name of [...openingPipelines(shape, still), ...openingPipelines(shape, { ...still, piston: true })])
      expect(names).toContain(name);
    expect(names).toContain('g2pSorted.wave');
  });

  it('reads the fractions of the finest level as soon as something cuts the water', () => {
    expect(readsUnitFractions(shape, still)).toBe(true);
    for (const change of [{ bodies: true }, { piston: true }, { physics: true }])
      expect(readsUnitFractions(shape, { ...still, ...change })).toBe(false);
    expect(readsUnitFractions({ ...shape, fixedBoxes: true }, still)).toBe(false);
  });

  it('compiles every other kernel once, the ones of the next action first', () => {
    const next = openingPipelines(shape, { ...still, bodies: true, shaped: true }),
      all = ['never.used', 'applyBrush', ...openingPipelines(shape, still), ...next],
      order = compileOrder(all, shape, still);
    expect([...order].sort()).toEqual([...new Set(all)].sort());
    expect(order[0]).toBe('applyBrush');
    expect(order.at(-1)).toBe('never.used');
    expect(order).not.toContain('g2pSorted.population'); // only what the solver has
  });
});
