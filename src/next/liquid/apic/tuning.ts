import { refusal, success, type Result } from '../../contracts/common';
import { CALM_AFTER_SECONDS, CALM_RAMP_SECONDS, CALM_RATE_PER_SECOND, type CalmSettings } from './calm';
import type { ApicTier } from './layout';

// O3 (10 December): the expert mode exposes the solver's settings. The live ones below change between two quanta
// without rebuilding anything: they are uniforms or encode-time choices. They are journaled with the rewind, so going
// back over a change replays the same bits. The structural ones (particle budget, substeps, quantum, pressure solver)
// size buffers and pipelines, and apply when the runtime is recreated (SolverStructure).

export type BodyForceModel = 'surface' | 'faces';

export interface SolverTuning {
  /** Interior FLIP share of the velocity update (0 = pure APIC). */
  readonly flipRatio: number;
  /** FLIP share at the free surface. */
  readonly surfaceFlipRatio: number;
  /** Vorticity confinement eps; only where the scene compiled it (not in rotating tanks or salt water). */
  readonly vorticity: number;
  /** S4 density projection once per quantum (MGPCG only). */
  readonly densityCorrection: boolean;
  /** Pressure: MGPCG iterations at most (or V-cycles of the multigrid solver). */
  readonly pressureIterations: number;
  /** MGPCG stop: max residual relative to the max right-hand side. */
  readonly pressureTolerance: number;
  /** Particle speed clamp, m/s. */
  readonly maxSpeed: number;
  /** Zhu-Bridson particle radius of the free-surface level set, in cells. */
  readonly surfaceRadiusCells: number;
  /** Pressure integration on the objects: over their surface, or the older face model. */
  readonly bodyForces: BodyForceModel;
  readonly calm: CalmSettings;
}

export interface SolverTuningPatch extends Partial<Omit<SolverTuning, 'calm'>> {
  readonly calm?: Partial<CalmSettings>;
}

/** Transport safety bound: 4 m/s is beyond any gesture or fall in a 40 cm tank. */
export const DEFAULT_MAX_SPEED_M_PER_S = 4;
/**
 * S3 Zhu-Bridson particle radius (cells), support 1.5 cells. The smallest radius at which water at rest stays at rest:
 * below it, particles just above the zero level sit in air cells, fall without pressure support and pack the top layer
 * (0.50: level drift 1.7 % in 8 s). On the seeded lattice it puts a flat surface 0.2 cell above the particles' height.
 */
export const DEFAULT_SURFACE_RADIUS_CELLS = 0.55;
export const DEFAULT_PCG_TOLERANCE = 1e-3;

/** Bounds of every live setting; the expert panel's sliders use the same. */
export const TUNING_LIMITS = Object.freeze({
  flipRatio: [0, 0.98],
  surfaceFlipRatio: [0, 0.98],
  vorticity: [0, 4],
  pressureIterations: [1, 16],
  pressureTolerance: [1e-5, 0.1],
  maxSpeed: [0.5, 12],
  surfaceRadiusCells: [0.3, 1.2],
  calmAfterSeconds: [1, 120],
  calmRampSeconds: [0.5, 30],
  calmRatePerSecond: [0.1, 10],
} as const);

export const DEFAULT_CALM: CalmSettings = Object.freeze({
  enabled: false,
  afterSeconds: CALM_AFTER_SECONDS,
  rampSeconds: CALM_RAMP_SECONDS,
  ratePerSecond: CALM_RATE_PER_SECOND,
});

/** The live settings a solver starts with: its tier's, after the scene's own adjustments. */
export function tuningFromTier(tier: ApicTier): SolverTuning {
  return {
    flipRatio: tier.flipRatio ?? 0,
    surfaceFlipRatio: tier.surfaceFlipRatio ?? tier.flipRatio ?? 0,
    vorticity: tier.vorticityConfinement ?? 0,
    densityCorrection: tier.densityCorrection === true,
    pressureIterations: tier.multigridCycles ?? 2,
    pressureTolerance: tier.pcgTolerance ?? DEFAULT_PCG_TOLERANCE,
    maxSpeed: DEFAULT_MAX_SPEED_M_PER_S,
    surfaceRadiusCells: tier.phiRadiusCells ?? DEFAULT_SURFACE_RADIUS_CELLS,
    bodyForces: tier.bodyForceModel === 'surface' ? 'surface' : 'faces',
    calm: DEFAULT_CALM,
  };
}

