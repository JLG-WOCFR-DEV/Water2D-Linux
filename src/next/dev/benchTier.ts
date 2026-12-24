import { DEFAULT_TIER, TIERS, type ApicTier, type DensityMode } from '../liquid/apic/layout';
import { isLiquidTier, type LiquidTier } from '../liquid/tier';

export interface BenchTierResolution {
  /** Selected product profile from `TIERS`, or `'legacy'` when `?profile=` was omitted (keeps `DEFAULT_TIER`). */
  readonly profile: LiquidTier | 'legacy';
  /** Effective `ApicTier` passed to `ApicSim3d.create`. */
  readonly tier: ApicTier;
  /** Explicit URL query overrides applied on top of the base profile. */
  readonly overrides: Readonly<Record<string, unknown>>;
}

/**
 * N2a: resolves the benchmark `ApicTier` from URL query parameters.
 * - `?profile=low|default|high|ultra` starts from `TIERS[profile]` (same product profiles as `runtime.ts`).
 * - Without `?profile=`, starts from `DEFAULT_TIER` so legacy `?counts=...` calls keep their historical settings.
 * - Explicit query parameters override the chosen profile and are recorded in `overrides` for JSON reporting.
 */
export function resolveBenchTier(params: URLSearchParams, countOverride?: number): BenchTierResolution {
  const rawProfile = params.get('profile');
  let profile: LiquidTier | 'legacy' = 'legacy';
  let base: ApicTier = DEFAULT_TIER;
  if (rawProfile !== null) {
    if (!isLiquidTier(rawProfile)) throw new Error(`Invalid profile: ${rawProfile}`);
    profile = rawProfile;
    base = TIERS[rawProfile];
  }

  const overrides: Record<string, unknown> = {};
  const targetParticles = countOverride ?? base.targetParticles;
  if (countOverride !== undefined && countOverride !== base.targetParticles) {
    overrides.targetParticles = countOverride;
  }

  const model = params.get('forceModel') ?? base.bodyForceModel ?? 'faces';
  if (model !== 'faces' && model !== 'surface') throw new Error('Invalid forceModel');
  if (params.has('forceModel')) overrides.bodyForceModel = model;

  const pressureSweeps = Number(params.get('sweeps') ?? base.pressureSweeps);
  if (params.has('sweeps')) overrides.pressureSweeps = pressureSweeps;

  const phiRadiusCells = params.has('phi') ? Number(params.get('phi')) : base.phiRadiusCells;
  if (params.has('phi')) overrides.phiRadiusCells = phiRadiusCells;

  const flipRatio = Number(params.get('flip') ?? base.flipRatio ?? 0);
  if (params.has('flip')) overrides.flipRatio = flipRatio;

  const surfaceFlipRatio = Number(params.get('surfaceFlip') ?? base.surfaceFlipRatio ?? flipRatio);
  if (params.has('surfaceFlip')) overrides.surfaceFlipRatio = surfaceFlipRatio;

  const livelyFlipGain = Number(params.get('livelyFlip') ?? base.livelyFlipGain ?? 1);
  if (params.has('livelyFlip')) overrides.livelyFlipGain = livelyFlipGain;

  const surfaceDensityShare = Number(params.get('surfaceDensity') ?? base.surfaceDensityShare ?? 1);
  if (params.has('surfaceDensity')) overrides.surfaceDensityShare = surfaceDensityShare;

  const advection = params.get('advection') ?? base.advection ?? 'blend';
  if (advection !== 'blend' && advection !== 'grid' && advection !== 'grid_rk2')
    throw new Error(`Invalid advection: ${advection}`);
  if (params.has('advection')) overrides.advection = advection;

  const affine = params.get('affine') ?? (base.centredAffine ? 'centred' : 'raw');
  if (affine !== 'raw' && affine !== 'centred') throw new Error(`Invalid affine: ${affine}`);
  if (params.has('affine')) overrides.affine = affine;

  const brakes: {
    bowlDamping?: number;
    sloshDamping?: number;
    slowViscosity?: number;
    energyBudget?: number;
  } = {};
  for (const name of ['bowlDamping', 'sloshDamping', 'slowViscosity', 'energyBudget'] as const) {
    const value = params.has(name) ? Number(params.get(name)) : base[name];
    if (value === undefined) continue;
    if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid ${name}`);
    brakes[name] = value;
    if (params.has(name)) overrides[name] = value;
  }

  const shiftOrder = params.get('shiftOrder') ?? (base.shiftAfterMove ? 'after' : 'before');
  if (shiftOrder !== 'before' && shiftOrder !== 'after') throw new Error(`Invalid shiftOrder: ${shiftOrder}`);
  if (params.has('shiftOrder')) overrides.shiftOrder = shiftOrder;

  const transfer = params.get('p2g') ?? base.transfer ?? 'scatter';
  if (transfer !== 'scatter' && transfer !== 'tiled') throw new Error('Invalid p2g');
  if (params.has('p2g')) overrides.transfer = transfer;

  const pressureSolver = params.get('solver') ?? base.pressureSolver ?? 'sor';
  const multigridCycles = Number(params.get('cycles') ?? base.multigridCycles ?? 2);
  const pcgTolerance = Number(params.get('tol') ?? base.pcgTolerance ?? 1e-3);
  const multigridCoarsening = params.get('coarsening') ?? base.multigridCoarsening ?? 'air';
  if (multigridCoarsening !== 'air' && multigridCoarsening !== 'fraction')
    throw new Error('Invalid coarsening');
  if (
    (pressureSolver !== 'sor' && pressureSolver !== 'multigrid' && pressureSolver !== 'mgpcg') ||
    !Number.isSafeInteger(multigridCycles) ||
    multigridCycles <= 0 ||
    !(pcgTolerance > 0)
  )
    throw new Error('Invalid pressure solver');
  if (params.has('solver')) overrides.pressureSolver = pressureSolver;
  if (params.has('cycles')) overrides.multigridCycles = multigridCycles;
  if (params.has('tol')) overrides.pcgTolerance = pcgTolerance;
  if (params.has('coarsening')) overrides.multigridCoarsening = multigridCoarsening;

  if (
    !Number.isSafeInteger(pressureSweeps) ||
    pressureSweeps <= 0 ||
    (phiRadiusCells !== undefined && !(phiRadiusCells > 0)) ||
    ![flipRatio, surfaceFlipRatio].every((value) => Number.isFinite(value) && value >= 0 && value <= 1)
  )
    throw new Error('Invalid measurement tier');

  const multigridTailCells = params.has('tail') ? Number(params.get('tail')) : base.multigridTailCells;
  if (params.has('tail')) overrides.multigridTailCells = multigridTailCells;

  const multigridPostSweeps = Number(params.get('postSweeps') ?? base.multigridPostSweeps ?? 0);
  if (params.has('postSweeps')) overrides.multigridPostSweeps = multigridPostSweeps;

  const densityCorrection = params.has('density') ? params.get('density') !== '0' : base.densityCorrection;
  if (params.has('density')) overrides.densityCorrection = densityCorrection;

  let densityMode: DensityMode | undefined = base.densityMode;
  if (params.has('densityMode')) {
    const raw = params.get('densityMode');
    if (raw !== 'baseline' && raw !== 'pressure' && raw !== 'residual')
      throw new Error(`Invalid densityMode: ${raw}`);
    densityMode = raw;
    overrides.densityMode = densityMode;
  }

  let pressureDensityRate = base.pressureDensityRate;
  if (params.has('pressureDensityRate')) {
    const rate = Number(params.get('pressureDensityRate'));
    if (!Number.isFinite(rate) || rate < 0) throw new Error('Invalid pressureDensityRate');
    pressureDensityRate = rate;
    overrides.pressureDensityRate = rate;
  }

  let densityResidualThreshold = base.densityResidualThreshold;
  if (params.has('residualThreshold')) {
    const threshold = Number(params.get('residualThreshold'));
    if (!Number.isFinite(threshold) || threshold < 0) throw new Error('Invalid residualThreshold');
    densityResidualThreshold = threshold;
    overrides.densityResidualThreshold = threshold;
  }

  let densityResidualCadence = base.densityResidualCadence;
  if (params.has('residualCadence')) {
    const cadence = Number(params.get('residualCadence'));
    if (!Number.isSafeInteger(cadence) || cadence < 1) throw new Error('Invalid residualCadence');
    densityResidualCadence = cadence;
    overrides.densityResidualCadence = cadence;
  }

  const fusedCg = params.has('fusedCg') ? params.get('fusedCg') !== '0' : base.fusedCg;
  if (params.has('fusedCg')) overrides.fusedCg = fusedCg;

  const narrowBand = params.has('band') ? params.get('band') === '1' : (base.narrowBand ?? false);
  if (params.has('band')) overrides.narrowBand = narrowBand;

  const vorticityConfinement = params.has('vorticity')
    ? Number(params.get('vorticity'))
    : base.vorticityConfinement;
  if (params.has('vorticity')) overrides.vorticityConfinement = vorticityConfinement;

  const unitFineWeights = params.has('unitWeights')
    ? params.get('unitWeights') !== '0'
    : base.unitFineWeights;
  if (params.has('unitWeights')) overrides.unitFineWeights = unitFineWeights;

  let quantumSeconds = base.quantumSeconds;
  if (params.has('quantum')) {
    const hz = Number(params.get('quantum'));
    if (!Number.isFinite(hz) || hz <= 0) throw new Error('Invalid quantum');
    quantumSeconds = 1 / hz;
    overrides.quantumSeconds = quantumSeconds;
  }

  let substepsPerQuantum = base.substepsPerQuantum;
  if (params.has('substeps')) {
    substepsPerQuantum = Number(params.get('substeps'));
    if (!Number.isSafeInteger(substepsPerQuantum) || substepsPerQuantum <= 0)
      throw new Error('Invalid substeps');
    overrides.substepsPerQuantum = substepsPerQuantum;
  }

  const tier: ApicTier = {
    ...base,
    targetParticles,
    bodyForceModel: model,
    pressureSweeps,
    phiRadiusCells,
    flipRatio,
    surfaceFlipRatio,
    livelyFlipGain,
    surfaceDensityShare,
    ...(advection === 'blend' ? {} : { advection }),
    ...(affine === 'centred' ? { centredAffine: true } : {}),
    ...(shiftOrder === 'after' ? { shiftAfterMove: true } : {}),
    ...brakes,
    transfer,
    pressureSolver,
    multigridCycles,
    pcgTolerance,
    multigridCoarsening,
    multigridTailCells,
    multigridPostSweeps,
    densityCorrection,
    ...(densityMode !== undefined ? { densityMode } : {}),
    ...(pressureDensityRate !== undefined ? { pressureDensityRate } : {}),
    ...(densityResidualThreshold !== undefined ? { densityResidualThreshold } : {}),
    ...(densityResidualCadence !== undefined ? { densityResidualCadence } : {}),
    fusedCg,
    narrowBand,
    vorticityConfinement,
    unitFineWeights,
    ...(quantumSeconds !== undefined ? { quantumSeconds } : {}),
    substepsPerQuantum,
  };

  return { profile, tier, overrides };
}
