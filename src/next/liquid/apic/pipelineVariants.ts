/**
 * The solver's kernels exist in variants, named by suffixes: gravity fields, a moving tank, shaped bodies, dyes, salt,
 * particles that come and go, an open rim, mixtures, the piston. Which one a quantum runs (`variantSuffix`) and which
 * ones a scene needs as it opens (`openingPipelines`) are the same rule: only those are compiled before the first image,
 * the hundred and thirty others after it (`compileOrder`, ApicSim3d.compileRest).
 */
export const GRAVITY_ENTRIES = ['faces', 'extendPressure', 'integrateBodies'];
export const SHAPE_ENTRIES = ['extendPressure', 'bodySurfaceForces', 'integrateBodies'];
export const MATTER_ENTRIES = ['applyImpulses', 'applyBrush', 'g2p'];
export const POPULATION_ENTRIES = [
  'reframeParticles',
  'applyImpulses',
  'applyBrush',
  'p2g',
  'binParticles',
  'scatterIndices',
  'applyShift',
  'g2p',
];
export const OPEN_ENTRIES = [
  'p2g',
  'p2gTiled',
  'faces',
  'cells',
  'pressureSweep',
  'project',
  'densityShift',
  'applyShift',
  'g2p',
  'extendPressure',
  'diagnoseDivergence',
  'integrateBodies',
];
export function materialVariants(entry: string): { suffix: string; constants: Record<string, number> }[] {
  const result = [];
  for (const population of POPULATION_ENTRIES.includes(entry) ? [false, true] : [false])
    for (const open of OPEN_ENTRIES.includes(entry) ? [false, true] : [false])
      for (const density of entry === 'project' ? [false, true] : [false])
        result.push({
          suffix: (population ? '.population' : '') + (open ? '.open' : '') + (density ? '.materials' : ''),
          constants: {
            USE_POPULATION: Number(population),
            USE_OPEN_TOP: Number(open),
            USE_MATERIAL_DENSITY: Number(density),
          },
        });
  return result;
}
export const UNIT_MG_ENTRIES = [
  'mg.smoothLevel',
  'mg.residual',
  'mg.cgInit',
  'mg.cgInitMax',
  'mg.cgApply',
  'mg.cgApplyPQ',
];
export const WAVE_ENTRIES = [
  'p2g',
  'p2gTiled',
  'faces',
  'classifySurface',
  'densityMean',
  'densityRhs',
  'densityResidualRhs',
  'applyShift',
  'g2p',
  'integrateBodies',
  'fixedGhostFaces',
];

/** What chooses the kernels of a quantum. */
export interface VariantState {
  readonly gravityFields: boolean;
  /** The tank shakes or spins during this quantum. */
  readonly motion: boolean;
  readonly bodies: boolean;
  /** At least one body has a baked shape. */
  readonly shaped: boolean;
  /** Dyes or salt are carried. */
  readonly matter: boolean;
  readonly salinity: boolean;
  readonly population: boolean;
  readonly openTop: boolean;
  /** Mixtures of liquids. */
  readonly physics: boolean;
  /** Air shut in by water is weighed in the pressure (SealedAir.ts). */
  readonly sealedAir?: boolean;
  readonly piston: boolean;
}
export function variantSuffix(entry: string, state: VariantState): string {
  return (
    (GRAVITY_ENTRIES.includes(entry)
      ? (state.gravityFields ? '.fields' : '') + (state.motion ? '.motion' : '')
      : '') +
    (state.shaped && SHAPE_ENTRIES.includes(entry) ? '.shapes' : '') +
    (state.matter && MATTER_ENTRIES.includes(entry) ? '.matter' : '') +
    (state.salinity && !state.physics && entry === 'faces' ? '.salinity' : '') +
    (state.population && POPULATION_ENTRIES.includes(entry) ? '.population' : '') +
    (state.openTop && OPEN_ENTRIES.includes(entry) ? '.open' : '') +
    ((state.physics || state.sealedAir) && entry === 'project' ? '.materials' : '') +
    (state.piston && WAVE_ENTRIES.includes(entry) ? '.wave' : '')
  );
}