const inside = (value: unknown, [lo, hi]: readonly [number, number]) =>
  typeof value === 'number' && Number.isFinite(value) && value >= lo && value <= hi;

/** Applies a patch to the current settings; refuses any value out of its bounds, nothing is clamped. */
export function patchTuning(current: SolverTuning, patch: SolverTuningPatch): Result<SolverTuning> {
  const next = { ...current, ...patch, calm: { ...current.calm, ...patch.calm } };
  const L = TUNING_LIMITS;
  const checks: [unknown, readonly [number, number], string][] = [
    [next.flipRatio, L.flipRatio, 'flipRatio'],
    [next.surfaceFlipRatio, L.surfaceFlipRatio, 'surfaceFlipRatio'],
    [next.vorticity, L.vorticity, 'vorticity'],
    [next.pressureIterations, L.pressureIterations, 'pressureIterations'],
    [next.pressureTolerance, L.pressureTolerance, 'pressureTolerance'],
    [next.maxSpeed, L.maxSpeed, 'maxSpeed'],
    [next.surfaceRadiusCells, L.surfaceRadiusCells, 'surfaceRadiusCells'],
    [next.calm.afterSeconds, L.calmAfterSeconds, 'calm.afterSeconds'],
    [next.calm.rampSeconds, L.calmRampSeconds, 'calm.rampSeconds'],
    [next.calm.ratePerSecond, L.calmRatePerSecond, 'calm.ratePerSecond'],
  ];
  for (const [value, bounds, name] of checks)
    if (!inside(value, bounds))
      return refusal('invalid-input', `${name} must be within ${bounds[0]}–${bounds[1]}`);
  if (!Number.isInteger(next.pressureIterations))
    return refusal('invalid-input', 'pressureIterations must be an integer');
  if (typeof next.densityCorrection !== 'boolean' || typeof next.calm.enabled !== 'boolean')
    return refusal('invalid-input', 'densityCorrection and calm.enabled are booleans');
  if (next.bodyForces !== 'surface' && next.bodyForces !== 'faces')
    return refusal('invalid-input', "bodyForces is 'surface' or 'faces'");
  return success(next);
}

/** Creation-time settings: they size the grid, the buffers and the pipelines. */
export interface SolverStructure {
  readonly targetParticles: number;
  readonly substepsPerQuantum: number;
  readonly quantumSeconds: number;
  readonly pressureSolver: 'mgpcg' | 'multigrid' | 'sor';
  /** SOR sweeps (SOR solver only). */
  readonly pressureSweeps: number;
  readonly multigridCoarsening: 'fraction' | 'air';
}

export const STRUCTURE_CHOICES = Object.freeze({
  targetParticles: [16_384, 32_768, 65_536, 131_072, 196_608, 262_144, 393_216, 524_288],
  substepsPerQuantum: [1, 2, 3, 4, 6, 8],
  quantumSeconds: [1 / 240, 1 / 120, 1 / 60],
  pressureSolver: ['mgpcg', 'multigrid', 'sor'],
  pressureSweeps: [10, 20, 40, 80, 160],
  multigridCoarsening: ['fraction', 'air'],
} as const);

export function structureFromTier(tier: ApicTier): SolverStructure {
  return {
    targetParticles: tier.targetParticles,
    substepsPerQuantum: tier.substepsPerQuantum,
    quantumSeconds: tier.quantumSeconds ?? 1 / 120,
    pressureSolver: tier.pressureSolver ?? 'sor',
    pressureSweeps: tier.pressureSweeps,
    multigridCoarsening: tier.multigridCoarsening ?? 'air',
  };
}

/** Keeps only the known structural keys with an allowed value. */
export function sanitizeStructure(raw: unknown): Partial<SolverStructure> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>,
    out: Record<string, unknown> = {};
  for (const key of Object.keys(STRUCTURE_CHOICES) as (keyof SolverStructure)[]) {
    const allowed = STRUCTURE_CHOICES[key] as readonly unknown[];
    const value = obj[key];
    if (key === 'quantumSeconds') {
      const match = allowed.find((q) => typeof value === 'number' && Math.abs((q as number) - value) < 1e-9);
      if (match !== undefined) out[key] = match;
    } else if (allowed.includes(value)) out[key] = value;
  }
  return out as Partial<SolverStructure>;
}

/** A structural override applied over a tier (the expert mode's reload settings). */
export function applyStructure(tier: ApicTier, structure: Partial<SolverStructure>): ApicTier {
  return { ...tier, ...sanitizeStructure(structure) };
}