/** What a scene's solver is made of, for as long as it lives. */
export interface SolverShape {
  readonly tiled: boolean;
  readonly sortedG2p: boolean;
  readonly fixedBoxes: boolean;
  readonly spillTrace: boolean;
  readonly pressureSolver: 'sor' | 'multigrid' | 'mgpcg';
  readonly fusedCg: boolean;
  readonly unitFineWeights: boolean;
  readonly surfaceForces: boolean;
}
/** The single fluid at rest density everywhere: the finest level of the pressure solve reads no fractions. */
export function readsUnitFractions(shape: SolverShape, state: VariantState): boolean {
  return (
    shape.unitFineWeights &&
    !state.bodies &&
    !state.physics &&
    !state.sealedAir &&
    !state.piston &&
    !shape.fixedBoxes
  );
}
/** The pipelines an ordinary quantum of this solver runs in this state, and a push; the brush, calm water, rewinds apart. */
export function openingPipelines(shape: SolverShape, state: VariantState, strokeSoon = false): string[] {
  // An opening whose piston strikes once: a few still quanta, then the same with its plate, before the rest is compiled.
  if (strokeSoon && !state.piston)
    return [
      ...new Set([...openingPipelines(shape, state), ...openingPipelines(shape, { ...state, piston: true })]),
    ];
  const names = new Set<string>(),
    add = (entry: string, base = entry) => names.add(base + variantSuffix(entry, state));
  for (const entry of [
    'levelSet',
    'redistanceInit',
    'redistance',
    'faces',
    'cells',
    'project',
    'surfaceHeight',
  ])
    add(entry);
  for (const entry of ['densityRhs', 'densityShift', 'applyShift'])
    if (shape.pressureSolver === 'mgpcg') add(entry);
  for (const entry of shape.tiled ? ['binParticles', 'scanBlocks', 'scatterIndices', 'p2gTiled'] : ['p2g'])
    add(entry);
  if (shape.fixedBoxes) for (const entry of ['fixedNearInit', 'fixedGhostP2g', 'fixedGhostFaces']) add(entry);
  add('g2p', shape.sortedG2p && shape.tiled ? 'g2pSorted' : 'g2p');
  if (shape.spillTrace) add('g2p', 'spillTrace');
  add('applyImpulses'); // a few scenes open with a push, and it is the first thing a visitor does
  if (state.physics || state.sealedAir) add('weightPressure');
  if (state.bodies) {
    for (const entry of shape.surfaceForces
      ? ['extendPressure', 'bodySurfaceForces']
      : ['accumulateBodyForces'])
      add(entry);
    add('integrateBodies');
  }
  const unit = readsUnitFractions(shape, state),
    mg = (...entries: string[]) => {
      for (const entry of entries.map((e) => `mg.${e}`))
        names.add(entry + (unit && UNIT_MG_ENTRIES.includes(entry) ? '.unit' : ''));
    };
  if (shape.pressureSolver === 'sor') add('pressureSweep');
  else mg('smoothLevel', 'residual', 'coarsenType', 'fineFillFromPhi', 'restrictResidual', 'prolongCorrect');
  if (shape.pressureSolver === 'mgpcg') {
    mg('tailCycle', 'partialRZ', 'reduceInit', 'reduceRZ', 'reducePQ', 'reduceResidual', 'cgUpdateP');
    if (shape.fusedCg) mg('cgInitMax', 'cgApplyPQ', 'cgUpdateXRMax');
    else mg('cgInit', 'partialMax', 'cgApply', 'partialPQ', 'cgUpdateXR');
  }
  return [...names];
}
/**
 * The order in which the other pipelines are compiled, behind the first images: first what one action of the visitor
 * calls for (a push, an object, the piston, a shaken tank), then calm water and a rewind, then the rest.
 */
export function compileOrder(all: Iterable<string>, shape: SolverShape, state: VariantState): string[] {
  const next = (change: Partial<VariantState>) => openingPipelines(shape, { ...state, ...change }),
    names = new Set([
      'applyBrush' + variantSuffix('applyBrush', state),
      ...next({ bodies: true, shaped: true }),
      ...next({ piston: true }),
      ...['p2g', 'classifySurface', 'densityMean', 'massLevel'].map(
        (entry) => entry + variantSuffix(entry, state),
      ),
      ...['reframeParticles', 'reframeBodies'].map((entry) => entry + variantSuffix(entry, state)),
      ...next({ motion: true }),
      ...next({ openTop: true, population: true }),
      ...next({ population: true }),
      ...all,
    ]),
    known = new Set(all);
  return [...names].filter((name) => known.has(name));
}
